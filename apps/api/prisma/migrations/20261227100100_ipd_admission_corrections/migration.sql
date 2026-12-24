-- IPD Phase 3B: cancel "admitted in error", corrected admission time, and the history of every edit.

ALTER TABLE "ipd_admissions"
  ADD COLUMN "corrected_admitted_at" TIMESTAMPTZ(3),
  ADD COLUMN "details_version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "cancelled_at" TIMESTAMPTZ(3),
  ADD COLUMN "cancelled_by" TEXT,
  ADD COLUMN "cancel_reason" TEXT,
  -- what lists sort and count by: the correction, else what was recorded
  ADD COLUMN "effective_admitted_at" TIMESTAMPTZ(3)
    GENERATED ALWAYS AS (COALESCE("corrected_admitted_at", "admitted_at")) STORED;
CREATE INDEX "ipd_admissions_effective_idx"
  ON "ipd_admissions"("tenant_id", "branch_id", "effective_admitted_at");

ALTER TABLE "ipd_admissions" ADD CONSTRAINT "ipd_admissions_cancelled_chk" CHECK (
  ("status" = 'CANCELLED') = ("cancelled_at" IS NOT NULL)
  AND ("cancelled_at" IS NULL) = ("cancelled_by" IS NULL)
  AND ("cancelled_at" IS NULL) = ("cancel_reason" IS NULL)
);
ALTER TABLE "ipd_admissions" ADD CONSTRAINT "ipd_admissions_cancelled_by_fkey"
  FOREIGN KEY ("tenant_id", "cancelled_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- a cancelled admission no longer stops the patient being admitted
DROP INDEX "ipd_admissions_one_active_key";
CREATE UNIQUE INDEX "ipd_admissions_one_active_key"
  ON "ipd_admissions"("tenant_id", "patient_id") WHERE "status" NOT IN ('DISCHARGED', 'CANCELLED');

-- The recorded admission time never changes (a correction is its own column), and a cancelled
-- admission never changes at all.
CREATE OR REPLACE FUNCTION ipd_admissions_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'a cancelled admission is never changed' USING ERRCODE = '23514';
  END IF;
  IF (NEW.tenant_id, NEW.branch_id, NEW.patient_id, NEW.ip_number, NEW.idempotency_key,
      NEW.admitted_at, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM
     (OLD.tenant_id, OLD.branch_id, OLD.patient_id, OLD.ip_number, OLD.idempotency_key,
      OLD.admitted_at, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'an admission keeps its hospital, branch, patient and IP number, and its recorded time'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TABLE "ipd_admission_changes" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "admission_id" TEXT NOT NULL,
    "changes" JSONB NOT NULL,
    "reason" TEXT,
    "changed_by" TEXT NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ipd_admission_changes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ipd_admission_changes_tenant_id_id_key" ON "ipd_admission_changes"("tenant_id", "id");
CREATE INDEX "ipd_admission_changes_admission_idx"
  ON "ipd_admission_changes"("tenant_id", "admission_id", "changed_at");

ALTER TABLE "ipd_admission_changes" ADD CONSTRAINT "ipd_admission_changes_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_admission_changes" ADD CONSTRAINT "ipd_admission_changes_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_admission_changes" ADD CONSTRAINT "ipd_admission_changes_admission_fkey"
  FOREIGN KEY ("tenant_id", "admission_id", "branch_id") REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_admission_changes" ADD CONSTRAINT "ipd_admission_changes_changed_by_fkey"
  FOREIGN KEY ("tenant_id", "changed_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ipd_admission_changes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_admission_changes" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_admission_changes_app_all ON ipd_admission_changes
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE ipd_admission_changes TO hospigo_app;
GRANT ALL ON TABLE ipd_admission_changes TO hospigo_owner;

-- append-only, for the owner login as well
CREATE TRIGGER ipd_admission_changes_refuse_update
  BEFORE UPDATE ON ipd_admission_changes
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_admission_changes_refuse_delete
  BEFORE DELETE ON ipd_admission_changes
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_admission_changes_refuse_truncate
  BEFORE TRUNCATE ON ipd_admission_changes
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();
