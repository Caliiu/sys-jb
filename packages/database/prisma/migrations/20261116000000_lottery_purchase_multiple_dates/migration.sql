BEGIN;

DROP INDEX "lottery_tickets_tenant_id_user_id_purchase_key_lottery_draw_key";
CREATE UNIQUE INDEX "lottery_tickets_tenant_id_user_id_purchase_key_lottery_draw_key"
    ON "lottery_tickets" ("tenant_id", "user_id", "purchase_key", "draw_date", "lottery", "draw_hour");

COMMIT;
