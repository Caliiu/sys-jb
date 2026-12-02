ALTER TABLE "users"
  ADD COLUMN "unit_type" text,
  ADD CONSTRAINT "users_unit_type_valid" CHECK ("unit_type" IN ('UNIT', 'PROMOTER', 'REGION_MANAGER'));

GRANT UPDATE ("unit_type") ON "users" TO "sysjb_app";
