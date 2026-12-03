ALTER TABLE "tenant_logos"
  DROP CONSTRAINT "tenant_logos_image_size",
  ADD CONSTRAINT "tenant_logos_image_size" CHECK (octet_length("image") BETWEEN 1 AND 3145728);
