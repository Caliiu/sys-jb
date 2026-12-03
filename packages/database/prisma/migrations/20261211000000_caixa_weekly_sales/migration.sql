-- Validate the contest number projected from the official anchor and the bank's weekly draw schedule.
-- Existing tickets remain associated with the contest even if the official draw date later changes.
CREATE OR REPLACE FUNCTION "caixa_contest_for_sale"(p_tenant uuid, p_game text, p_contest integer, p_date date, p_closes timestamptz)
  RETURNS void
  LANGUAGE plpgsql
  AS $$
DECLARE
  v_schedule "caixa_schedules"%ROWTYPE;
  v_weekdays integer[];
  v_expected integer;
  v_today date := "brasilia_today"();
BEGIN
  IF p_contest IS NULL OR p_closes IS NULL OR p_date IS NULL THEN
    RAISE EXCEPTION 'caixa contest not for sale' USING ERRCODE = 'SJ002';
  END IF;
  PERFORM pg_advisory_xact_lock_shared(7203, hashtext(p_game || ':' || p_contest::text));
  PERFORM pg_advisory_xact_lock_shared(7202, hashtext(p_tenant::text || ':' || p_game || ':' || p_contest::text));
  IF clock_timestamp() >= p_closes OR p_closes > clock_timestamp() + interval '8 days'
     OR (p_closes AT TIME ZONE 'America/Sao_Paulo')::date <> p_date
     OR p_date < v_today OR p_date > v_today + 6 THEN
    RAISE EXCEPTION 'caixa contest closed' USING ERRCODE = 'SJ002';
  END IF;

  SELECT * INTO v_schedule FROM "caixa_schedules" WHERE "game" = p_game FOR SHARE;
  IF NOT FOUND OR v_schedule."next_date" < v_today OR p_date < v_schedule."next_date" THEN
    RAISE EXCEPTION 'caixa contest not for sale' USING ERRCODE = 'SJ002';
  END IF;
  PERFORM pg_advisory_xact_lock_shared(7203, hashtext(p_game || ':' || v_schedule."next_contest"::text));

  v_weekdays := CASE p_game
    WHEN 'quininha' THEN ARRAY[0, 1, 2, 3, 4, 5]
    WHEN 'seninha' THEN ARRAY[0, 2, 4]
    WHEN 'super15' THEN ARRAY[1, 3, 5]
  END;
  IF v_weekdays IS NULL THEN
    RAISE EXCEPTION 'caixa contest not for sale' USING ERRCODE = 'SJ002';
  END IF;
  v_expected := v_schedule."next_contest";
  IF p_date > v_schedule."next_date" THEN
    IF NOT (extract(dow FROM p_date)::integer = ANY (v_weekdays)) THEN
      RAISE EXCEPTION 'caixa contest not for sale' USING ERRCODE = 'SJ002';
    END IF;
    SELECT v_expected + count(*)::integer INTO v_expected
      FROM generate_series(1, p_date - v_schedule."next_date") AS day_offset(i)
      WHERE extract(dow FROM (v_schedule."next_date" + day_offset.i))::integer = ANY (v_weekdays);
  END IF;
  IF p_contest <> v_expected THEN
    RAISE EXCEPTION 'caixa contest not for sale' USING ERRCODE = 'SJ002';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "caixa_results" r
     WHERE r."game" = p_game AND r."contest" IN (p_contest, v_schedule."next_contest")
       AND (r."tenant_id" IS NULL OR r."tenant_id" = p_tenant)
  ) OR EXISTS (
    SELECT 1 FROM "caixa_contest_cancellations" c
     WHERE c."tenant_id" = p_tenant AND c."game" = p_game AND c."contest" = p_contest
  ) THEN
    RAISE EXCEPTION 'caixa contest closed' USING ERRCODE = 'SJ002';
  END IF;
END;
$$;
