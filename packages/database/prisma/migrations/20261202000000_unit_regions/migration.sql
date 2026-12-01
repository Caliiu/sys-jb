CREATE TABLE "unit_regions" (
  "tenant_id" uuid NOT NULL,
  "name" text NOT NULL,
  CONSTRAINT "unit_regions_pkey" PRIMARY KEY ("tenant_id", "name"),
  CONSTRAINT "unit_regions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "unit_regions_valid_name" CHECK (
    char_length("name") BETWEEN 1 AND 80
    AND "name" !~ '(^[[:space:]]|[[:space:]]$|[[:cntrl:]])'
    AND lower("name") NOT IN ('none', 'sem')
  )
);

CREATE UNIQUE INDEX "unit_regions_name_ci_key" ON "unit_regions" ("tenant_id", lower("name"));

ALTER TABLE "unit_regions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "unit_regions" FORCE ROW LEVEL SECURITY;
CREATE POLICY "unit_regions_tenant_isolation" ON "unit_regions"
  USING ("tenant_id" = "app_current_tenant_id"())
  WITH CHECK ("tenant_id" = "app_current_tenant_id"());

REVOKE ALL ON "unit_regions" FROM PUBLIC;
GRANT SELECT, INSERT ON "unit_regions" TO "sysjb_app";
