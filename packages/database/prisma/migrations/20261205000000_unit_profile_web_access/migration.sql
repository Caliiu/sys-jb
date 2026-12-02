ALTER TABLE "users"
  ADD COLUMN "unit_notes" TEXT,
  ADD COLUMN "web_access_enabled" BOOLEAN NOT NULL DEFAULT true,
  ADD CONSTRAINT "users_unit_notes_length" CHECK (char_length("unit_notes") <= 1000);

GRANT UPDATE ("unit_notes", "web_access_enabled") ON "users" TO "sysjb_app";
