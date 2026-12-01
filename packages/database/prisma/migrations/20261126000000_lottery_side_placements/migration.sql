CREATE FUNCTION "lottery_side_placements"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_game text;
BEGIN
  IF NEW."modality" NOT IN ('dezena_esq', 'dezena_meio', 'grupo_esq', 'grupo_meio', 'milhar_invertida_9') THEN
    RETURN NEW;
  END IF;

  SELECT "game" INTO v_game FROM "lottery_tickets"
  WHERE "tenant_id" = NEW."tenant_id" AND "id" = NEW."ticket_id";

  IF (v_game IN ('tradicional', 'tradicional_10')
    AND NEW."modality" IN ('dezena_esq', 'dezena_meio', 'grupo_esq', 'grupo_meio')
    AND NEW."placement" NOT IN (
      'p1', 'p2', 'p3', 'p4', 'p5', 'p1_2', 'p1_3', 'p1_4', 'p1_5',
      'p2_3', 'p2_4', 'p2_5', 'p3_4', 'p3_5', 'p4_5', 'p1_e_1_5'
    )
  ) OR (v_game = 'tradicional_10'
    AND NEW."modality" = 'milhar_invertida_9'
    AND NEW."placement" NOT IN ('p1', 'p1_e_1_5')
  ) THEN
    RAISE EXCEPTION 'placement not allowed for the lottery modality' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "lottery_side_placements"
  BEFORE INSERT ON "lottery_ticket_items"
  FOR EACH ROW EXECUTE FUNCTION "lottery_side_placements"();
