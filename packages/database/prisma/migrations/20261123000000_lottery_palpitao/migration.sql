-- O Palpitao grava 20 dezenas em um unico palpite.
CREATE OR REPLACE FUNCTION "pule_prize_items_valid"(p_items jsonb, p_total bigint) RETURNS boolean
  LANGUAGE plpgsql IMMUTABLE
  AS $$
DECLARE
  v_item jsonb;
  v_guess jsonb;
  v_position integer;
  v_positions integer[] := '{}';
  v_sum numeric := 0;
BEGIN
  IF p_items IS NULL OR p_total IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RETURN false;
  END IF;
  IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 20 THEN
    RETURN false;
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object' THEN
      RETURN false;
    END IF;
    IF jsonb_typeof(v_item -> 'position') IS DISTINCT FROM 'number'
       OR (v_item ->> 'position') !~ '^([1-9]|1[0-9]|20)$' THEN
      RETURN false;
    END IF;
    IF jsonb_typeof(v_item -> 'prizeCents') IS DISTINCT FROM 'number'
       OR (v_item ->> 'prizeCents') !~ '^[1-9][0-9]{0,15}$' THEN
      RETURN false;
    END IF;
    IF jsonb_typeof(v_item -> 'guesses') IS DISTINCT FROM 'array' THEN
      RETURN false;
    END IF;
    IF jsonb_array_length(v_item -> 'guesses') NOT BETWEEN 1 AND 100 THEN
      RETURN false;
    END IF;
    FOR v_guess IN SELECT value FROM jsonb_array_elements(v_item -> 'guesses') LOOP
      IF jsonb_typeof(v_guess) IS DISTINCT FROM 'string' OR (v_guess #>> '{}') !~ '^([0-9]{1,20}|[0-9]{40})$' THEN
        RETURN false;
      END IF;
    END LOOP;
    v_position := (v_item ->> 'position')::integer;
    IF v_position = ANY (v_positions) THEN
      RETURN false;
    END IF;
    v_positions := v_positions || v_position;
    v_sum := v_sum + (v_item ->> 'prizeCents')::numeric;
  END LOOP;
  RETURN v_sum = p_total;
END;
$$;
