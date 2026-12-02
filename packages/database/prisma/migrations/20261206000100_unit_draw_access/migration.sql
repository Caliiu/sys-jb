ALTER TABLE "users"
  ADD COLUMN "disabled_draw_ids" uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  ADD CONSTRAINT "users_disabled_draw_ids_limit" CHECK (cardinality("disabled_draw_ids") <= 1000);

GRANT UPDATE ("disabled_draw_ids") ON "users" TO "sysjb_app";

-- The draw-opening guards already resolve and lock the draw. This guard serializes
-- a new sale with changes to the unit's disabled draws.
CREATE FUNCTION "unit_draw_access_guard"() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_disabled_draw_ids uuid[];
BEGIN
  IF TG_TABLE_NAME = 'lottery_tickets' THEN
    IF "caixa_is_game"(NEW."game") THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT "disabled_draw_ids" INTO v_disabled_draw_ids FROM "users"
   WHERE "tenant_id" = NEW."tenant_id" AND "id" = NEW."user_id"
   FOR SHARE;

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

REVOKE ALL ON FUNCTION "unit_draw_access_guard"() FROM PUBLIC;

CREATE TRIGGER "fazendinha_bets_unit_draw_access"
  BEFORE INSERT ON "fazendinha_bets"
  FOR EACH ROW EXECUTE FUNCTION "unit_draw_access_guard"();

CREATE TRIGGER "lottery_tickets_unit_draw_access"
  BEFORE INSERT ON "lottery_tickets"
  FOR EACH ROW EXECUTE FUNCTION "unit_draw_access_guard"();
