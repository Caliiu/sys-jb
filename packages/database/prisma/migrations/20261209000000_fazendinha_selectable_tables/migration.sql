ALTER TABLE "quote_tables" ADD COLUMN "fazendinha_selectable" boolean NOT NULL DEFAULT false;
GRANT UPDATE ("fazendinha_selectable") ON "quote_tables" TO "sysjb_app";

ALTER TABLE "fazendinha_bets" ADD COLUMN "selected_quote_table_id" uuid;
GRANT INSERT ("selected_quote_table_id") ON "fazendinha_bets" TO "sysjb_app";
