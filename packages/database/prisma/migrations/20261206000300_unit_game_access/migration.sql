ALTER TABLE "users"
  ADD COLUMN "fazendinha_enabled" boolean NOT NULL DEFAULT true,
  ADD COLUMN "casino_enabled" boolean NOT NULL DEFAULT true;

GRANT UPDATE ("fazendinha_enabled", "casino_enabled") ON "users" TO "sysjb_app";

CREATE OR REPLACE FUNCTION "unit_draw_access_guard"() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_disabled_draw_ids uuid[];
  v_fazendinha_enabled boolean;
BEGIN
  IF TG_TABLE_NAME = 'lottery_tickets' THEN
    IF "caixa_is_game"(NEW."game") THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT "disabled_draw_ids", "fazendinha_enabled" INTO v_disabled_draw_ids, v_fazendinha_enabled
    FROM "users" WHERE "tenant_id" = NEW."tenant_id" AND "id" = NEW."user_id"
   FOR SHARE;

  IF TG_TABLE_NAME = 'fazendinha_bets' AND NOT v_fazendinha_enabled THEN
    RAISE EXCEPTION 'fazendinha disabled for unit' USING ERRCODE = 'SJ029';
  END IF;
  IF cardinality(v_disabled_draw_ids) > 0 AND EXISTS (
    SELECT 1 FROM "draws"
     WHERE "tenant_id" = NEW."tenant_id" AND "name" = NEW."lottery"
       AND "id" = ANY(v_disabled_draw_ids)
  ) THEN
    RAISE EXCEPTION 'draw disabled for unit' USING ERRCODE = 'SJ028';
  END IF;
  RETURN NEW;
END;
$$;

-- A mudança de acesso e a aposta são serializadas na linha da unidade,
-- antes de travar a carteira. Repetições já aplicadas e créditos continuam válidos.
CREATE OR REPLACE FUNCTION "casino_apply_transaction"(
  p_user uuid, p_txn_id text, p_round_id text, p_provider text, p_game_code text, p_txn_type text, p_bet bigint,
  p_win bigint
) RETURNS TABLE ("balance" bigint, "applied" boolean)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_tenant uuid := "app_current_tenant_id"();
  v_status "user_status";
  v_casino_enabled boolean;
  v_wallet "wallets"%ROWTYPE;
  v_existing "casino_transactions"%ROWTYPE;
  v_from_balance bigint;
  v_from_prizes bigint;
  v_after bigint;
  v_txn uuid;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'tenant context required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_bet IS NULL OR p_win IS NULL OR p_bet < 0 OR p_win < 0 OR p_bet > 100000000000 OR p_win > 100000000000 THEN
    RAISE EXCEPTION 'invalid amounts' USING ERRCODE = 'check_violation';
  END IF;

  SELECT "status", "casino_enabled" INTO v_status, v_casino_enabled FROM "users"
   WHERE "tenant_id" = v_tenant AND "id" = p_user FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'user not found' USING ERRCODE = 'no_data_found';
  END IF;
  SELECT * INTO v_wallet FROM "wallets" WHERE "tenant_id" = v_tenant AND "user_id" = p_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'wallet not found' USING ERRCODE = 'no_data_found';
  END IF;

  -- A carteira travada serializa as rodadas do jogador: a repetição concorrente da mesma txn_id vê a primeira.
  SELECT * INTO v_existing FROM "casino_transactions" WHERE "tenant_id" = v_tenant AND "txn_id" = p_txn_id;
  IF FOUND THEN
    IF v_existing."user_id" <> p_user OR v_existing."bet_cents" <> p_bet OR v_existing."win_cents" <> p_win THEN
      RAISE EXCEPTION 'transaction id reused' USING ERRCODE = 'SJ010';
    END IF;
    RETURN QUERY SELECT v_wallet."balance_games" + v_wallet."prizes_games", false;
    RETURN;
  END IF;

  IF p_bet > 0 AND (v_status <> 'ACTIVE' OR NOT v_casino_enabled) THEN
    RAISE EXCEPTION 'user cannot bet' USING ERRCODE = 'no_data_found';
  END IF;
  IF p_bet > v_wallet."balance_games" + v_wallet."prizes_games" THEN
    RAISE EXCEPTION 'insufficient funds' USING ERRCODE = 'SJ001';
  END IF;

  v_from_balance := LEAST(v_wallet."balance_games", p_bet);
  v_from_prizes := p_bet - v_from_balance;
  v_after := v_wallet."balance_games" - v_from_balance
             + v_wallet."prizes_games" - v_from_prizes + p_win;

  INSERT INTO "casino_transactions" ("tenant_id", "user_id", "txn_id", "round_id", "provider", "game_code", "txn_type",
                                     "bet_cents", "win_cents", "balance_after")
  VALUES (v_tenant, p_user, p_txn_id, p_round_id, p_provider, p_game_code, p_txn_type, p_bet, p_win, v_after)
  RETURNING "id" INTO v_txn;

  IF v_from_balance <> 0 OR p_win - v_from_prizes <> 0 THEN
    UPDATE "wallets"
       SET "balance_games" = "balance_games" - v_from_balance,
           "prizes_games" = "prizes_games" - v_from_prizes + p_win,
           "updated_at" = now()
     WHERE "id" = v_wallet."id";
    INSERT INTO "wallet_entries" ("tenant_id", "user_id", "kind", "balance_jb_delta", "prizes_jb_delta",
                                  "balance_games_delta", "prizes_games_delta", "casino_transaction_id")
    VALUES (v_tenant, p_user, 'CASINO', 0, 0, -v_from_balance, p_win - v_from_prizes, v_txn);
  END IF;

  RETURN QUERY SELECT v_after, true;
END;
$$;
