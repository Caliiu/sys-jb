ALTER TABLE "users" DROP CONSTRAINT "users_region_uf";

ALTER TABLE "users" ADD CONSTRAINT "users_region_name" CHECK (
  "region" IS NULL OR (
    char_length("region") BETWEEN 1 AND 80
    AND "region" !~ '(^[[:space:]]|[[:space:]]$|[[:cntrl:]])'
    AND lower("region") NOT IN ('none', 'sem')
  )
);
