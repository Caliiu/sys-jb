CREATE OR REPLACE FUNCTION "lottery_ticket_items_placement_game"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_game text;
BEGIN
  SELECT "game" INTO v_game FROM "lottery_tickets" WHERE "tenant_id" = NEW."tenant_id" AND "id" = NEW."ticket_id";
  IF "caixa_is_game"(v_game) THEN
    IF NOT "caixa_item_valid"(v_game, NEW."modality", NEW."placement", NEW."split", NEW."guesses", NEW."amount_cents",
                              NEW."quote_cents", NEW."possible_prize_cents", NEW."is_gift", NEW."centena_quote_cents") THEN
      RAISE EXCEPTION 'invalid caixa ticket item' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF v_game IS NULL OR NOT (
    "lottery_placement_allowed"(v_game, NEW."placement") OR
    (v_game = 'tradicional' AND NEW."modality" = 'unidade' AND NEW."placement" = 'p7')
  ) THEN
    RAISE EXCEPTION 'placement not allowed for the lottery game' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
