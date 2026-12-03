-- Permite debitar prêmios de Games em uma movimentação exclusiva e auditada pelo painel.
ALTER TABLE "wallet_entries"
  DROP CONSTRAINT "wallet_entries_kind_rules",
  ADD CONSTRAINT "wallet_entries_kind_rules" CHECK (
       ("kind" = 'FAZENDINHA_BET'
        AND "fazendinha_bet_id" IS NOT NULL AND "operator_id" IS NULL AND "idempotency_key" IS NULL
        AND (
          ("balance_jb_delta" <= 0 AND "prizes_jb_delta" <= 0 AND "bonus_jb_delta" <= 0
            AND "balance_games_delta" = 0 AND "prizes_games_delta" = 0)
          OR ("balance_jb_delta" = 0 AND "prizes_jb_delta" = 0 AND "bonus_jb_delta" = 0
            AND "balance_games_delta" <= 0 AND "prizes_games_delta" <= 0
            AND "balance_games_delta" + "prizes_games_delta" < 0)
        ))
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
        AND "bonus_jb_delta" = 0 AND "prizes_games_delta" <= 0
        AND "balance_jb_delta" <= 0 AND "prizes_jb_delta" <= 0 AND "balance_games_delta" <= 0
        AND (("balance_jb_delta" < 0)::int + ("prizes_jb_delta" < 0)::int +
             ("balance_games_delta" < 0)::int + ("prizes_games_delta" < 0)::int) = 1)
    OR ("kind" = 'OPENING_BALANCE' AND "fazendinha_bet_id" IS NULL AND "operator_id" IS NULL)
    OR "kind" IN ('COMMISSION', 'COMMISSION_REVERSAL', 'LOTTERY_BET', 'LOTTERY_REFUND', 'PRIZE', 'CASINO', 'DEPOSIT',
                  'WITHDRAWAL', 'WITHDRAWAL_REFUND', 'CASINO_COMMISSION', 'DEPOSIT_BONUS')
  );

ALTER TABLE "wallet_entries"
  DROP CONSTRAINT "wallet_entries_casino_rules",
  ADD CONSTRAINT "wallet_entries_casino_rules" CHECK (
    ("kind" = 'CASINO') = ("casino_transaction_id" IS NOT NULL)
    AND ("kind" <> 'CASINO' OR (
          "balance_jb_delta" = 0 AND "prizes_jb_delta" = 0 AND "bonus_jb_delta" = 0
      AND "balance_games_delta" <= 0 AND ("balance_games_delta" <> 0 OR "prizes_games_delta" <> 0)
      AND "fazendinha_bet_id" IS NULL AND "lottery_ticket_id" IS NULL AND "operator_id" IS NULL
      AND "idempotency_key" IS NULL AND "commission_payout_id" IS NULL AND "bet_commission_id" IS NULL
      AND "pule_prize_id" IS NULL))
    AND ("prizes_games_delta" = 0 OR "kind" IN ('CASINO', 'OPENING_BALANCE', 'WITHDRAWAL', 'WITHDRAWAL_REFUND', 'FAZENDINHA_BET',
                                              'OPERATOR_DEBIT'))
  );

CREATE OR REPLACE FUNCTION "wallet_operator_debit"(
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
  v_games_prizes bigint := CASE WHEN p_bucket = 'games_prizes' THEN p_amount ELSE 0 END;
  v_wallet "wallets"%ROWTYPE;
  v_existing "wallet_entries"%ROWTYPE;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'tenant context required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_bucket IS NULL OR p_bucket NOT IN ('balance', 'prizes', 'games', 'games_prizes') THEN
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
       OR v_existing."prizes_jb_delta" <> -v_prizes OR v_existing."balance_games_delta" <> -v_games
       OR v_existing."prizes_games_delta" <> -v_games_prizes THEN
      RAISE EXCEPTION 'idempotency key reused for another entry' USING ERRCODE = 'SJ003';
    END IF;
    RETURN false;
  END IF;

  IF v_wallet."balance_jb" < v_balance OR v_wallet."prizes_jb" < v_prizes OR v_wallet."balance_games" < v_games
     OR v_wallet."prizes_games" < v_games_prizes THEN
    RAISE EXCEPTION 'insufficient funds' USING ERRCODE = 'SJ001';
  END IF;

  UPDATE "wallets"
     SET "balance_jb" = "balance_jb" - v_balance,
         "prizes_jb" = "prizes_jb" - v_prizes,
         "balance_games" = "balance_games" - v_games,
         "prizes_games" = "prizes_games" - v_games_prizes,
         "updated_at" = now()
   WHERE "tenant_id" = v_tenant AND "user_id" = p_user_id;

  INSERT INTO "wallet_entries" ("tenant_id", "user_id", "kind", "balance_jb_delta", "prizes_jb_delta", "bonus_jb_delta",
                                "balance_games_delta", "prizes_games_delta", "note", "operator_id", "idempotency_key")
  VALUES (v_tenant, p_user_id, 'OPERATOR_DEBIT', -v_balance, -v_prizes, 0, -v_games, -v_games_prizes, btrim(p_note), p_operator_id,
          p_idempotency_key);
  RETURN true;
END;
$$;
