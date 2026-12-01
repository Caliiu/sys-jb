-- ---------------------------------------------------------------------------
-- Dias da semana do cadastro padrão corrigidos pelos horários oficiais das loterias (Horarios/*.txt), e
-- "LT MALUQ FEDERAL" descontinuado.
--
-- Escolha: só corrige o sorteio (pelo código) que ainda está com os dias do cadastro padrão antigo — o que o
-- painel já mudou fica como está. Idempotente: rodar de novo não muda nada.
--
-- Segurança dos pules: tirar um dia que já tem aposta futura seria barrado pelo trigger draws_guard_bets (SJ005)
-- e derrubaria o deploy inteiro. Antes de cada mudança o próprio draw_orphans_bets (a mesma regra do trigger) é
-- consultado com os dias novos; se a mudança deixaria aposta sem sorteio, o sorteio é pulado (RAISE NOTICE) e
-- fica para o painel corrigir depois que as apostas forem apuradas.
--
-- LT MALUQ FEDERAL: excluído (com as suas exceções) se nunca teve aposta; senão só desativado — e, se nem a
-- desativação for possível (aposta futura), fica como está, com NOTICE.
--
-- Banca nova: draws_seed_defaults passa a chamar esta correção depois de semear as linhas.
-- ---------------------------------------------------------------------------
CREATE FUNCTION "draws_seed_default_weekdays"(p_tenant uuid) RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_previous text := current_setting('app.tenant_id', true);
  v_draw "draws"%ROWTYPE;
  v_new "draws"%ROWTYPE;
  v_code text;
  v_days smallint[];
BEGIN
  PERFORM set_config('app.tenant_id', p_tenant::text, true);

  FOR v_code, v_days IN
    SELECT v.code, v.new_days
    FROM "draws" d
    JOIN (VALUES
      -- Bahia: 19h sem quarta e domingo; 21h sem domingo.
      ('BAHIA19',     '{0,1,2,3,4,5,6}'::smallint[], '{1,2,4,5,6}'::smallint[]),
      ('BAMALUCA19',  '{0,1,2,3,4,5,6}',             '{1,2,4,5,6}'),
      ('BAHIA21',     '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('BAMALUCA21',  '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      -- Look / Boa Sorte: 18h sem sábado (no sábado é 19h); Boa Sorte 21h sem domingo.
      ('LOOK18',      '{0,1,2,3,4,5,6}',             '{0,1,2,3,4,5}'),
      ('BOASORTE18',  '{0,1,2,3,4,5,6}',             '{0,1,2,3,4,5}'),
      ('BOASORTE21',  '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      -- Lotece: segunda a sábado. Lotep 15h/18h: segunda a sábado. PT Paraíba 20h: sem quarta e domingo.
      ('LOTECE10',    '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('LOTECE14',    '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('LOTECE16',    '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('LOTECE19',    '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('LOTEP15',     '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('LOTEP18',     '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('LOTEP20',     '{0,1,2,3,4,5,6}',             '{1,2,4,5,6}'),
      -- Maluquinha RJ: 09h, 11h e 21h sem domingo.
      ('MALUQRIO09',  '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('MALUQRIO11',  '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('MALUQRIO21',  '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      -- Minas: Alvorada e Minas Dia sem domingo; Preferida só segunda, terça, quinta e sexta.
      ('ALVORADA12',  '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('MINASDIA15',  '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('MINASPREF21', '{0,1,2,3,4,5,6}',             '{1,2,4,5}'),
      -- PT-SP 19h: sem quarta e sábado (nesses dias é 18h20).
      ('PTSP19',      '{0,1,2,3,4,5,6}',             '{0,1,2,4,5}'),
      -- Rio: PPT, PTM e COR sem domingo; Federal (20h) só quarta.
      ('PTRIO09',     '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('PTRIO11',     '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('PTRIO21',     '{0,1,2,3,4,5,6}',             '{1,2,3,4,5,6}'),
      ('FEDERAL20',   '{0,3}',                       '{3}')
    ) AS v(code, old_days, new_days) ON v.code = d."code"
    WHERE d."tenant_id" = p_tenant AND d."weekdays" = v.old_days
    ORDER BY d."id"
  LOOP
    SELECT * INTO v_draw FROM "draws" WHERE "tenant_id" = p_tenant AND "code" = v_code FOR UPDATE;
    v_new := v_draw;
    v_new."weekdays" := v_days;
    IF "draw_orphans_bets"(v_new) THEN
      RAISE NOTICE 'banca %: sorteio % (%) tem aposta futura em dia removido; dias mantidos', p_tenant, v_draw."name", v_draw."code";
    ELSE
      UPDATE "draws" SET "weekdays" = v_days, "updated_at" = CURRENT_TIMESTAMP WHERE "id" = v_draw."id";
    END IF;
  END LOOP;

  -- LT MALUQ FEDERAL descontinuado.
  FOR v_draw IN
    SELECT * FROM "draws"
    WHERE "tenant_id" = p_tenant AND "code" = 'MALUQFEDER20' AND "name" = 'LT MALUQ FEDERAL'
    FOR UPDATE
  LOOP
    IF NOT "draw_has_bets"(p_tenant, v_draw."name", v_draw."draw_minutes" / 60) THEN
      DELETE FROM "draw_exceptions" WHERE "tenant_id" = p_tenant AND "draw_id" = v_draw."id";
      DELETE FROM "draws" WHERE "id" = v_draw."id";
    ELSIF v_draw."active" THEN
      v_new := v_draw;
      v_new."active" := false;
      IF "draw_orphans_bets"(v_new) THEN
        RAISE NOTICE 'banca %: LT MALUQ FEDERAL tem aposta futura; continua ativo', p_tenant;
      ELSE
        UPDATE "draws" SET "active" = false, "updated_at" = CURRENT_TIMESTAMP WHERE "id" = v_draw."id";
      END IF;
    END IF;
  END LOOP;

  PERFORM set_config('app.tenant_id', COALESCE(v_previous, ''), true);
END;
$$;

REVOKE ALL ON FUNCTION "draws_seed_default_weekdays"(uuid) FROM PUBLIC;

-- Banca nova (trigger tenants_seed_draws) e quem mais chamar o cadastro padrão: linhas, ligação aos resultados,
-- jogos e, por fim, os dias corrigidos.
CREATE OR REPLACE FUNCTION "draws_seed_defaults"(p_tenant uuid) RETURNS void
  LANGUAGE plpgsql
  AS $$
BEGIN
  PERFORM "draws_seed_default_rows"(p_tenant);
  PERFORM "draws_seed_default_results"(p_tenant);
  PERFORM "draws_seed_default_games"(p_tenant);
  PERFORM "draws_seed_default_weekdays"(p_tenant);
END;
$$;

-- Bancas existentes.
SELECT "draws_seed_default_weekdays"("id") FROM "tenants";
