-- Serialize official publication against sales, manual results, cancellations and settlement.
-- Lock order: global contest (7203), tenant contest (7202), ticket/result, wallet.
-- Shared global locks preserve concurrent sales and independent tenants.
-- Applied migration 20261114000000_caixa_games remains unchanged.

CREATE OR REPLACE FUNCTION "caixa_result_store"(p_game text, p_contest integer, p_date date, p_numbers text[], p_source text)
  RETURNS TABLE ("status" text, "revision" integer)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_revision integer;
BEGIN
  PERFORM pg_advisory_xact_lock(7203, hashtext(p_game || ':' || p_contest::text));
  IF p_source NOT IN ('CAIXA', 'RESERVA') THEN
    RAISE EXCEPTION 'invalid caixa result source' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO "caixa_results" AS t ("game", "contest", "draw_date", "numbers", "source")
  VALUES (p_game, p_contest, p_date, p_numbers, p_source)
  ON CONFLICT ("game", "contest") WHERE "tenant_id" IS NULL DO UPDATE SET
    "numbers" = EXCLUDED."numbers",
    "draw_date" = EXCLUDED."draw_date",
    "source" = EXCLUDED."source"
  RETURNING t."revision" INTO v_revision;

  UPDATE "caixa_results"
     SET "numbers" = p_numbers, "draw_date" = p_date
   WHERE "game" = p_game AND "contest" = p_contest AND "tenant_id" IS NOT NULL;

  IF v_revision IS NULL THEN
    RETURN QUERY SELECT 'unchanged'::text, NULL::integer;
  ELSIF v_revision = 1 THEN
    RETURN QUERY SELECT 'created'::text, v_revision;
  ELSE
    RETURN QUERY SELECT 'updated'::text, v_revision;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION "caixa_result_manual"(p_actor uuid, p_game text, p_contest integer, p_date date, p_numbers text[])
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_tenant uuid := "app_current_tenant_id"();
  v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(7203, hashtext(p_game || ':' || p_contest::text));
  PERFORM "operator_assert_manager"(p_actor);
  -- Mesma trava da venda e do cancelamento do concurso na banca.
  PERFORM pg_advisory_xact_lock(7202, hashtext(v_tenant::text || ':' || p_game || ':' || p_contest::text));
  IF EXISTS (SELECT 1 FROM "caixa_results" WHERE "game" = p_game AND "contest" = p_contest AND "tenant_id" IS NULL) THEN
    RAISE EXCEPTION 'official caixa result already exists' USING ERRCODE = 'SJ027';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "caixa_contest_cancellations"
     WHERE "tenant_id" = v_tenant AND "game" = p_game AND "contest" = p_contest
  ) THEN
    RAISE EXCEPTION 'caixa contest canceled' USING ERRCODE = 'SJ026';
  END IF;
  INSERT INTO "caixa_results" AS t ("tenant_id", "game", "contest", "draw_date", "numbers", "source")
  VALUES (v_tenant, p_game, p_contest, p_date, p_numbers, 'MANUAL')
  ON CONFLICT ("game", "contest", "tenant_id") WHERE "tenant_id" IS NOT NULL DO UPDATE SET
    "numbers" = EXCLUDED."numbers",
    "draw_date" = EXCLUDED."draw_date";
  SELECT "id" INTO v_id FROM "caixa_results"
   WHERE "game" = p_game AND "contest" = p_contest AND "tenant_id" = v_tenant;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION "caixa_contest_for_sale"(p_tenant uuid, p_game text, p_contest integer, p_date date, p_closes timestamptz)
  RETURNS void
  LANGUAGE plpgsql
  AS $$
DECLARE
  v_schedule "caixa_schedules"%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(7203, hashtext(p_game || ':' || p_contest::text));
  IF p_contest IS NULL OR p_closes IS NULL OR p_date IS NULL THEN
    RAISE EXCEPTION 'caixa contest not for sale' USING ERRCODE = 'SJ002';
  END IF;
  PERFORM pg_advisory_xact_lock_shared(7202, hashtext(p_tenant::text || ':' || p_game || ':' || p_contest::text));
  IF clock_timestamp() >= p_closes OR p_closes > clock_timestamp() + interval '8 days'
     OR p_date < "brasilia_today"() OR p_date > "brasilia_today"() + 7 THEN
    RAISE EXCEPTION 'caixa contest closed' USING ERRCODE = 'SJ002';
  END IF;
  SELECT * INTO v_schedule FROM "caixa_schedules" WHERE "game" = p_game;
  IF NOT FOUND OR p_contest < v_schedule."next_contest" OR p_contest > v_schedule."next_contest" + 1 THEN
    RAISE EXCEPTION 'caixa contest not for sale' USING ERRCODE = 'SJ002';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "caixa_results" r
     WHERE r."game" = p_game AND r."contest" = p_contest AND (r."tenant_id" IS NULL OR r."tenant_id" = p_tenant)
  ) OR EXISTS (
    SELECT 1 FROM "caixa_contest_cancellations" c
     WHERE c."tenant_id" = p_tenant AND c."game" = p_game AND c."contest" = p_contest
  ) THEN
    RAISE EXCEPTION 'caixa contest closed' USING ERRCODE = 'SJ002';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION "caixa_contest_cancel"(p_actor uuid, p_game text, p_contest integer, p_reason text)
  RETURNS TABLE ("refunded_count" integer, "refunded_cents" bigint)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_tenant uuid := "app_current_tenant_id"();
  v_now timestamptz := clock_timestamp();
  v_ticket "lottery_tickets"%ROWTYPE;
  v_count integer := 0;
  v_cents bigint := 0;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(7203, hashtext(p_game || ':' || p_contest::text));
  PERFORM "operator_assert_manager"(p_actor);
  IF NOT "caixa_is_game"(p_game) THEN
    RAISE EXCEPTION 'invalid caixa game' USING ERRCODE = 'check_violation';
  END IF;
  -- Exclusiva: espera as vendas em andamento deste concurso; as seguintes já veem o cancelamento.
  PERFORM pg_advisory_xact_lock(7202, hashtext(v_tenant::text || ':' || p_game || ':' || p_contest::text));
  IF EXISTS (
    SELECT 1 FROM "caixa_contest_cancellations"
     WHERE "tenant_id" = v_tenant AND "game" = p_game AND "contest" = p_contest
  ) THEN
    RAISE EXCEPTION 'caixa contest already canceled' USING ERRCODE = 'SJ026';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "caixa_results"
     WHERE "game" = p_game AND "contest" = p_contest AND ("tenant_id" IS NULL OR "tenant_id" = v_tenant)
  ) THEN
    RAISE EXCEPTION 'caixa contest has a result' USING ERRCODE = 'SJ025';
  END IF;

  FOR v_ticket IN
    SELECT * FROM "lottery_tickets" t
     WHERE t."tenant_id" = v_tenant AND t."game" = p_game AND t."contest" = p_contest AND t."canceled_at" IS NULL
       AND NOT EXISTS (SELECT 1 FROM "pule_settlements" s WHERE s."tenant_id" = v_tenant AND s."lottery_ticket_id" = t."id")
     ORDER BY t."id"
       FOR UPDATE
  LOOP
    PERFORM "lottery_ticket_refund"(v_tenant, v_ticket."id", 'Concurso cancelado', v_now);
    v_count := v_count + 1;
    v_cents := v_cents + v_ticket."total_cents";
  END LOOP;

  INSERT INTO "caixa_contest_cancellations" ("tenant_id", "game", "contest", "operator_id", "reason", "refunded_count",
                                             "refunded_cents")
  VALUES (v_tenant, p_game, p_contest, p_actor, btrim(p_reason), v_count, v_cents);
  RETURN QUERY SELECT v_count, v_cents;
END;
$$;

CREATE OR REPLACE FUNCTION "caixa_settle"(p_ticket_id uuid, p_result_id uuid, p_revision integer, p_prize bigint)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_tenant uuid := "app_current_tenant_id"();
  v_ticket "lottery_tickets"%ROWTYPE;
  v_result "caixa_results"%ROWTYPE;
  v_prize bigint;
  v_items jsonb;
  v_prize_id uuid;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'tenant context required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Read the immutable contest identity before locking the ticket.
  SELECT * INTO v_ticket FROM "lottery_tickets" WHERE "tenant_id" = v_tenant AND "id" = p_ticket_id;
  IF FOUND THEN
    PERFORM pg_advisory_xact_lock_shared(7203, hashtext(v_ticket."game" || ':' || v_ticket."contest"::text));
  END IF;
  SELECT * INTO v_ticket FROM "lottery_tickets" WHERE "tenant_id" = v_tenant AND "id" = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ticket not found' USING ERRCODE = 'no_data_found';
  END IF;
  IF EXISTS (SELECT 1 FROM "pule_settlements" WHERE "tenant_id" = v_tenant AND "lottery_ticket_id" = p_ticket_id) THEN
    RETURN false;
  END IF;
  IF NOT "caixa_is_game"(v_ticket."game") OR v_ticket."canceled_at" IS NOT NULL THEN
    RAISE EXCEPTION 'pule cannot be settled with a caixa result' USING ERRCODE = 'SJ008';
  END IF;

  SELECT * INTO v_result FROM "caixa_results" WHERE "id" = p_result_id FOR SHARE;
  IF NOT FOUND OR (v_result."tenant_id" IS NOT NULL AND v_result."tenant_id" <> v_tenant)
     OR v_result."game" <> v_ticket."game" OR v_result."contest" <> v_ticket."contest" THEN
    RAISE EXCEPTION 'result is not the pule contest result' USING ERRCODE = 'SJ008';
  END IF;
  -- Manual com o oficial já gravado: vale o oficial (a API lê de novo).
  IF v_result."tenant_id" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "caixa_results"
     WHERE "game" = v_result."game" AND "contest" = v_result."contest" AND "tenant_id" IS NULL
  ) THEN
    RAISE EXCEPTION 'official result available' USING ERRCODE = 'SJ007';
  END IF;
  IF v_result."revision" <> p_revision THEN
    RAISE EXCEPTION 'result changed' USING ERRCODE = 'SJ007';
  END IF;
  IF v_ticket."created_at" >= v_result."received_at" THEN
    RAISE EXCEPTION 'pule sold after the result arrived' USING ERRCODE = 'SJ008';
  END IF;

  SELECT p.prize, p.items INTO v_prize, v_items FROM "caixa_ticket_prize"(v_tenant, p_ticket_id, v_result."numbers") p;
  IF p_prize IS DISTINCT FROM v_prize THEN
    RAISE EXCEPTION 'caixa prize does not match the result' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO "pule_settlements" ("tenant_id", "user_id", "game", "pule_number", "lottery_ticket_id", "draw_date",
                                  "caixa_result_id", "settled_revision", "prize_cents", "checked_revision",
                                  "checked_prize_cents")
  VALUES (v_tenant, v_ticket."user_id", 'lotteries', v_ticket."pule_number", v_ticket."id", v_ticket."draw_date",
          v_result."id", p_revision, v_prize, p_revision, v_prize);

  -- Prêmio e comissões como em pule_settlement_record (migration commission_on_settlement).
  IF v_prize > 0 THEN
    INSERT INTO "pule_prizes" ("tenant_id", "user_id", "game", "pule_number", "draw_date", "lottery", "draw_hour",
                               "draw_code", "stake_cents", "prize_cents", "items")
    VALUES (v_tenant, v_ticket."user_id", 'lotteries', v_ticket."pule_number", v_ticket."draw_date", v_ticket."lottery",
            v_ticket."draw_hour", v_ticket."draw_code", v_ticket."total_cents", v_prize, v_items)
    RETURNING "id" INTO v_prize_id;
    UPDATE "wallets" SET "prizes_jb" = "prizes_jb" + v_prize, "updated_at" = now()
     WHERE "tenant_id" = v_tenant AND "user_id" = v_ticket."user_id";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'wallet not found' USING ERRCODE = 'no_data_found';
    END IF;
    INSERT INTO "wallet_entries" ("tenant_id", "user_id", "kind", "balance_jb_delta", "prizes_jb_delta", "pule_prize_id",
                                  "note")
    VALUES (v_tenant, v_ticket."user_id", 'PRIZE', 0, v_prize, v_prize_id, 'Prêmio');
  END IF;
  PERFORM "bet_commission_pay"(v_tenant, v_ticket."id", NULL);
  RETURN true;
END;
$$;
