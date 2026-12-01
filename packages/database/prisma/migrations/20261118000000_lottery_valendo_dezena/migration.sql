BEGIN;

ALTER TABLE "lottery_ticket_items"
  DROP CONSTRAINT "lottery_ticket_items_valendo_position_check",
  ADD CONSTRAINT "lottery_ticket_items_valendo_position_check"
    CHECK ("parent_position" IS NULL OR (
      "parent_position" > 0 AND "parent_position" < "position"
      AND "modality" IN ('unidade', 'dezena') AND NOT "is_gift"
    ));

CREATE OR REPLACE FUNCTION "assert_lottery_valendo_parent"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "lottery_ticket_items" p
    WHERE p."tenant_id" = NEW."tenant_id" AND p."ticket_id" = NEW."ticket_id"
      AND p."position" = NEW."parent_position" AND p."parent_position" IS NULL
      AND p."modality" = NEW."modality" AND NOT p."is_gift" AND p."guesses" = NEW."guesses"
  ) THEN
    RAISE EXCEPTION 'Aposta principal inválida para Valendo' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

COMMIT;
