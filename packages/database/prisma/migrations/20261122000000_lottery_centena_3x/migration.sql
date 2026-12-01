CREATE OR REPLACE FUNCTION "assert_lottery_valendo_parent"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "lottery_ticket_items" p
    WHERE p."tenant_id" = NEW."tenant_id" AND p."ticket_id" = NEW."ticket_id"
      AND p."position" = NEW."parent_position" AND p."parent_position" IS NULL
      AND NOT p."is_gift" AND p."guesses" = NEW."guesses"
      AND (p."modality" = NEW."modality" OR (
        p."modality" = 'centena' AND p."placement" = 'p1'
        AND NEW."modality" = 'centena_invertida' AND NEW."placement" = 'p1'
        AND NEW."position" = p."position" + 1
        AND NEW."amount_cents" = p."amount_cents" AND NEW."split" = p."split"
        AND EXISTS (
          SELECT 1 FROM "lottery_ticket_items" s
          WHERE s."ticket_id" = p."ticket_id" AND s."tenant_id" = p."tenant_id"
            AND s."position" = NEW."position" + 1 AND s."parent_position" = p."position"
            AND s."modality" = 'centena' AND s."placement" = 'p1_5'
            AND s."amount_cents" = p."amount_cents" AND s."split" = p."split"
            AND s."guesses" = p."guesses"
        )
      ))
  ) THEN
    RAISE EXCEPTION 'Aposta principal inválida para Valendo' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
