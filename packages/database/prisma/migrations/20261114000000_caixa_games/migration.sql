-- Quininha, Seninha e Super15: jogos sobre os concursos da Caixa (QUINA, MEGA-SENA e LOTOFÁCIL). O apostador marca N
-- dezenas (as quantidades da tabela de pagamentos) e ganha se TODAS as dezenas sorteadas no concurso estiverem entre as
-- marcadas; prêmio = valor × cotação do código de N (QUI12, SEN13, SUP17…). Regras de tela e de cálculo em
-- @sysjb/contracts (caixa.ts); aqui, a segunda linha de defesa e as gravações.
--
-- 1. caixa_quotes: cotação por código em cada tabela de cotação nomeada (sem linha = padrão do código; 0 = não vende).
-- 2. caixa_schedules: próximo concurso de cada jogo pela API da Caixa (global). caixa_results: dezenas sorteadas,
--    oficiais (globais) ou lançadas à mão por uma banca (só valem para ela, enquanto não chega o oficial), com histórico
--    de correções (caixa_result_revisions). Gravados só pelas funções caixa_result_store / caixa_result_manual.
-- 3. Pules em lottery_tickets (game = o jogo, contest = o concurso; um item por volante, com as dezenas em guesses). A
--    venda confere o concurso (o próximo ou o seguinte da sincronização, sem resultado, não cancelado e antes do
--    horário limite calculado pela API), os volantes e a cotação gravada. Esses jogos:
--      * NÃO usam o bônus de recarga (o débito sai só do Saldo e dos Prêmios);
--      * NÃO contam no limite diário da unidade (nem são barrados por ele);
--      * NÃO ganham Milhar Brinde;
--      * geram comissão (unidade e quem indicou) como as Loterias, sobre todo o valor (pago com Saldo e Prêmios).
-- 4. Apuração (caixa_settle) pelo resultado do concurso, depois da carência, com o prêmio recalculado aqui; correção do
--    resultado depois disso vira aviso (pule_settlement_check), como nas Loterias.
-- 5. Concurso cancelado de vez (caixa_contest_cancel, só o Gerente): devolve as apostas de todos os pules do concurso
--    na banca (comissões pendentes anuladas) e fecha a venda dele.
-- SQLSTATEs novos: SJ025 = o concurso já tem resultado (cancelamento recusado); SJ026 = concurso cancelado; SJ027 = já
-- existe o resultado oficial (lançamento manual recusado).
-- DDL no formato do Prisma; regras, funções, triggers e privilégios na segunda parte.

-- AlterTable
ALTER TABLE "lottery_tickets" ADD COLUMN     "contest" INTEGER;

-- AlterTable
ALTER TABLE "pule_settlements" ADD COLUMN     "caixa_result_id" UUID,
ALTER COLUMN "result_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "caixa_quotes" (
    "tenant_id" UUID NOT NULL,
    "quote_table_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "prize_cents" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "caixa_quotes_pkey" PRIMARY KEY ("tenant_id","quote_table_id","code")
);

-- CreateTable
CREATE TABLE "caixa_schedules" (
    "game" TEXT NOT NULL,
    "next_contest" INTEGER NOT NULL,
    "next_date" DATE NOT NULL,
    "synced_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "caixa_schedules_pkey" PRIMARY KEY ("game")
);

-- CreateTable
CREATE TABLE "caixa_results" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID,
    "game" TEXT NOT NULL,
    "contest" INTEGER NOT NULL,
    "draw_date" DATE NOT NULL,
    "numbers" TEXT[],
    "source" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "caixa_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "caixa_result_revisions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "result_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "numbers" TEXT[],
    "source" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL,
    "replaced_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "caixa_result_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "caixa_contest_cancellations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "game" TEXT NOT NULL,
    "contest" INTEGER NOT NULL,
    "operator_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "refunded_count" INTEGER NOT NULL,
    "refunded_cents" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "caixa_contest_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "caixa_results_game_contest_idx" ON "caixa_results"("game", "contest");

-- CreateIndex
CREATE INDEX "caixa_results_game_draw_date_idx" ON "caixa_results"("game", "draw_date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "caixa_result_revisions_result_id_revision_key" ON "caixa_result_revisions"("result_id", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "caixa_contest_cancellations_tenant_id_game_contest_key" ON "caixa_contest_cancellations"("tenant_id", "game", "contest");

-- CreateIndex
CREATE INDEX "lottery_tickets_tenant_id_game_contest_idx" ON "lottery_tickets"("tenant_id", "game", "contest");

-- CreateIndex
CREATE INDEX "pule_settlements_caixa_result_id_idx" ON "pule_settlements"("caixa_result_id");

-- AddForeignKey
ALTER TABLE "caixa_quotes" ADD CONSTRAINT "caixa_quotes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caixa_quotes" ADD CONSTRAINT "caixa_quotes_tenant_id_quote_table_id_fkey" FOREIGN KEY ("tenant_id", "quote_table_id") REFERENCES "quote_tables"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pule_settlements" ADD CONSTRAINT "pule_settlements_caixa_result_id_fkey" FOREIGN KEY ("caixa_result_id") REFERENCES "caixa_results"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caixa_results" ADD CONSTRAINT "caixa_results_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caixa_result_revisions" ADD CONSTRAINT "caixa_result_revisions_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "caixa_results"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caixa_contest_cancellations" ADD CONSTRAINT "caixa_contest_cancellations_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caixa_contest_cancellations" ADD CONSTRAINT "caixa_contest_cancellations_tenant_id_operator_id_fkey" FOREIGN KEY ("tenant_id", "operator_id") REFERENCES "operators"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Catálogo dos jogos (mesmos valores de @sysjb/contracts, CAIXA_GAME_INFO e CAIXA_QUOTE_CODES; um teste confere).
-- ---------------------------------------------------------------------------
CREATE FUNCTION "caixa_is_game"(p_game text) RETURNS boolean
  LANGUAGE sql IMMUTABLE
  AS $$ SELECT p_game IN ('quininha', 'seninha', 'super15') $$;

-- Quantidades de dezenas vendidas (as da tabela de pagamentos).
CREATE FUNCTION "caixa_sizes"(p_game text) RETURNS integer[]
  LANGUAGE sql IMMUTABLE
  AS $$
  SELECT CASE p_game
    WHEN 'quininha' THEN ARRAY[12, 13, 14, 15, 16, 17, 18, 19, 20, 25, 30, 35, 40, 45]
    WHEN 'seninha' THEN ARRAY[13, 14, 15, 16, 17, 18, 19, 20, 25, 30, 35, 40]
    WHEN 'super15' THEN ARRAY[17, 18, 19, 20, 21, 22, 23]
    ELSE ARRAY[]::integer[] END
$$;

-- Dezenas sorteadas no concurso e a maior dezena do volante.
CREATE FUNCTION "caixa_drawn"(p_game text) RETURNS integer
  LANGUAGE sql IMMUTABLE
  AS $$ SELECT CASE p_game WHEN 'quininha' THEN 5 WHEN 'seninha' THEN 6 WHEN 'super15' THEN 15 END $$;

CREATE FUNCTION "caixa_max_number"(p_game text) RETURNS integer
  LANGUAGE sql IMMUTABLE
  AS $$ SELECT CASE p_game WHEN 'quininha' THEN 80 WHEN 'seninha' THEN 60 WHEN 'super15' THEN 25 END $$;

-- Prefixo do código da tabela (QUI12) e do código da extração no pule (QUI6890); nome no pule.
CREATE FUNCTION "caixa_code_prefix"(p_game text) RETURNS text
  LANGUAGE sql IMMUTABLE
  AS $$ SELECT CASE p_game WHEN 'quininha' THEN 'QUI' WHEN 'seninha' THEN 'SEN' WHEN 'super15' THEN 'SUP' END $$;

CREATE FUNCTION "caixa_ticket_name"(p_game text) RETURNS text
  LANGUAGE sql IMMUTABLE
  AS $$ SELECT upper(p_game) $$;

-- Dezenas com 2 dígitos, de 01 a p_max, em ordem estritamente crescente (sem repetir), sem nulos, numa dimensão.
CREATE FUNCTION "caixa_numbers_valid"(p_numbers text[], p_max integer) RETURNS boolean
  LANGUAGE plpgsql IMMUTABLE
  AS $$
DECLARE
  v_number text;
  v_previous integer := 0;
BEGIN
  IF p_numbers IS NULL OR p_max IS NULL OR array_ndims(p_numbers) IS DISTINCT FROM 1 THEN
    RETURN false;
  END IF;
  FOREACH v_number IN ARRAY p_numbers LOOP
    IF v_number IS NULL OR v_number !~ '^[0-9]{2}$' THEN
      RETURN false;
    END IF;
    IF v_number::integer <= v_previous OR v_number::integer > p_max THEN
      RETURN false;
    END IF;
    v_previous := v_number::integer;
  END LOOP;
  RETURN true;
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. Cotação por tabela (como traditional_quotes / fazendinha_quotes).
-- ---------------------------------------------------------------------------
ALTER TABLE "caixa_quotes"
  ADD CONSTRAINT "caixa_quotes_prize_range" CHECK ("prize_cents" BETWEEN 0 AND 100000000),
  ADD CONSTRAINT "caixa_quotes_code" CHECK (
    CASE WHEN "code" ~ '^(QUI|SEN|SUP)[0-9]{2}$'
      THEN substr("code", 4)::integer = ANY ("caixa_sizes"(CASE left("code", 3)
             WHEN 'QUI' THEN 'quininha' WHEN 'SEN' THEN 'seninha' ELSE 'super15' END))
      ELSE false END
  );

ALTER TABLE "caixa_quotes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "caixa_quotes" FORCE ROW LEVEL SECURITY;
CREATE POLICY "caixa_quotes_tenant_isolation" ON "caixa_quotes"
  FOR ALL
  USING ("tenant_id" = "app_current_tenant_id"())
  WITH CHECK ("tenant_id" = "app_current_tenant_id"());

-- ---------------------------------------------------------------------------
-- 2. Próximo concurso e resultados (globais; o manual é da banca que lançou).
-- ---------------------------------------------------------------------------
ALTER TABLE "caixa_schedules"
  ADD CONSTRAINT "caixa_schedules_game" CHECK ("caixa_is_game"("game")),
  ADD CONSTRAINT "caixa_schedules_contest_range" CHECK ("next_contest" BETWEEN 1 AND 99999),
  ADD CONSTRAINT "caixa_schedules_date_range" CHECK ("next_date" >= DATE '2020-01-01');

ALTER TABLE "caixa_results"
  ALTER COLUMN "numbers" SET NOT NULL,
  ADD CONSTRAINT "caixa_results_game" CHECK ("caixa_is_game"("game")),
  ADD CONSTRAINT "caixa_results_contest_range" CHECK ("contest" BETWEEN 1 AND 99999),
  ADD CONSTRAINT "caixa_results_date_range" CHECK ("draw_date" >= DATE '2000-01-01'),
  ADD CONSTRAINT "caixa_results_numbers" CHECK (
    cardinality("numbers") = "caixa_drawn"("game") AND "caixa_numbers_valid"("numbers", "caixa_max_number"("game"))
  ),
  ADD CONSTRAINT "caixa_results_source" CHECK (
    ("source" IN ('CAIXA', 'RESERVA') AND "tenant_id" IS NULL) OR ("source" = 'MANUAL' AND "tenant_id" IS NOT NULL)
  ),
  ADD CONSTRAINT "caixa_results_revision_positive" CHECK ("revision" >= 1);

-- Um oficial por jogo + concurso; um manual por banca, jogo e concurso.
CREATE UNIQUE INDEX "caixa_results_official_key" ON "caixa_results"("game", "contest") WHERE "tenant_id" IS NULL;
CREATE UNIQUE INDEX "caixa_results_manual_key" ON "caixa_results"("game", "contest", "tenant_id")
  WHERE "tenant_id" IS NOT NULL;

ALTER TABLE "caixa_result_revisions"
  ALTER COLUMN "numbers" SET NOT NULL,
  ADD CONSTRAINT "caixa_result_revisions_source" CHECK ("source" IN ('CAIXA', 'RESERVA', 'MANUAL')),
  ADD CONSTRAINT "caixa_result_revisions_revision_positive" CHECK ("revision" >= 1);

-- Versões, como em lottery_results: inclusão sempre como revisão 1 com as datas do banco; alteração só do conteúdo
-- (dezenas e data). Sem mudança de conteúdo é ignorada; com mudança, a versão anterior vai para o histórico.
CREATE FUNCTION "caixa_results_insert"() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  NEW."revision" := 1;
  NEW."received_at" := clock_timestamp();
  NEW."updated_at" := NEW."received_at";
  RETURN NEW;
END;
$$;

CREATE TRIGGER "caixa_results_insert"
  BEFORE INSERT ON "caixa_results"
  FOR EACH ROW EXECUTE FUNCTION "caixa_results_insert"();

CREATE FUNCTION "caixa_results_update"() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF NEW."id" <> OLD."id" OR NEW."game" <> OLD."game" OR NEW."contest" <> OLD."contest"
     OR NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" THEN
    RAISE EXCEPTION 'caixa result identity is immutable' USING ERRCODE = 'SJ006';
  END IF;
  IF NEW."numbers" = OLD."numbers" AND NEW."draw_date" = OLD."draw_date" THEN
    RETURN NULL;
  END IF;
  INSERT INTO "caixa_result_revisions" ("result_id", "revision", "numbers", "source", "received_at")
  VALUES (OLD."id", OLD."revision", OLD."numbers", OLD."source", OLD."updated_at");
  NEW."revision" := OLD."revision" + 1;
  NEW."received_at" := OLD."received_at";
  NEW."updated_at" := clock_timestamp();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION "caixa_results_update"() FROM PUBLIC;

CREATE TRIGGER "caixa_results_update"
  BEFORE UPDATE ON "caixa_results"
  FOR EACH ROW EXECUTE FUNCTION "caixa_results_update"();

CREATE FUNCTION "caixa_results_no_delete"() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  RAISE EXCEPTION 'caixa results cannot be deleted' USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER "caixa_results_no_delete"
  BEFORE DELETE ON "caixa_results"
  FOR EACH ROW EXECUTE FUNCTION "caixa_results_no_delete"();

-- A role de runtime vê os oficiais e os manuais da banca do contexto. RLS sem FORCE: as funções de gravação (SECURITY
-- DEFINER, da dona) enxergam todos — o oficial novo substitui os manuais de todas as bancas.
ALTER TABLE "caixa_results" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "caixa_results_visible" ON "caixa_results"
  FOR SELECT
  USING ("tenant_id" IS NULL OR "tenant_id" = "app_current_tenant_id"());

-- Resultado oficial (API da Caixa ou a reserva): inclui ou corrige e leva as mesmas dezenas aos manuais do concurso
-- (o oficial manda; a diferença em pule já apurado vira aviso). Devolve created / updated / unchanged e a revisão.
CREATE FUNCTION "caixa_result_store"(p_game text, p_contest integer, p_date date, p_numbers text[], p_source text)
  RETURNS TABLE ("status" text, "revision" integer)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_revision integer;
BEGIN
  IF p_source NOT IN ('CAIXA', 'RESERVA') THEN
    RAISE EXCEPTION 'invalid caixa result source' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO "caixa_results" AS t ("game", "contest", "draw_date", "numbers", "source")
  VALUES (p_game, p_contest, p_date, p_numbers, p_source)
  ON CONFLICT ("game", "contest") WHERE "tenant_id" IS NULL DO UPDATE SET
    "numbers" = EXCLUDED."numbers",
    "draw_date" = EXCLUDED."draw_date",
    "source" = EXCLUDED."source"
  RETURNING t."revision" INTO v_revision;

  UPDATE "caixa_results"
     SET "numbers" = p_numbers, "draw_date" = p_date
   WHERE "game" = p_game AND "contest" = p_contest AND "tenant_id" IS NOT NULL;

  IF v_revision IS NULL THEN
    RETURN QUERY SELECT 'unchanged'::text, NULL::integer;
  ELSIF v_revision = 1 THEN
    RETURN QUERY SELECT 'created'::text, v_revision;
  ELSE
    RETURN QUERY SELECT 'updated'::text, v_revision;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION "caixa_result_store"(text, integer, date, text[], text) FROM PUBLIC;

-- Resultado lançado no painel (Gerente da banca do contexto), só enquanto não há o oficial e o concurso não foi
-- cancelado na banca. Lançar de novo corrige (nova revisão). Devolve o id.
CREATE FUNCTION "caixa_result_manual"(p_actor uuid, p_game text, p_contest integer, p_date date, p_numbers text[])
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_tenant uuid := "app_current_tenant_id"();
  v_id uuid;
BEGIN
  PERFORM "operator_assert_manager"(p_actor);
  -- Mesma trava da venda e do cancelamento do concurso na banca.
  PERFORM pg_advisory_xact_lock(7202, hashtext(v_tenant::text || ':' || p_game || ':' || p_contest::text));
  IF EXISTS (SELECT 1 FROM "caixa_results" WHERE "game" = p_game AND "contest" = p_contest AND "tenant_id" IS NULL) THEN
    RAISE EXCEPTION 'official caixa result already exists' USING ERRCODE = 'SJ027';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "caixa_contest_cancellations"
     WHERE "tenant_id" = v_tenant AND "game" = p_game AND "contest" = p_contest
  ) THEN
    RAISE EXCEPTION 'caixa contest canceled' USING ERRCODE = 'SJ026';
  END IF;
  INSERT INTO "caixa_results" AS t ("tenant_id", "game", "contest", "draw_date", "numbers", "source")
  VALUES (v_tenant, p_game, p_contest, p_date, p_numbers, 'MANUAL')
  ON CONFLICT ("game", "contest", "tenant_id") WHERE "tenant_id" IS NOT NULL DO UPDATE SET
    "numbers" = EXCLUDED."numbers",
    "draw_date" = EXCLUDED."draw_date";
  SELECT "id" INTO v_id FROM "caixa_results"
   WHERE "game" = p_game AND "contest" = p_contest AND "tenant_id" = v_tenant;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION "caixa_result_manual"(uuid, text, integer, date, text[]) FROM PUBLIC;

-- Resultado que vale para a banca: o oficial; sem ele, o lançado por ela. SECURITY INVOKER (RLS da banca).
CREATE FUNCTION "caixa_result_for"(p_game text, p_contest integer) RETURNS "caixa_results"
  LANGUAGE sql STABLE
  AS $$
  SELECT * FROM "caixa_results"
   WHERE "game" = p_game AND "contest" = p_contest
     AND ("tenant_id" IS NULL OR "tenant_id" = "app_current_tenant_id"())
   ORDER BY ("tenant_id" IS NULL) DESC
   LIMIT 1
$$;

-- ---------------------------------------------------------------------------
-- Cancelamentos de concurso (somente leitura para a API; gravados por caixa_contest_cancel).
-- ---------------------------------------------------------------------------
ALTER TABLE "caixa_contest_cancellations"
  ADD CONSTRAINT "caixa_contest_cancellations_game" CHECK ("caixa_is_game"("game")),
  ADD CONSTRAINT "caixa_contest_cancellations_contest_range" CHECK ("contest" BETWEEN 1 AND 99999),
  ADD CONSTRAINT "caixa_contest_cancellations_reason" CHECK (char_length(btrim("reason")) BETWEEN 3 AND 200),
  ADD CONSTRAINT "caixa_contest_cancellations_amounts" CHECK ("refunded_count" >= 0 AND "refunded_cents" >= 0);

ALTER TABLE "caixa_contest_cancellations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "caixa_contest_cancellations" FORCE ROW LEVEL SECURITY;
CREATE POLICY "caixa_contest_cancellations_tenant_isolation" ON "caixa_contest_cancellations"
  FOR ALL
  USING ("tenant_id" = "app_current_tenant_id"())
  WITH CHECK ("tenant_id" = "app_current_tenant_id"());

-- ---------------------------------------------------------------------------
-- 3. Pules dos jogos da Caixa em lottery_tickets.
-- ---------------------------------------------------------------------------
ALTER TABLE "lottery_tickets"
  DROP CONSTRAINT "lottery_tickets_game",
  ADD CONSTRAINT "lottery_tickets_game" CHECK (
    "game" IN ('tradicional', 'tradicional_10', 'quininha', 'seninha', 'super15')
  ),
  ADD CONSTRAINT "lottery_tickets_contest" CHECK (
    "caixa_is_game"("game") = ("contest" IS NOT NULL) AND ("contest" IS NULL OR "contest" BETWEEN 1 AND 99999)
  );

-- Venda num concurso: o próximo da sincronização ou o seguinte (venda depois do fechamento do próximo), sem resultado
-- (oficial ou manual da banca), não cancelado na banca, antes do horário limite (calculado pela API com o horário do
-- sorteio configurado) e com a data prevista na janela de uma semana. SQLSTATE SJ002 (DRAW_CLOSED). A trava
-- compartilhada por banca + concurso espera um cancelamento ou lançamento manual em andamento (e vice-versa).
CREATE FUNCTION "caixa_contest_for_sale"(p_tenant uuid, p_game text, p_contest integer, p_date date, p_closes timestamptz)
  RETURNS void
  LANGUAGE plpgsql
  AS $$
DECLARE
  v_schedule "caixa_schedules"%ROWTYPE;
BEGIN
  IF p_contest IS NULL OR p_closes IS NULL OR p_date IS NULL THEN
    RAISE EXCEPTION 'caixa contest not for sale' USING ERRCODE = 'SJ002';
  END IF;
  PERFORM pg_advisory_xact_lock_shared(7202, hashtext(p_tenant::text || ':' || p_game || ':' || p_contest::text));
  IF clock_timestamp() >= p_closes OR p_closes > clock_timestamp() + interval '8 days'
     OR p_date < "brasilia_today"() OR p_date > "brasilia_today"() + 7 THEN
    RAISE EXCEPTION 'caixa contest closed' USING ERRCODE = 'SJ002';
  END IF;
  SELECT * INTO v_schedule FROM "caixa_schedules" WHERE "game" = p_game;
  IF NOT FOUND OR p_contest < v_schedule."next_contest" OR p_contest > v_schedule."next_contest" + 1 THEN
    RAISE EXCEPTION 'caixa contest not for sale' USING ERRCODE = 'SJ002';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "caixa_results" r
     WHERE r."game" = p_game AND r."contest" = p_contest AND (r."tenant_id" IS NULL OR r."tenant_id" = p_tenant)
  ) OR EXISTS (
    SELECT 1 FROM "caixa_contest_cancellations" c
     WHERE c."tenant_id" = p_tenant AND c."game" = p_game AND c."contest" = p_contest
  ) THEN
    RAISE EXCEPTION 'caixa contest closed' USING ERRCODE = 'SJ002';
  END IF;
END;
$$;

-- Venda: nos jogos da Caixa, o concurso (acima); o nome e o código gravados no pule são sempre os do jogo e do concurso.
-- Na Tradicional, igual à versão anterior (migration lottery_game_10).
CREATE OR REPLACE FUNCTION "lottery_tickets_draw_open"() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF "caixa_is_game"(NEW."game") THEN
    PERFORM "caixa_contest_for_sale"(NEW."tenant_id", NEW."game", NEW."contest", NEW."draw_date", NEW."closes_at");
    NEW."lottery" := "caixa_ticket_name"(NEW."game");
    NEW."draw_code" := "caixa_code_prefix"(NEW."game") || NEW."contest"::text;
    RETURN NEW;
  END IF;
  NEW."closes_at" := "draw_for_sale"(NEW."tenant_id", NEW."lottery", NEW."draw_hour", NEW."draw_date",
                                     "lottery_ticket_draw_game"(NEW."game"));
  NEW."draw_code" := (SELECT "code" FROM "draws" WHERE "tenant_id" = NEW."tenant_id" AND "name" = NEW."lottery");
  RETURN NEW;
END;
$$;

-- Volante de um jogo da Caixa: modalidade "<jogo>_<N>" do jogo do pule e da tabela, colocação "concurso", "Todos", sem
-- brinde, N dezenas válidas em ordem crescente e o possível prêmio = valor × cotação ÷ R$ 1,00 (para baixo).
CREATE FUNCTION "caixa_item_valid"(
  p_game text, p_modality text, p_placement text, p_split text, p_guesses text[], p_amount bigint, p_quote integer,
  p_possible bigint, p_gift boolean, p_centena integer
) RETURNS boolean
  LANGUAGE plpgsql IMMUTABLE
  AS $$
DECLARE
  v_size integer;
BEGIN
  IF p_gift OR p_centena IS NOT NULL OR p_placement <> 'concurso' OR p_split <> 'total'
     OR p_modality !~ ('^' || p_game || '_[0-9]{2}$') THEN
    RETURN false;
  END IF;
  v_size := split_part(p_modality, '_', 2)::integer;
  RETURN v_size = ANY ("caixa_sizes"(p_game))
     AND cardinality(p_guesses) = v_size
     AND "caixa_numbers_valid"(p_guesses, "caixa_max_number"(p_game))
     AND p_quote > 0
     AND p_possible = floor(p_amount::numeric * p_quote / 100)::bigint;
END;
$$;

-- Item novo: nos jogos da Caixa, o volante (acima); na Tradicional, a colocação do jogo do pule (como antes).
CREATE OR REPLACE FUNCTION "lottery_ticket_items_placement_game"() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
DECLARE
  v_game text;
BEGIN
  SELECT "game" INTO v_game FROM "lottery_tickets" WHERE "tenant_id" = NEW."tenant_id" AND "id" = NEW."ticket_id";
  IF "caixa_is_game"(v_game) THEN
    IF NOT "caixa_item_valid"(v_game, NEW."modality", NEW."placement", NEW."split", NEW."guesses", NEW."amount_cents",
                              NEW."quote_cents", NEW."possible_prize_cents", NEW."is_gift", NEW."centena_quote_cents")
    THEN
      RAISE EXCEPTION 'invalid caixa ticket item' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF v_game IS NULL OR NOT "lottery_placement_allowed"(v_game, NEW."placement") THEN
    RAISE EXCEPTION 'placement not allowed for the lottery game' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- Milhar Brinde: só na Tradicional. O resto igual à versão anterior (migration gift_milhar).
CREATE OR REPLACE FUNCTION "lottery_ticket_items_gift_rules"() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
DECLARE
  v_ticket "lottery_tickets"%ROWTYPE;
  v_settings "tenant_settings"%ROWTYPE;
BEGIN
  SELECT * INTO v_ticket FROM "lottery_tickets" WHERE "tenant_id" = NEW."tenant_id" AND "id" = NEW."ticket_id";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'gift milhar without ticket' USING ERRCODE = 'check_violation';
  END IF;
  IF "caixa_is_game"(v_ticket."game") THEN
    RAISE EXCEPTION 'gift milhar not allowed for this ticket' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO v_settings FROM "tenant_settings" WHERE "tenant_id" = NEW."tenant_id";
  IF NOT FOUND OR NOT v_settings."gift_milhar_enabled"
     OR v_ticket."total_cents" < v_settings."gift_milhar_min_pule_cents"
     OR NEW."amount_cents" <> v_settings."gift_milhar_stake_cents"
     OR NEW."placement" <> v_settings."gift_milhar_placement"
     OR NOT EXISTS (
       SELECT 1 FROM "users" u
        WHERE u."tenant_id" = NEW."tenant_id" AND u."id" = v_ticket."user_id" AND u."gift_milhar_enabled"
     ) THEN
    RAISE EXCEPTION 'gift milhar not allowed for this ticket' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- Débito: nos jogos da Caixa, sem bônus de recarga (o débito sai do Saldo e depois dos Prêmios) e fora do limite
-- diário da unidade; a comissão é sobre todo o valor. Na Tradicional, igual à versão anterior (migration unit_rules).
CREATE OR REPLACE FUNCTION "lottery_debit"(p_ticket_id uuid) RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_tenant uuid := "app_current_tenant_id"();
  v_ticket "lottery_tickets"%ROWTYPE;
  v_wallet "wallets"%ROWTYPE;
  v_caixa boolean;
  v_items bigint;
  v_from_bonus bigint;
  v_from_balance bigint;
  v_from_prizes bigint;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'tenant context required' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_ticket FROM "lottery_tickets" WHERE "tenant_id" = v_tenant AND "id" = p_ticket_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ticket not found' USING ERRCODE = 'no_data_found';
  END IF;
  v_caixa := "caixa_is_game"(v_ticket."game");

  SELECT COALESCE(sum("total_cents"), 0) INTO v_items
    FROM "lottery_ticket_items" WHERE "tenant_id" = v_tenant AND "ticket_id" = p_ticket_id;
  IF v_items = 0 OR v_items <> v_ticket."total_cents" THEN
    RAISE EXCEPTION 'ticket total does not match its items' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_wallet FROM "wallets" WHERE "tenant_id" = v_tenant AND "user_id" = v_ticket."user_id" FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'wallet not found' USING ERRCODE = 'no_data_found';
  END IF;
  IF NOT v_caixa THEN
    PERFORM "unit_daily_limit_check"(v_tenant, v_ticket."user_id");
  END IF;
  IF (CASE WHEN v_caixa THEN 0 ELSE v_wallet."bonus_jb" END) + v_wallet."balance_jb" + v_wallet."prizes_jb"
     < v_ticket."total_cents" THEN
    RAISE EXCEPTION 'insufficient funds' USING ERRCODE = 'SJ001';
  END IF;

  v_from_bonus := CASE WHEN v_caixa THEN 0 ELSE LEAST(v_wallet."bonus_jb", v_ticket."total_cents") END;
  v_from_balance := LEAST(v_wallet."balance_jb", v_ticket."total_cents" - v_from_bonus);
  v_from_prizes := v_ticket."total_cents" - v_from_bonus - v_from_balance;
  UPDATE "wallets"
     SET "bonus_jb"   = "bonus_jb" - v_from_bonus,
         "balance_jb" = "balance_jb" - v_from_balance,
         "prizes_jb"  = "prizes_jb" - v_from_prizes,
         "updated_at" = now()
   WHERE "id" = v_wallet."id";

  INSERT INTO "wallet_entries" ("tenant_id", "user_id", "kind", "balance_jb_delta", "prizes_jb_delta", "bonus_jb_delta",
                                "lottery_ticket_id")
  VALUES (v_tenant, v_ticket."user_id", 'LOTTERY_BET', -v_from_balance, -v_from_prizes, -v_from_bonus, p_ticket_id);

  PERFORM "bet_commission_credit"(v_tenant, v_ticket."user_id", v_from_balance + v_from_prizes, p_ticket_id, NULL);
END;
$$;

-- Limite diário: só Tradicional (sem cancelados) + Fazendinha; os jogos da Caixa não contam. O resto igual à versão
-- anterior (migration unit_rules).
CREATE OR REPLACE FUNCTION "unit_today_spent"(p_user uuid) RETURNS bigint
  LANGUAGE sql
  SET search_path = public, pg_temp
  AS $$
  WITH today AS (
    SELECT ("brasilia_today"()::timestamp AT TIME ZONE 'America/Sao_Paulo') AS start_at
  )
  SELECT COALESCE((
           SELECT sum(t."total_cents") FROM "lottery_tickets" t, today
            WHERE t."tenant_id" = "app_current_tenant_id"() AND t."user_id" = p_user
              AND t."canceled_at" IS NULL AND t."created_at" >= today.start_at
              AND NOT "caixa_is_game"(t."game")), 0)::bigint
       + COALESCE((
           SELECT sum(b."total_cents") FROM "fazendinha_bets" b, today
            WHERE b."tenant_id" = "app_current_tenant_id"() AND b."user_id" = p_user
              AND b."created_at" >= today.start_at), 0)::bigint
$$;

-- Travas do cadastro de sorteios: os pules dos jogos da Caixa não dependem de sorteio do cadastro (um sorteio com o
-- mesmo nome não fica preso a eles). O resto igual às versões anteriores (migrations draws e lottery_game_10).
CREATE OR REPLACE FUNCTION "draw_has_bets"(p_tenant uuid, p_name text, p_hour integer) RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
  SELECT EXISTS (
    SELECT 1 FROM "fazendinha_bets" b WHERE b."tenant_id" = p_tenant AND b."lottery" = p_name AND b."draw_hour" = p_hour
  ) OR EXISTS (
    SELECT 1 FROM "lottery_tickets" t
     WHERE t."tenant_id" = p_tenant AND t."lottery" = p_name AND t."draw_hour" = p_hour
       AND NOT "caixa_is_game"(t."game")
  )
$$;

CREATE OR REPLACE FUNCTION "draw_orphans_bets"(p_draw "draws") RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
  SELECT EXISTS (
    SELECT 1 FROM "fazendinha_bets" b
    WHERE b."tenant_id" = p_draw."tenant_id" AND b."lottery" = p_draw."name"
      AND b."draw_hour" = p_draw."draw_minutes" / 60 AND b."draw_date" >= "brasilia_today"()
      AND NOT (p_draw."fazendinha" AND "draw_runs_on"(p_draw, b."draw_date"))
  ) OR EXISTS (
    SELECT 1 FROM "lottery_tickets" t
    WHERE t."tenant_id" = p_draw."tenant_id" AND t."lottery" = p_draw."name"
      AND t."draw_hour" = p_draw."draw_minutes" / 60 AND t."draw_date" >= "brasilia_today"()
      AND NOT "caixa_is_game"(t."game")
      AND NOT ((CASE t."game" WHEN 'tradicional_10' THEN p_draw."lotteries_10" ELSE p_draw."lotteries" END)
               AND "draw_runs_on"(p_draw, t."draw_date"))
  )
$$;

-- ---------------------------------------------------------------------------
-- 4. Apuração pelo resultado do concurso.
-- ---------------------------------------------------------------------------
ALTER TABLE "pule_settlements"
  ADD CONSTRAINT "pule_settlements_result" CHECK (
    num_nonnulls("result_id", "caixa_result_id") = 1
    AND ("caixa_result_id" IS NULL OR "game" = 'lotteries')
  );

-- O que foi apurado e pago não muda (agora com o resultado do concurso); só a conferência avança. Nada é apagado.
CREATE OR REPLACE FUNCTION "pule_settlements_guard"() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'pule settlements cannot be deleted' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW."id", NEW."tenant_id", NEW."user_id", NEW."game", NEW."pule_number", NEW."lottery_ticket_id",
      NEW."fazendinha_bet_id", NEW."draw_date", NEW."result_id", NEW."caixa_result_id", NEW."settled_revision",
      NEW."prize_cents", NEW."settled_at")
     IS DISTINCT FROM
     (OLD."id", OLD."tenant_id", OLD."user_id", OLD."game", OLD."pule_number", OLD."lottery_ticket_id",
      OLD."fazendinha_bet_id", OLD."draw_date", OLD."result_id", OLD."caixa_result_id", OLD."settled_revision",
      OLD."prize_cents", OLD."settled_at")
     OR NEW."checked_revision" <= OLD."checked_revision" THEN
    RAISE EXCEPTION 'pule settlement is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- Prêmio exato de um pule dos jogos da Caixa pelas dezenas sorteadas: cada volante que contém todas elas paga valor ×
-- cotação gravada ÷ R$ 1,00 (para baixo); os itens premiados (pule_prizes.items) com as dezenas marcadas.
CREATE FUNCTION "caixa_ticket_prize"(p_tenant uuid, p_ticket_id uuid, p_drawn text[], OUT prize bigint, OUT items jsonb)
  LANGUAGE sql STABLE
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  WITH won AS (
    SELECT i."position", i."guesses", floor(i."amount_cents"::numeric * i."quote_cents" / 100)::bigint AS prize
      FROM "lottery_ticket_items" i
     WHERE i."tenant_id" = p_tenant AND i."ticket_id" = p_ticket_id AND NOT i."is_gift"
       AND cardinality(p_drawn) > 0 AND p_drawn <@ i."guesses"
  )
  SELECT COALESCE(sum(w.prize) FILTER (WHERE w.prize > 0), 0)::bigint,
         jsonb_agg(jsonb_build_object('position', w."position", 'guesses', to_jsonb(w."guesses"),
                                      'prizeCents', w.prize) ORDER BY w."position") FILTER (WHERE w.prize > 0)
    FROM won w
$$;

REVOKE ALL ON FUNCTION "caixa_ticket_prize"(uuid, uuid, text[]) FROM PUBLIC;

-- Apura um pule dos jogos da Caixa. O prêmio da API tem de ser exatamente o calculado aqui; os itens são montados aqui.
-- Resultado: o oficial do concurso ou, sem ele, o manual da banca; recebido depois da venda; na revisão informada
-- (SJ007 se mudou). Devolve false se o pule já estava apurado. Travas: pule, resultado, carteira.
CREATE FUNCTION "caixa_settle"(p_ticket_id uuid, p_result_id uuid, p_revision integer, p_prize bigint)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_tenant uuid := "app_current_tenant_id"();
  v_ticket "lottery_tickets"%ROWTYPE;
  v_result "caixa_results"%ROWTYPE;
  v_prize bigint;
  v_items jsonb;
  v_prize_id uuid;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'tenant context required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_ticket FROM "lottery_tickets" WHERE "tenant_id" = v_tenant AND "id" = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ticket not found' USING ERRCODE = 'no_data_found';
  END IF;
  IF EXISTS (SELECT 1 FROM "pule_settlements" WHERE "tenant_id" = v_tenant AND "lottery_ticket_id" = p_ticket_id) THEN
    RETURN false;
  END IF;
  IF NOT "caixa_is_game"(v_ticket."game") OR v_ticket."canceled_at" IS NOT NULL THEN
    RAISE EXCEPTION 'pule cannot be settled with a caixa result' USING ERRCODE = 'SJ008';
  END IF;

  SELECT * INTO v_result FROM "caixa_results" WHERE "id" = p_result_id FOR SHARE;
  IF NOT FOUND OR (v_result."tenant_id" IS NOT NULL AND v_result."tenant_id" <> v_tenant)
     OR v_result."game" <> v_ticket."game" OR v_result."contest" <> v_ticket."contest" THEN
    RAISE EXCEPTION 'result is not the pule contest result' USING ERRCODE = 'SJ008';
  END IF;
  -- Manual com o oficial já gravado: vale o oficial (a API lê de novo).
  IF v_result."tenant_id" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "caixa_results"
     WHERE "game" = v_result."game" AND "contest" = v_result."contest" AND "tenant_id" IS NULL
  ) THEN
    RAISE EXCEPTION 'official result available' USING ERRCODE = 'SJ007';
  END IF;
  IF v_result."revision" <> p_revision THEN
    RAISE EXCEPTION 'result changed' USING ERRCODE = 'SJ007';
  END IF;
  IF v_ticket."created_at" >= v_result."received_at" THEN
    RAISE EXCEPTION 'pule sold after the result arrived' USING ERRCODE = 'SJ008';
  END IF;

  SELECT p.prize, p.items INTO v_prize, v_items FROM "caixa_ticket_prize"(v_tenant, p_ticket_id, v_result."numbers") p;
  IF p_prize IS DISTINCT FROM v_prize THEN
    RAISE EXCEPTION 'caixa prize does not match the result' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO "pule_settlements" ("tenant_id", "user_id", "game", "pule_number", "lottery_ticket_id", "draw_date",
                                  "caixa_result_id", "settled_revision", "prize_cents", "checked_revision",
                                  "checked_prize_cents")
  VALUES (v_tenant, v_ticket."user_id", 'lotteries', v_ticket."pule_number", v_ticket."id", v_ticket."draw_date",
          v_result."id", p_revision, v_prize, p_revision, v_prize);

  -- Prêmio e comissões como em pule_settlement_record (migration commission_on_settlement).
  IF v_prize > 0 THEN
    INSERT INTO "pule_prizes" ("tenant_id", "user_id", "game", "pule_number", "draw_date", "lottery", "draw_hour",
                               "draw_code", "stake_cents", "prize_cents", "items")
    VALUES (v_tenant, v_ticket."user_id", 'lotteries', v_ticket."pule_number", v_ticket."draw_date", v_ticket."lottery",
            v_ticket."draw_hour", v_ticket."draw_code", v_ticket."total_cents", v_prize, v_items)
    RETURNING "id" INTO v_prize_id;
    UPDATE "wallets" SET "prizes_jb" = "prizes_jb" + v_prize, "updated_at" = now()
     WHERE "tenant_id" = v_tenant AND "user_id" = v_ticket."user_id";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'wallet not found' USING ERRCODE = 'no_data_found';
    END IF;
    INSERT INTO "wallet_entries" ("tenant_id", "user_id", "kind", "balance_jb_delta", "prizes_jb_delta", "pule_prize_id",
                                  "note")
    VALUES (v_tenant, v_ticket."user_id", 'PRIZE', 0, v_prize, v_prize_id, 'Prêmio');
  END IF;
  PERFORM "bet_commission_pay"(v_tenant, v_ticket."id", NULL);
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION "caixa_settle"(uuid, uuid, integer, bigint) FROM PUBLIC;

-- Resultado corrigido depois da apuração: nos jogos da Caixa, o prêmio pelas dezenas novas tem de ser o calculado aqui.
-- O resto igual à versão anterior (migration prize_settlement).
CREATE OR REPLACE FUNCTION "pule_settlement_check"(p_settlement_id uuid, p_revision integer, p_prize bigint, p_items jsonb)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_tenant uuid := "app_current_tenant_id"();
  v_settlement "pule_settlements"%ROWTYPE;
  v_result "lottery_results"%ROWTYPE;
  v_caixa "caixa_results"%ROWTYPE;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'tenant context required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_settlement FROM "pule_settlements" WHERE "tenant_id" = v_tenant AND "id" = p_settlement_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'settlement not found' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_settlement."checked_revision" >= p_revision THEN
    RETURN false;
  END IF;
  IF v_settlement."caixa_result_id" IS NOT NULL THEN
    SELECT * INTO v_caixa FROM "caixa_results" WHERE "id" = v_settlement."caixa_result_id" FOR SHARE;
    IF v_caixa."revision" <> p_revision THEN
      RAISE EXCEPTION 'result changed' USING ERRCODE = 'SJ007';
    END IF;
    IF p_prize IS DISTINCT FROM (SELECT p.prize FROM "caixa_ticket_prize"(v_tenant, v_settlement."lottery_ticket_id",
                                                                           v_caixa."numbers") p) THEN
      RAISE EXCEPTION 'caixa prize does not match the result' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    SELECT * INTO v_result FROM "lottery_results" WHERE "id" = v_settlement."result_id" FOR SHARE;
    IF v_result."revision" <> p_revision THEN
      RAISE EXCEPTION 'result changed' USING ERRCODE = 'SJ007';
    END IF;
    IF v_settlement."game" = 'lotteries' THEN
      PERFORM "lottery_prize_within_limits"(v_tenant, v_settlement."lottery_ticket_id", p_prize, p_items);
    ELSIF p_prize IS DISTINCT FROM "fazendinha_expected_prize"(v_tenant, v_settlement."fazendinha_bet_id",
                                                               v_result."prizes"[1]) THEN
      RAISE EXCEPTION 'fazendinha prize does not match the result' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  UPDATE "pule_settlements"
     SET "checked_revision" = p_revision, "checked_prize_cents" = p_prize, "checked_at" = clock_timestamp()
   WHERE "id" = v_settlement."id";
  RETURN true;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Concurso cancelado de vez: devolve as apostas dos pules do concurso na banca.
-- ---------------------------------------------------------------------------

-- Devolve a aposta de um pule às mesmas bolsas e anula/estorna as comissões dele (como lottery_cancel, sem os prazos do
-- jogador). Uso interno; o pule já vem travado por quem chama.
CREATE FUNCTION "lottery_ticket_refund"(p_tenant uuid, p_ticket_id uuid, p_note text, p_now timestamptz)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_ticket "lottery_tickets"%ROWTYPE;
  v_debit "wallet_entries"%ROWTYPE;
  v_commission "bet_commissions"%ROWTYPE;
  v_wallet "wallets"%ROWTYPE;
  v_amount bigint;
  v_from_balance bigint;
  v_from_prizes bigint;
BEGIN
  SELECT * INTO v_ticket FROM "lottery_tickets" WHERE "tenant_id" = p_tenant AND "id" = p_ticket_id;
  SELECT * INTO v_debit FROM "wallet_entries"
   WHERE "tenant_id" = p_tenant AND "lottery_ticket_id" = p_ticket_id AND "kind" = 'LOTTERY_BET';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ticket debit not found' USING ERRCODE = 'no_data_found';
  END IF;

  PERFORM 1 FROM "wallets" WHERE "tenant_id" = p_tenant AND "user_id" = v_ticket."user_id" FOR UPDATE;
  UPDATE "wallets"
     SET "balance_jb" = "balance_jb" - v_debit."balance_jb_delta",
         "prizes_jb"  = "prizes_jb" - v_debit."prizes_jb_delta",
         "bonus_jb"   = "bonus_jb" - v_debit."bonus_jb_delta",
         "updated_at" = now()
   WHERE "tenant_id" = p_tenant AND "user_id" = v_ticket."user_id";
  INSERT INTO "wallet_entries" ("tenant_id", "user_id", "kind", "balance_jb_delta", "prizes_jb_delta", "bonus_jb_delta",
                                "lottery_ticket_id", "note")
  VALUES (p_tenant, v_ticket."user_id", 'LOTTERY_REFUND', -v_debit."balance_jb_delta", -v_debit."prizes_jb_delta",
          -v_debit."bonus_jb_delta", p_ticket_id, p_note);

  UPDATE "lottery_tickets" SET "canceled_at" = p_now WHERE "tenant_id" = p_tenant AND "id" = p_ticket_id;

  FOR v_commission IN
    SELECT * FROM "bet_commissions"
     WHERE "tenant_id" = p_tenant AND "lottery_ticket_id" = p_ticket_id
     ORDER BY ("beneficiary" = 'UNIT') DESC
       FOR UPDATE
  LOOP
    IF v_commission."credited_at" IS NULL THEN
      UPDATE "bet_commissions" SET "reversed_at" = p_now, "reversed_cents" = 0 WHERE "id" = v_commission."id";
      CONTINUE;
    END IF;
    v_amount := v_commission."referral_cents" + v_commission."promoter_cents" + v_commission."unit_cents";
    SELECT * INTO v_wallet FROM "wallets"
     WHERE "tenant_id" = p_tenant AND "user_id" = v_commission."user_id"
       FOR UPDATE;
    v_from_balance := LEAST(v_wallet."balance_jb", v_amount);
    v_from_prizes := LEAST(v_wallet."prizes_jb", v_amount - v_from_balance);
    IF v_from_balance + v_from_prizes > 0 THEN
      UPDATE "wallets"
         SET "balance_jb" = "balance_jb" - v_from_balance,
             "prizes_jb"  = "prizes_jb" - v_from_prizes,
             "updated_at" = now()
       WHERE "id" = v_wallet."id";
      INSERT INTO "wallet_entries" ("tenant_id", "user_id", "kind", "balance_jb_delta", "prizes_jb_delta",
                                    "bet_commission_id", "note")
      VALUES (p_tenant, v_commission."user_id", 'COMMISSION_REVERSAL', -v_from_balance, -v_from_prizes,
              v_commission."id", 'Estorno de comissão (pule cancelado)');
    END IF;
    UPDATE "bet_commissions" SET "reversed_at" = p_now, "reversed_cents" = v_from_balance + v_from_prizes
     WHERE "id" = v_commission."id";
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION "lottery_ticket_refund"(uuid, uuid, text, timestamptz) FROM PUBLIC;

-- Cancela o concurso na banca (Gerente). Recusado se já houver resultado (oficial ou manual da banca: SJ025) ou se já
-- estiver cancelado (SJ026). Devolve quantos pules e quanto foi devolvido.
CREATE FUNCTION "caixa_contest_cancel"(p_actor uuid, p_game text, p_contest integer, p_reason text)
  RETURNS TABLE ("refunded_count" integer, "refunded_cents" bigint)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_tenant uuid := "app_current_tenant_id"();
  v_now timestamptz := clock_timestamp();
  v_ticket "lottery_tickets"%ROWTYPE;
  v_count integer := 0;
  v_cents bigint := 0;
BEGIN
  PERFORM "operator_assert_manager"(p_actor);
  IF NOT "caixa_is_game"(p_game) THEN
    RAISE EXCEPTION 'invalid caixa game' USING ERRCODE = 'check_violation';
  END IF;
  -- Exclusiva: espera as vendas em andamento deste concurso; as seguintes já veem o cancelamento.
  PERFORM pg_advisory_xact_lock(7202, hashtext(v_tenant::text || ':' || p_game || ':' || p_contest::text));
  IF EXISTS (
    SELECT 1 FROM "caixa_contest_cancellations"
     WHERE "tenant_id" = v_tenant AND "game" = p_game AND "contest" = p_contest
  ) THEN
    RAISE EXCEPTION 'caixa contest already canceled' USING ERRCODE = 'SJ026';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "caixa_results"
     WHERE "game" = p_game AND "contest" = p_contest AND ("tenant_id" IS NULL OR "tenant_id" = v_tenant)
  ) THEN
    RAISE EXCEPTION 'caixa contest has a result' USING ERRCODE = 'SJ025';
  END IF;

  FOR v_ticket IN
    SELECT * FROM "lottery_tickets" t
     WHERE t."tenant_id" = v_tenant AND t."game" = p_game AND t."contest" = p_contest AND t."canceled_at" IS NULL
       AND NOT EXISTS (SELECT 1 FROM "pule_settlements" s WHERE s."tenant_id" = v_tenant AND s."lottery_ticket_id" = t."id")
     ORDER BY t."id"
       FOR UPDATE
  LOOP
    PERFORM "lottery_ticket_refund"(v_tenant, v_ticket."id", 'Concurso cancelado', v_now);
    v_count := v_count + 1;
    v_cents := v_cents + v_ticket."total_cents";
  END LOOP;

  INSERT INTO "caixa_contest_cancellations" ("tenant_id", "game", "contest", "operator_id", "reason", "refunded_count",
                                             "refunded_cents")
  VALUES (v_tenant, p_game, p_contest, p_actor, btrim(p_reason), v_count, v_cents);
  RETURN QUERY SELECT v_count, v_cents;
END;
$$;

REVOKE ALL ON FUNCTION "caixa_contest_cancel"(uuid, text, integer, text) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- Privilégios da role de runtime.
-- ---------------------------------------------------------------------------
REVOKE ALL ON "caixa_quotes", "caixa_schedules", "caixa_results", "caixa_result_revisions",
              "caixa_contest_cancellations" FROM PUBLIC;
GRANT SELECT ON "caixa_quotes" TO "sysjb_app";
GRANT INSERT ("tenant_id", "quote_table_id", "code", "prize_cents", "updated_at") ON "caixa_quotes" TO "sysjb_app";
GRANT UPDATE ("prize_cents", "updated_at") ON "caixa_quotes" TO "sysjb_app";
-- O próximo concurso é gravado pela sincronização (global, como os resultados das Loterias).
GRANT SELECT ON "caixa_schedules" TO "sysjb_app";
GRANT INSERT ("game", "next_contest", "next_date", "synced_at") ON "caixa_schedules" TO "sysjb_app";
GRANT UPDATE ("next_contest", "next_date", "synced_at") ON "caixa_schedules" TO "sysjb_app";
-- Resultados: só leitura (RLS); gravados pelas funções.
GRANT SELECT ON "caixa_results" TO "sysjb_app";
GRANT SELECT ON "caixa_contest_cancellations" TO "sysjb_app";
GRANT INSERT ("contest") ON "lottery_tickets" TO "sysjb_app";
GRANT EXECUTE ON FUNCTION "caixa_result_store"(text, integer, date, text[], text) TO "sysjb_app";
GRANT EXECUTE ON FUNCTION "caixa_result_manual"(uuid, text, integer, date, text[]) TO "sysjb_app";
GRANT EXECUTE ON FUNCTION "caixa_settle"(uuid, uuid, integer, bigint) TO "sysjb_app";
GRANT EXECUTE ON FUNCTION "caixa_contest_cancel"(uuid, text, integer, text) TO "sysjb_app";
