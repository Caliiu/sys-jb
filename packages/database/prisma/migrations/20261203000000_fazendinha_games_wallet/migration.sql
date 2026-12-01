-- Mantém débitos históricos e exige Games para novas apostas da Fazendinha.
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
        AND "bonus_jb_delta" = 0 AND "prizes_games_delta" = 0
        AND "balance_jb_delta" <= 0 AND "prizes_jb_delta" <= 0 AND "balance_games_delta" <= 0
        AND (("balance_jb_delta" < 0)::int + ("prizes_jb_delta" < 0)::int + ("balance_games_delta" < 0)::int) = 1)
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
    AND ("prizes_games_delta" = 0 OR "kind" IN ('CASINO', 'OPENING_BALANCE', 'WITHDRAWAL', 'WITHDRAWAL_REFUND', 'FAZENDINHA_BET'))
  );

CREATE OR REPLACE FUNCTION "fazendinha_bets_require_debit"() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "wallet_entries" e
    WHERE e."tenant_id" = NEW."tenant_id"
      AND e."fazendinha_bet_id" = NEW."id"
      AND e."kind" = 'FAZENDINHA_BET'
      AND e."user_id" = NEW."user_id"
      AND -(e."balance_games_delta" + e."prizes_games_delta") = NEW."total_cents"
  ) THEN
    RAISE EXCEPTION 'fazendinha bet without matching debit' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION "fazendinha_debit"(p_bet_id uuid) RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_tenant uuid := "app_current_tenant_id"();
  v_bet "fazendinha_bets"%ROWTYPE;
  v_wallet "wallets"%ROWTYPE;
  v_count bigint;
  v_from_balance bigint;
  v_from_prizes bigint;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'tenant context required' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_bet FROM "fazendinha_bets" WHERE "tenant_id" = v_tenant AND "id" = p_bet_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'bet not found' USING ERRCODE = 'no_data_found';
  END IF;

  SELECT count(*) INTO v_count FROM "fazendinha_bet_numbers" WHERE "tenant_id" = v_tenant AND "bet_id" = p_bet_id;
  IF v_count = 0 OR v_bet."total_cents" <> v_bet."stake_cents"::bigint * v_count THEN
    RAISE EXCEPTION 'bet total does not match its numbers' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_wallet FROM "wallets" WHERE "tenant_id" = v_tenant AND "user_id" = v_bet."user_id" FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'wallet not found' USING ERRCODE = 'no_data_found';
  END IF;
  PERFORM "unit_daily_limit_check"(v_tenant, v_bet."user_id");
  IF v_wallet."balance_games" + v_wallet."prizes_games" < v_bet."total_cents" THEN
    RAISE EXCEPTION 'insufficient funds' USING ERRCODE = 'SJ001';
  END IF;

  v_from_balance := LEAST(v_wallet."balance_games", v_bet."total_cents");
  v_from_prizes := v_bet."total_cents" - v_from_balance;
  UPDATE "wallets"
     SET "balance_games" = "balance_games" - v_from_balance,
         "prizes_games" = "prizes_games" - v_from_prizes,
         "updated_at" = now()
   WHERE "id" = v_wallet."id";

  INSERT INTO "wallet_entries" ("tenant_id", "user_id", "kind", "balance_jb_delta", "prizes_jb_delta",
                                "balance_games_delta", "prizes_games_delta",
                                "fazendinha_bet_id")
  VALUES (v_tenant, v_bet."user_id", 'FAZENDINHA_BET', 0, 0, -v_from_balance, -v_from_prizes, p_bet_id);

  PERFORM "bet_commission_credit"(v_tenant, v_bet."user_id", v_from_balance + v_from_prizes, NULL, p_bet_id);
END;
$$;
