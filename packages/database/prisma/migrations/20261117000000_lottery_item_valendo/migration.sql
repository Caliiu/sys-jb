ALTER TABLE "lottery_ticket_items"
  ADD COLUMN "parent_position" smallint,
  ADD CONSTRAINT "lottery_ticket_items_valendo_position_check"
    CHECK ("parent_position" IS NULL OR (
      "parent_position" > 0 AND "parent_position" < "position"
      AND "modality" = 'unidade' AND NOT "is_gift"
    )),
  ADD CONSTRAINT "lottery_ticket_items_valendo_parent_fkey"
    FOREIGN KEY ("ticket_id", "parent_position")
    REFERENCES "lottery_ticket_items" ("ticket_id", "position")
    ON DELETE NO ACTION ON UPDATE RESTRICT;

-- As duas apostas conservam valor, cotação e colocação próprios. O filho só herda os palpites.
CREATE FUNCTION "assert_lottery_valendo_parent"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "lottery_ticket_items" p
    WHERE p."tenant_id" = NEW."tenant_id" AND p."ticket_id" = NEW."ticket_id"
      AND p."position" = NEW."parent_position" AND p."parent_position" IS NULL
      AND p."modality" = 'unidade' AND NOT p."is_gift" AND p."guesses" = NEW."guesses"
  ) THEN
    RAISE EXCEPTION 'Aposta principal inválida para Valendo' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "lottery_ticket_items_valendo_parent_rules"
AFTER INSERT ON "lottery_ticket_items"
FOR EACH ROW WHEN (NEW."parent_position" IS NOT NULL)
EXECUTE FUNCTION "assert_lottery_valendo_parent"();

GRANT INSERT ("parent_position") ON "lottery_ticket_items" TO "sysjb_app";
