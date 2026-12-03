-- MFA is mandatory: existing sessions never satisfy mfa_verified_at and must authenticate again.
ALTER TABLE "operators"
  ADD COLUMN "mfa_secret_ciphertext" text,
  ADD COLUMN "mfa_enrolled_at" timestamptz(3),
  ADD COLUMN "mfa_last_step" bigint,
  ADD CONSTRAINT "operators_mfa_consistent" CHECK (
    ("mfa_secret_ciphertext" IS NULL AND "mfa_enrolled_at" IS NULL AND "mfa_last_step" IS NULL)
    OR ("mfa_secret_ciphertext" IS NOT NULL AND "mfa_enrolled_at" IS NOT NULL
        AND ("mfa_last_step" IS NULL OR "mfa_last_step" >= 0))
  );
ALTER TABLE "operator_sessions" ADD COLUMN "mfa_verified_at" timestamptz(3);
GRANT INSERT ("mfa_verified_at") ON "operator_sessions" TO "sysjb_app";

-- Enrollment uses the offline migrator CLI. Runtime cannot change the secret or enrollment.
-- UPDATE takes a row lock, so concurrent use of the same step succeeds at most once.
CREATE FUNCTION "operator_mfa_consume"(p_operator uuid, p_ciphertext text, p_step bigint) RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  v_step bigint := floor(extract(epoch FROM clock_timestamp()) / 30)::bigint;
BEGIN
  IF "app_current_tenant_id"() IS NULL OR p_step IS NULL OR p_step NOT BETWEEN v_step - 1 AND v_step + 1 THEN
    RETURN false;
  END IF;
  UPDATE "operators" SET "mfa_last_step" = p_step
   WHERE "tenant_id" = "app_current_tenant_id"() AND "id" = p_operator AND "active"
     AND "mfa_secret_ciphertext" = p_ciphertext AND "mfa_enrolled_at" IS NOT NULL
     AND ("mfa_last_step" IS NULL OR "mfa_last_step" < p_step);
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION "operator_mfa_consume"(uuid, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "operator_mfa_consume"(uuid, text, bigint) TO "sysjb_app";
