-- Débito de carteira pelo painel (o simétrico do crédito: retirar saldo, prêmios ou disponível em games) e índices do
-- relatório Movimento Geral. A role de runtime continua SEM UPDATE em wallets: o débito só existe pela função
-- wallet_operator_debit.

-- CreateIndex: relatórios por tipo de movimentação no período (Movimento Geral, Relatório geral, Resumo da operação).
CREATE INDEX "wallet_entries_tenant_id_kind_created_at_idx" ON "wallet_entries"("tenant_id", "kind", "created_at");

-- CreateIndex: prêmios pela data da apuração.
CREATE INDEX "pule_prizes_tenant_id_settled_at_idx" ON "pule_prizes"("tenant_id", "settled_at");

-- ---------------------------------------------------------------------------
-- OPERATOR_DEBIT: um único valor negativo, em saldo, prêmios (de Loterias) ou games; nunca em bônus (não é dinheiro)
-- nem em prêmios de games (a regra de cassino segue restrita aos tipos dela). Com operador, motivo e chave.
-- ---------------------------------------------------------------------------
ALTER TABLE "wallet_entries"
  DROP CONSTRAINT "wallet_entries_kind",
  ADD CONSTRAINT "wallet_entries_kind" CHECK ("kind" IN (
    'FAZENDINHA_BET', 'MANUAL_ADJUSTMENT', 'OPERATOR_CREDIT', 'OPENING_BALANCE', 'COMMISSION', 'LOTTERY_BET',
    'LOTTERY_REFUND', 'COMMISSION_REVERSAL', 'PRIZE', 'CASINO', 'DEPOSIT', 'WITHDRAWAL', 'WITHDRAWAL_REFUND',
    'CASINO_COMMISSION', 'DEPOSIT_BONUS', 'OPERATOR_DEBIT'
  ));

ALTER TABLE "wallet_entries"
  DROP CONSTRAINT "wallet_entries_kind_rules",
  ADD CONSTRAINT "wallet_entries_kind_rules" CHECK (
       ("kind" = 'FAZENDINHA_BET'
        AND "fazendinha_bet_id" IS NOT NULL AND "operator_id" IS NULL AND "idempotency_key" IS NULL
        AND "balance_jb_delta" <= 0 AND "prizes_jb_delta" <= 0 AND "bonus_jb_delta" <= 0
        AND "balance_games_delta" = 0)
    OR ("kind" = 'MANUAL_ADJUSTMENT'
        AND "fazendinha_bet_id" IS NULL AND "operator_id" IS NULL AND "idempotency_key" IS NULL
        AND "note" IS NOT NULL AND char_length(btrim("note")) BETWEEN 3 AND 200
        AND "balance_games_delta" = 0
        AND ("balance_jb_delta" <> 0 OR "prizes_jb_delta" <> 0 OR "bonus_jb_delta" <> 0))
    OR ("kind" = 'OPERATOR_CREDIT'
        AND "fazendinha_bet_id" IS NULL AND "operator_id" IS NOT NULL AND "idempotency_key" IS NOT NULL
        AND "note" IS NOT NULL AND char_length(btrim("note")) BETWEEN 3 AND 200
        AND "prizes_jb_delta" = 0
        AND "balance_jb_delta" >= 0 AND "bonus_jb_delta" >= 0 AND "balance_games_delta" >= 0
        AND (("balance_jb_delta" > 0)::int + ("bonus_jb_delta" > 0)::int + ("balance_games_delta" > 0)::int) = 1)
    OR ("kind" = 'OPERATOR_DEBIT'
        AND "fazendinha_bet_id" IS NULL AND "lottery_ticket_id" IS NULL AND "bet_commission_id" IS NULL
        AND "commission_payout_id" IS NULL AND "pule_prize_id" IS NULL AND "casino_transaction_id" IS NULL
        AND "pix_deposit_id" IS NULL AND "pix_withdrawal_id" IS NULL AND "casino_commission_payout_id" IS NULL
        AND "deposit_bonus_id" IS NULL
        AND "operator_id" IS NOT NULL AND "idempotency_key" IS NOT NULL
        AND "note" IS NOT NULL AND char_length(btrim("note")) BETWEEN 3 AND 200
        AND "bonus_jb_delta" = 0 AND "prizes_games_delta" = 0
        AND "balance_jb_delta" <= 0 AND "prizes_jb_delta" <= 0 AND "balance_games_delta" <= 0
        AND (("balance_jb_delta" < 0)::int + ("prizes_jb_delta" < 0)::int + ("balance_games_delta" < 0)::int) = 1)
    OR ("kind" = 'OPENING_BALANCE' AND "fazendinha_bet_id" IS NULL AND "operator_id" IS NULL)
    OR "kind" IN ('COMMISSION', 'COMMISSION_REVERSAL', 'LOTTERY_BET', 'LOTTERY_REFUND', 'PRIZE', 'CASINO', 'DEPOSIT',
                  'WITHDRAWAL', 'WITHDRAWAL_REFUND', 'CASINO_COMMISSION', 'DEPOSIT_BONUS')
  );

-- ---------------------------------------------------------------------------
-- Débito pelo painel. SECURITY DEFINER (a role de runtime não tem UPDATE em wallets), sujeita ao RLS da banca corrente.
-- Confere de novo, no banco: operador ativo desta banca com perfil MANAGER (o único com wallet.adjust), valor de
-- R$ 0,01 a R$ 100.000,00, bolsa válida (balance, prizes ou games) e motivo.
-- A carteira é travada antes de tudo: a chave é conferida depois da trava (cliques simultâneos com a mesma chave veem o
-- débito do primeiro) e a bolsa nunca fica negativa (SQLSTATE SJ001, a API traduz para 409 INSUFFICIENT_FUNDS).
-- Idempotente pela chave: a mesma chave com o mesmo débito devolve false (nada novo); com outro lançamento, SJ003 (409).
-- Retorna true quando debitou agora.
-- ---------------------------------------------------------------------------
CREATE FUNCTION "wallet_operator_debit"(
  p_user_id uuid, p_operator_id uuid, p_bucket text, p_amount bigint, p_note text, p_idempotency_key uuid
) RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_tenant uuid := "app_current_tenant_id"();
  v_balance bigint := CASE WHEN p_bucket = 'balance' THEN p_amount ELSE 0 END;
  v_prizes bigint := CASE WHEN p_bucket = 'prizes' THEN p_amount ELSE 0 END;
  v_games bigint := CASE WHEN p_bucket = 'games' THEN p_amount ELSE 0 END;
  v_wallet "wallets"%ROWTYPE;
  v_existing "wallet_entries"%ROWTYPE;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'tenant context required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_bucket IS NULL OR p_bucket NOT IN ('balance', 'prizes', 'games') THEN
    RAISE EXCEPTION 'invalid bucket' USING ERRCODE = 'check_violation';
  END IF;
  IF p_amount IS NULL OR p_amount < 1 OR p_amount > 10000000 THEN
    RAISE EXCEPTION 'invalid amount' USING ERRCODE = 'check_violation';
  END IF;
  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency key required' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "operators" o
    WHERE o."tenant_id" = v_tenant AND o."id" = p_operator_id AND o."active" AND o."role" = 'MANAGER'
  ) THEN
    RAISE EXCEPTION 'operator not allowed to debit wallets' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_wallet FROM "wallets" WHERE "tenant_id" = v_tenant AND "user_id" = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'wallet not found' USING ERRCODE = 'no_data_found';
  END IF;

  SELECT * INTO v_existing FROM "wallet_entries" WHERE "tenant_id" = v_tenant AND "idempotency_key" = p_idempotency_key;
  IF FOUND THEN
    IF v_existing."kind" <> 'OPERATOR_DEBIT' OR v_existing."user_id" <> p_user_id
       OR v_existing."operator_id" <> p_operator_id OR v_existing."balance_jb_delta" <> -v_balance
       OR v_existing."prizes_jb_delta" <> -v_prizes OR v_existing."balance_games_delta" <> -v_games THEN
      RAISE EXCEPTION 'idempotency key reused for another entry' USING ERRCODE = 'SJ003';
    END IF;
    RETURN false;
  END IF;

  IF v_wallet."balance_jb" < v_balance OR v_wallet."prizes_jb" < v_prizes OR v_wallet."balance_games" < v_games THEN
    RAISE EXCEPTION 'insufficient funds' USING ERRCODE = 'SJ001';
  END IF;

  UPDATE "wallets"
     SET "balance_jb" = "balance_jb" - v_balance,
         "prizes_jb" = "prizes_jb" - v_prizes,
         "balance_games" = "balance_games" - v_games,
         "updated_at" = now()
   WHERE "tenant_id" = v_tenant AND "user_id" = p_user_id;

  INSERT INTO "wallet_entries" ("tenant_id", "user_id", "kind", "balance_jb_delta", "prizes_jb_delta", "bonus_jb_delta",
                                "balance_games_delta", "note", "operator_id", "idempotency_key")
  VALUES (v_tenant, p_user_id, 'OPERATOR_DEBIT', -v_balance, -v_prizes, 0, -v_games, btrim(p_note), p_operator_id,
          p_idempotency_key);
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION "wallet_operator_debit"(uuid, uuid, text, bigint, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "wallet_operator_debit"(uuid, uuid, text, bigint, text, uuid) TO "sysjb_app";
