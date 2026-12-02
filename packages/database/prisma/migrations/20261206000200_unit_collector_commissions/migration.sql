CREATE FUNCTION "unit_modality_commission_rates_valid"(p_rates jsonb) RETURNS boolean
  LANGUAGE sql
  IMMUTABLE
  SET search_path = pg_catalog
  AS $$
    SELECT CASE
      WHEN jsonb_typeof(p_rates) = 'object' THEN NOT EXISTS (
        SELECT 1 FROM jsonb_each(p_rates) r
         WHERE r.key !~ '^[a-z][a-z0-9_]{0,79}$'
            OR jsonb_typeof(r.value) <> 'number'
            OR r.value::text !~ '^(0|[1-9][0-9]{0,3}|10000)$'
      )
      ELSE false
    END
$$;

ALTER TABLE "users"
  ADD COLUMN "collector_id" uuid,
  ADD COLUMN "collector_commission_bps" integer,
  ADD COLUMN "collector_commission_base" text NOT NULL DEFAULT 'gross',
  ADD COLUMN "fazendinha_collector_commission_bps" integer,
  ADD COLUMN "unit_modality_commission_bps" jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD CONSTRAINT "users_unit_modality_commission_rates"
    CHECK ("unit_modality_commission_rates_valid"("unit_modality_commission_bps")),
  ADD CONSTRAINT "users_tenant_id_collector_id_fkey"
    FOREIGN KEY ("tenant_id", "collector_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "users_collector_settings" CHECK (
    ("collector_id" IS NULL OR "collector_id" <> "id")
    AND ("collector_commission_bps" IS NULL OR "collector_commission_bps" BETWEEN 0 AND 10000)
    AND ("fazendinha_collector_commission_bps" IS NULL OR "fazendinha_collector_commission_bps" BETWEEN 0 AND 10000)
    AND "collector_commission_base" IN ('gross', 'net')
  );

CREATE INDEX "users_tenant_id_collector_id_idx" ON "users" ("tenant_id", "collector_id");
GRANT UPDATE ("collector_id", "collector_commission_bps", "collector_commission_base",
              "fazendinha_collector_commission_bps", "unit_modality_commission_bps") ON "users" TO "sysjb_app";

ALTER TABLE "bet_commissions"
  ADD COLUMN "collector_net" boolean NOT NULL DEFAULT false,
  DROP CONSTRAINT "bet_commissions_beneficiary",
  ADD CONSTRAINT "bet_commissions_beneficiary" CHECK (
       ("beneficiary" = 'REFERRER' AND "user_id" <> "bettor_id"
        AND "unit_rate_bps" = 0 AND "unit_cents" = 0 AND NOT "collector_net")
    OR ("beneficiary" = 'UNIT' AND "user_id" = "bettor_id"
        AND "referral_rate_bps" = 0 AND "promoter_rate_bps" = 0
        AND "referral_cents" = 0 AND "promoter_cents" = 0 AND NOT "collector_net")
    OR ("beneficiary" = 'COLLECTOR' AND "user_id" <> "bettor_id"
        AND "referral_rate_bps" = 0 AND "referral_cents" = 0 AND "unit_rate_bps" = 0 AND "unit_cents" = 0)
  );

-- O vínculo, a taxa e a base de cálculo são fixados na venda. Bônus da aposta
-- continua fora da base, como nas demais comissões por pule.
CREATE OR REPLACE FUNCTION "bet_commission_credit"(
  p_tenant uuid, p_bettor uuid, p_wagered bigint, p_lottery_ticket uuid, p_fazendinha_bet uuid
) RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_bettor "users"%ROWTYPE;
  v_referrer "users"%ROWTYPE;
  v_collector "users"%ROWTYPE;
  v_legacy boolean;
  v_referral_rate integer;
  v_promoter_rate integer;
  v_collector_rate integer;
  v_referral bigint;
  v_promoter bigint;
  v_collector_cents bigint;
  v_unit bigint;
  v_unit_rate integer;
  v_unit_weight numeric;
  v_items_total numeric;
BEGIN
  IF p_wagered <= 0 THEN
    RETURN;
  END IF;
  SELECT * INTO v_bettor FROM "users" WHERE "tenant_id" = p_tenant AND "id" = p_bettor;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  v_legacy := v_bettor."collector_id" IS NULL AND v_bettor."collector_commission_bps" IS NULL;

  v_unit_rate := v_bettor."unit_commission_bps";
  v_unit := div(p_wagered::numeric * v_unit_rate, 10000)::bigint;
  IF p_lottery_ticket IS NOT NULL AND v_bettor."unit_modality_commission_bps" <> '{}'::jsonb THEN
    -- Os centavos elegíveis são distribuídos na proporção do total pago de
    -- cada item. Arredonda só depois de somar a comissão de todos os itens.
    SELECT sum(i."total_cents"::numeric * COALESCE(
             (v_bettor."unit_modality_commission_bps" ->> i."modality")::integer,
             v_bettor."unit_commission_bps"
           )), sum(i."total_cents")
      INTO v_unit_weight, v_items_total
    FROM "lottery_ticket_items" i
    WHERE i."tenant_id" = p_tenant AND i."ticket_id" = p_lottery_ticket AND i."total_cents" > 0;
    IF v_items_total > 0 THEN
      v_unit_rate := div(v_unit_weight, v_items_total)::integer;
      v_unit := div(p_wagered::numeric * v_unit_weight, v_items_total * 10000)::bigint;
    END IF;
  END IF;
  IF v_unit > 0 THEN
    INSERT INTO "bet_commissions" ("tenant_id", "user_id", "bettor_id", "lottery_ticket_id", "fazendinha_bet_id",
                                   "beneficiary", "wagered_cents", "referral_rate_bps", "promoter_rate_bps",
                                   "referral_cents", "promoter_cents", "unit_rate_bps", "unit_cents")
    VALUES (p_tenant, p_bettor, p_bettor, p_lottery_ticket, p_fazendinha_bet, 'UNIT', p_wagered, 0, 0, 0, 0,
            v_unit_rate, v_unit);
  END IF;

  SELECT * INTO v_referrer FROM "users"
   WHERE "tenant_id" = p_tenant AND "id" = v_bettor."referred_by_user_id" AND "status" = 'ACTIVE';
  IF FOUND THEN
    SELECT COALESCE((SELECT s."referral_commission_bps" FROM "tenant_settings" s WHERE s."tenant_id" = p_tenant), 0)
      INTO v_referral_rate;
    v_promoter_rate := CASE WHEN v_legacy THEN COALESCE(v_referrer."promoter_commission_bps", 0) ELSE 0 END;
    v_referral := floor(p_wagered::numeric * v_referral_rate / 10000)::bigint;
    v_promoter := floor(p_wagered::numeric * v_promoter_rate / 10000)::bigint;
    IF v_referral + v_promoter > 0 THEN
      INSERT INTO "bet_commissions" ("tenant_id", "user_id", "bettor_id", "lottery_ticket_id", "fazendinha_bet_id",
                                     "beneficiary", "wagered_cents", "referral_rate_bps", "promoter_rate_bps",
                                     "referral_cents", "promoter_cents")
      VALUES (p_tenant, v_referrer."id", p_bettor, p_lottery_ticket, p_fazendinha_bet, 'REFERRER', p_wagered,
              v_referral_rate, v_promoter_rate, v_referral, v_promoter);
    END IF;
  END IF;

  SELECT * INTO v_collector FROM "users"
   WHERE "tenant_id" = p_tenant AND "id" = v_bettor."collector_id"
     AND "status" = 'ACTIVE' AND "promoter_commission_bps" IS NOT NULL;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  v_collector_rate := COALESCE(
    CASE WHEN p_fazendinha_bet IS NOT NULL THEN v_bettor."fazendinha_collector_commission_bps" END,
    v_bettor."collector_commission_bps",
    v_collector."promoter_commission_bps"
  );
  v_collector_cents := floor(p_wagered::numeric * v_collector_rate / 10000)::bigint;
  IF v_collector_cents > 0 THEN
    INSERT INTO "bet_commissions" ("tenant_id", "user_id", "bettor_id", "lottery_ticket_id", "fazendinha_bet_id",
                                   "beneficiary", "wagered_cents", "referral_rate_bps", "promoter_rate_bps",
                                   "referral_cents", "promoter_cents", "collector_net")
    VALUES (p_tenant, v_collector."id", p_bettor, p_lottery_ticket, p_fazendinha_bet, 'COLLECTOR', p_wagered,
            0, v_collector_rate, 0, v_collector_cents, v_bettor."collector_commission_base" = 'net');
  END IF;
END;
$$;

-- Cobradores podem ser escolhidos independentemente da cadeia de indicações.
-- A apuração trava todas as carteiras em ordem estável antes de qualquer crédito.
CREATE FUNCTION "pule_settlement_lock_wallets"() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
BEGIN
  PERFORM 1 FROM "wallets" w
   WHERE w."tenant_id" = NEW."tenant_id"
     AND (w."user_id" = NEW."user_id" OR w."user_id" IN (
       SELECT c."user_id" FROM "bet_commissions" c
        WHERE c."tenant_id" = NEW."tenant_id"
          AND (c."lottery_ticket_id" = NEW."lottery_ticket_id" OR c."fazendinha_bet_id" = NEW."fazendinha_bet_id")
          AND c."credited_at" IS NULL AND c."forfeited_at" IS NULL AND c."reversed_at" IS NULL
     ))
   ORDER BY w."user_id" FOR UPDATE OF w;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION "pule_settlement_lock_wallets"() FROM PUBLIC;
CREATE TRIGGER "pule_settlements_lock_wallets"
  BEFORE INSERT ON "pule_settlements"
  FOR EACH ROW EXECUTE FUNCTION "pule_settlement_lock_wallets"();

CREATE OR REPLACE FUNCTION "bet_commission_pay"(p_tenant uuid, p_lottery_ticket uuid, p_fazendinha_bet uuid)
RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_commission "bet_commissions"%ROWTYPE;
  v_amount bigint;
  v_prize bigint;
  v_unit_paid bigint := 0;
BEGIN
  FOR v_commission IN
    SELECT * FROM "bet_commissions"
     WHERE "tenant_id" = p_tenant
       AND ("lottery_ticket_id" = p_lottery_ticket OR "fazendinha_bet_id" = p_fazendinha_bet)
     ORDER BY ("beneficiary" = 'UNIT') DESC, "id"
       FOR UPDATE
  LOOP
    IF v_commission."beneficiary" = 'UNIT' AND v_commission."credited_at" IS NOT NULL THEN
      v_unit_paid := v_commission."unit_cents";
    END IF;
    CONTINUE WHEN v_commission."credited_at" IS NOT NULL OR v_commission."forfeited_at" IS NOT NULL
               OR v_commission."reversed_at" IS NOT NULL;

    IF NOT EXISTS (
      SELECT 1 FROM "users"
       WHERE "tenant_id" = p_tenant AND "id" = v_commission."user_id" AND "status" = 'ACTIVE'
    ) THEN
      UPDATE "bet_commissions" SET "forfeited_at" = now() WHERE "id" = v_commission."id";
      CONTINUE;
    END IF;

    v_amount := v_commission."referral_cents" + v_commission."promoter_cents" + v_commission."unit_cents";
    IF v_commission."collector_net" THEN
      SELECT "prize_cents" INTO STRICT v_prize FROM "pule_settlements"
       WHERE "tenant_id" = p_tenant
         AND ("lottery_ticket_id" = p_lottery_ticket OR "fazendinha_bet_id" = p_fazendinha_bet);
      v_amount := floor(greatest(0, v_commission."wagered_cents" - v_prize - v_unit_paid)::numeric
                        * v_commission."promoter_rate_bps" / 10000)::bigint;
      IF v_amount = 0 THEN
        UPDATE "bet_commissions" SET "forfeited_at" = now() WHERE "id" = v_commission."id";
        CONTINUE;
      END IF;
      UPDATE "bet_commissions" SET "promoter_cents" = v_amount WHERE "id" = v_commission."id";
    END IF;

    UPDATE "wallets" SET "balance_jb" = "balance_jb" + v_amount, "updated_at" = now()
     WHERE "tenant_id" = p_tenant AND "user_id" = v_commission."user_id";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'wallet not found' USING ERRCODE = 'no_data_found';
    END IF;
    INSERT INTO "wallet_entries" ("tenant_id", "user_id", "kind", "balance_jb_delta", "prizes_jb_delta",
                                  "bet_commission_id", "note")
    VALUES (p_tenant, v_commission."user_id", 'COMMISSION', v_amount, 0, v_commission."id",
            CASE v_commission."beneficiary"
              WHEN 'UNIT' THEN 'Comissão da unidade'
              WHEN 'COLLECTOR' THEN 'Comissão do cobrador'
              ELSE 'Comissão de aposta'
            END);
    UPDATE "bet_commissions" SET "credited_at" = now() WHERE "id" = v_commission."id";
    IF v_commission."beneficiary" = 'UNIT' THEN
      v_unit_paid := v_commission."unit_cents";
    END IF;
  END LOOP;
END;
$$;
