CREATE FUNCTION "lottery_specific_placements_10"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (
    ((NEW."modality" = 'centena_esquerda' OR NEW."modality" ~ '^centena_inv_esq(_[4-8])?$')
      AND NEW."placement" NOT IN ('p1', 'p2', 'p3', 'p1_e_1_5', 'p4', 'p5'))
    OR
    ((NEW."modality" IN ('duque_dez_10', 'terno_dez_10') OR NEW."modality" ~ '^duque_dez_(esq|meio)(_[3-9]|_10)?$')
      AND NEW."placement" <> 'p1_5')
  ) AND EXISTS (
      SELECT 1 FROM "lottery_tickets"
      WHERE "tenant_id" = NEW."tenant_id" AND "id" = NEW."ticket_id" AND "game" = 'tradicional_10'
    )
  THEN
    RAISE EXCEPTION 'placement not allowed for the lottery modality' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "lottery_specific_placements_10"
  BEFORE INSERT ON "lottery_ticket_items"
  FOR EACH ROW EXECUTE FUNCTION "lottery_specific_placements_10"();
