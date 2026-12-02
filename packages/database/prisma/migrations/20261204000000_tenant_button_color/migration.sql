ALTER TABLE "tenants"
  ADD COLUMN "button_color" TEXT,
  ADD CONSTRAINT "tenants_button_color_format" CHECK ("button_color" ~ '^#[0-9a-fA-F]{6}$');

GRANT UPDATE ("button_color") ON "tenants" TO "sysjb_app";
