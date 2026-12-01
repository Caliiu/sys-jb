-- Taxa de saque da banca (Configurações > Pagamentos): fixa (centavos) + percentual (centésimos de %) do valor pedido,
-- percentual arredondado ao centavo mais próximo (meio centavo para cima). A carteira perde o valor pedido (como antes);
-- o Pix enviado ao gateway leva o líquido (valor − taxa). Taxa e líquido são gravados no pedido (retrato: mudar a
-- configuração depois não altera saques existentes). O líquido precisa alcançar o mínimo da banca (SJ024). O limite
-- automático (análise) continua sobre o valor pedido; devoluções (recusa, falha, cancelamento) devolvem o valor pedido.
-- Saques antigos: taxa 0 e líquido = valor. Padrão 0 nas duas taxas: nada muda até a banca configurar.
-- DDL no formato do Prisma; regras, preenchimento, funções e privilégios na segunda parte.

-- AlterTable
ALTER TABLE "tenant_settings" ADD COLUMN     "withdrawal_fee_fixed_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "withdrawal_fee_percent_bps" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "pix_withdrawals" ADD COLUMN     "fee_cents" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "net_cents" BIGINT;


-- ---------------------------------------------------------------------------
-- Saques existentes: líquido = valor (taxa 0). O RLS forçado e a trava de imutabilidade (finais não mudam) são
-- suspensos só aqui, para a dona preencher todas as bancas; restaurados logo abaixo.
-- ---------------------------------------------------------------------------
ALTER TABLE "pix_withdrawals" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "pix_withdrawals" DISABLE TRIGGER "pix_withdrawals_guard";
UPDATE "pix_withdrawals" SET "net_cents" = "amount_cents" - "fee_cents" WHERE "net_cents" IS NULL;
ALTER TABLE "pix_withdrawals" ENABLE TRIGGER "pix_withdrawals_guard";
ALTER TABLE "pix_withdrawals" FORCE ROW LEVEL SECURITY;

ALTER TABLE "pix_withdrawals" ALTER COLUMN "net_cents" SET NOT NULL;

ALTER TABLE "pix_withdrawals"
  ADD CONSTRAINT "pix_withdrawals_fee" CHECK (
        "fee_cents" >= 0
    AND "net_cents" = "amount_cents" - "fee_cents"
    AND "net_cents" > 0);

ALTER TABLE "tenant_settings"
  ADD CONSTRAINT "tenant_settings_withdrawal_fee" CHECK (
        "withdrawal_fee_fixed_cents" BETWEEN 0 AND 100000
    AND "withdrawal_fee_percent_bps" BETWEEN 0 AND 10000);

-- ---------------------------------------------------------------------------
-- Trava: além do que já era imutável, taxa e líquido também nunca mudam (resto igual à migration withdrawals).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "pix_withdrawals_guard"() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'withdrawals are never deleted' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" IN ('PAID', 'FAILED', 'REJECTED', 'CANCELED') THEN
    RAISE EXCEPTION 'final withdrawal is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."tenant_id" <> OLD."tenant_id" OR NEW."user_id" <> OLD."user_id"
     OR NEW."idempotency_key" <> OLD."idempotency_key" OR NEW."amount_cents" <> OLD."amount_cents"
     OR NEW."fee_cents" <> OLD."fee_cents" OR NEW."net_cents" <> OLD."net_cents"
     OR NEW."from_prizes_jb_cents" <> OLD."from_prizes_jb_cents"
     OR NEW."from_prizes_games_cents" <> OLD."from_prizes_games_cents"
     OR NEW."key_type" <> OLD."key_type" OR NEW."key_value" <> OLD."key_value" OR NEW."created_at" <> OLD."created_at"
     OR (OLD."provider_transaction_id" IS NOT NULL
         AND NEW."provider_transaction_id" IS DISTINCT FROM OLD."provider_transaction_id") THEN
    RAISE EXCEPTION 'withdrawal identity is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (
       (OLD."status" = 'REVIEW' AND NEW."status" IN ('QUEUED', 'REJECTED', 'CANCELED'))
    OR (OLD."status" = 'QUEUED' AND NEW."status" IN ('SENDING', 'REJECTED', 'REVIEW'))
    OR (OLD."status" = 'SENDING' AND NEW."status" IN ('PROCESSING', 'REVIEW', 'QUEUED', 'PAID', 'FAILED'))
    OR (OLD."status" = 'PROCESSING' AND NEW."status" IN ('PAID', 'FAILED'))) THEN
    RAISE EXCEPTION 'invalid withdrawal status change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Pedido de saque com a taxa. SJ024: o líquido (valor − taxa) fica abaixo do mínimo da banca. O resto igual à versão
-- anterior (migration unit_rules): reter prêmios, limites, saques do dia, idempotência.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "pix_withdrawal_request"(
  p_user uuid, p_amount bigint, p_key_type text, p_key_value text, p_idempotency uuid
) RETURNS TABLE ("withdrawal_id" uuid, "created" boolean)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_tenant uuid := "app_current_tenant_id"();
  v_user "users"%ROWTYPE;
  v_wallet "wallets"%ROWTYPE;
  v_existing "pix_withdrawals"%ROWTYPE;
  v_settings "tenant_settings"%ROWTYPE;
  v_enabled boolean := true;
  v_min bigint := 1000;
  v_max bigint := 500000;
  v_daily integer := 3;
  v_auto bigint := 20000;
  v_fee_fixed bigint := 0;
  v_fee_bps bigint := 0;
  v_fee bigint;
  v_today integer;
  v_jb_free bigint;
  v_from_jb bigint;
  v_from_games bigint;
  v_id uuid;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'tenant context required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_user FROM "users" WHERE "tenant_id" = v_tenant AND "id" = p_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'user not found' USING ERRCODE = 'no_data_found';
  END IF;
  SELECT * INTO v_wallet FROM "wallets" WHERE "tenant_id" = v_tenant AND "user_id" = p_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'wallet not found' USING ERRCODE = 'no_data_found';
  END IF;

  SELECT * INTO v_existing FROM "pix_withdrawals"
   WHERE "tenant_id" = v_tenant AND "user_id" = p_user AND "idempotency_key" = p_idempotency;
  IF FOUND THEN
    IF v_existing."amount_cents" <> p_amount OR v_existing."key_type" <> p_key_type
       OR v_existing."key_value" <> p_key_value THEN
      RAISE EXCEPTION 'idempotency key reused' USING ERRCODE = 'SJ013';
    END IF;
    RETURN QUERY SELECT v_existing."id", false;
    RETURN;
  END IF;

  IF v_user."status" <> 'ACTIVE' THEN
    RAISE EXCEPTION 'blocked account cannot withdraw' USING ERRCODE = 'SJ019';
  END IF;
  IF p_key_type = 'CPF' AND p_key_value IS DISTINCT FROM v_user."document" THEN
    RAISE EXCEPTION 'cpf key must be the holder' USING ERRCODE = 'SJ018';
  END IF;

  SELECT * INTO v_settings FROM "tenant_settings" WHERE "tenant_id" = v_tenant;
  IF FOUND THEN
    v_enabled := v_settings."withdrawals_enabled";
    v_min := v_settings."withdrawal_min_cents";
    v_max := v_settings."withdrawal_max_cents";
    v_daily := v_settings."withdrawal_daily_count";
    v_auto := v_settings."withdrawal_auto_limit_cents";
    v_fee_fixed := v_settings."withdrawal_fee_fixed_cents";
    v_fee_bps := v_settings."withdrawal_fee_percent_bps";
  END IF;
  IF NOT v_enabled THEN
    RAISE EXCEPTION 'withdrawals paused' USING ERRCODE = 'SJ014';
  END IF;
  IF p_amount IS NULL OR p_amount < v_min OR p_amount > v_max THEN
    RAISE EXCEPTION 'amount outside the limits' USING ERRCODE = 'SJ015';
  END IF;
  -- Taxa: fixa + percentual arredondado ao centavo mais próximo (meio para cima; valores positivos).
  v_fee := v_fee_fixed + (p_amount * v_fee_bps + 5000) / 10000;
  IF p_amount - v_fee < v_min OR p_amount - v_fee <= 0 THEN
    RAISE EXCEPTION 'net amount below the minimum' USING ERRCODE = 'SJ024';
  END IF;

  SELECT count(*) INTO v_today FROM "pix_withdrawals" w
   WHERE w."tenant_id" = v_tenant AND w."user_id" = p_user
     AND w."status" NOT IN ('CANCELED', 'REJECTED', 'FAILED')
     AND w."created_at" >= (date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo');
  IF v_today >= v_daily THEN
    RAISE EXCEPTION 'daily withdrawal limit reached' USING ERRCODE = 'SJ016';
  END IF;

  v_jb_free := CASE WHEN v_user."retain_prizes" THEN 0 ELSE v_wallet."prizes_jb" END;
  IF p_amount > v_jb_free + v_wallet."prizes_games" THEN
    IF p_amount <= v_wallet."prizes_jb" + v_wallet."prizes_games" THEN
      RAISE EXCEPTION 'lottery prizes retained' USING ERRCODE = 'SJ023';
    END IF;
    RAISE EXCEPTION 'insufficient funds' USING ERRCODE = 'SJ001';
  END IF;
  v_from_jb := LEAST(v_jb_free, p_amount);
  v_from_games := p_amount - v_from_jb;

  INSERT INTO "pix_withdrawals" ("tenant_id", "user_id", "idempotency_key", "amount_cents", "fee_cents", "net_cents",
                                 "from_prizes_jb_cents", "from_prizes_games_cents", "key_type", "key_value", "status",
                                 "created_at", "updated_at")
  VALUES (v_tenant, p_user, p_idempotency, p_amount, v_fee, p_amount - v_fee, v_from_jb, v_from_games, p_key_type,
          p_key_value, CASE WHEN p_amount <= v_auto THEN 'QUEUED' ELSE 'REVIEW' END, now(), now())
  RETURNING "pix_withdrawals"."id" INTO v_id;

  UPDATE "wallets"
     SET "prizes_jb" = "prizes_jb" - v_from_jb, "prizes_games" = "prizes_games" - v_from_games, "updated_at" = now()
   WHERE "id" = v_wallet."id";
  INSERT INTO "wallet_entries" ("tenant_id", "user_id", "kind", "balance_jb_delta", "prizes_jb_delta",
                                "prizes_games_delta", "pix_withdrawal_id")
  VALUES (v_tenant, p_user, 'WITHDRAWAL', 0, -v_from_jb, -v_from_games, v_id);

  RETURN QUERY SELECT v_id, true;
END;
$$;

-- ---------------------------------------------------------------------------
-- Limites e taxa de saque da banca (Gerente). Os CHECKs de tenant_settings conferem os valores.
-- ---------------------------------------------------------------------------
DROP FUNCTION "withdrawal_settings_save"(uuid, boolean, integer, integer, integer, integer);

CREATE FUNCTION "withdrawal_settings_save"(
  p_actor uuid, p_enabled boolean, p_min integer, p_max integer, p_daily integer, p_auto integer,
  p_fee_fixed integer, p_fee_bps integer
) RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
BEGIN
  PERFORM "operator_assert_manager"(p_actor);
  INSERT INTO "tenant_settings" ("tenant_id", "withdrawals_enabled", "withdrawal_min_cents", "withdrawal_max_cents",
                                 "withdrawal_daily_count", "withdrawal_auto_limit_cents", "withdrawal_fee_fixed_cents",
                                 "withdrawal_fee_percent_bps", "updated_at")
  VALUES ("app_current_tenant_id"(), p_enabled, p_min, p_max, p_daily, p_auto, p_fee_fixed, p_fee_bps, now())
  ON CONFLICT ("tenant_id") DO UPDATE
    SET "withdrawals_enabled" = EXCLUDED."withdrawals_enabled",
        "withdrawal_min_cents" = EXCLUDED."withdrawal_min_cents",
        "withdrawal_max_cents" = EXCLUDED."withdrawal_max_cents",
        "withdrawal_daily_count" = EXCLUDED."withdrawal_daily_count",
        "withdrawal_auto_limit_cents" = EXCLUDED."withdrawal_auto_limit_cents",
        "withdrawal_fee_fixed_cents" = EXCLUDED."withdrawal_fee_fixed_cents",
        "withdrawal_fee_percent_bps" = EXCLUDED."withdrawal_fee_percent_bps",
        "updated_at" = now();
END;
$$;

REVOKE ALL ON FUNCTION "withdrawal_settings_save"(uuid, boolean, integer, integer, integer, integer, integer, integer)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "withdrawal_settings_save"(uuid, boolean, integer, integer, integer, integer, integer, integer)
  TO "sysjb_app";
