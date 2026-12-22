-- IPD Phase 3: admissions, bed assignments (history) and "being cleaned" on a bed.
-- Hospital isolation by forced row level security, the branch by composite foreign keys and the service.
-- No DELETE grant, and no grant for hospigo_hq or hospigo_patient.

CREATE TYPE "ipd_admission_source" AS ENUM
  ('OPD', 'EMERGENCY', 'ROUTINE', 'REFERRAL_HOSPITAL', 'OUTSIDE_DOCTOR');
CREATE TYPE "ipd_admission_status" AS ENUM ('ADMITTED', 'DISCHARGE_REQUESTED', 'DISCHARGED');

ALTER TABLE "ipd_beds" ADD COLUMN "cleaning_since" TIMESTAMPTZ(3);

CREATE TABLE "ipd_admissions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "patient_id" TEXT NOT NULL,
    "ip_number" TEXT NOT NULL,
    "source" "ipd_admission_source" NOT NULL,
    "consultant_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "referred_by" TEXT,
    "is_mlc" BOOLEAN NOT NULL DEFAULT false,
    "is_insured" BOOLEAN NOT NULL DEFAULT false,
    "insurer_name" TEXT,
    "policy_number" TEXT,
    "attender_name" TEXT,
    "attender_relation" TEXT,
    "attender_phone" TEXT,
    "attender_address" TEXT,
    "admitted_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "ipd_admission_status" NOT NULL DEFAULT 'ADMITTED',
    "idempotency_key" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ipd_admissions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ipd_bed_assignments" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "admission_id" TEXT NOT NULL,
    "bed_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "from_at" TIMESTAMPTZ(3) NOT NULL,
    "to_at" TIMESTAMPTZ(3),
    "reason" TEXT,
    "created_by" TEXT NOT NULL,
    "ended_by" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ipd_bed_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_bed_assignments_period_chk" CHECK ("to_at" IS NULL OR "to_at" >= "from_at"),
    CONSTRAINT "ipd_bed_assignments_ended_chk" CHECK (("to_at" IS NULL) = ("ended_by" IS NULL))
);

CREATE UNIQUE INDEX "ipd_admissions_tenant_id_id_key" ON "ipd_admissions"("tenant_id", "id");
CREATE UNIQUE INDEX "ipd_admissions_tenant_id_id_branch_id_key" ON "ipd_admissions"("tenant_id", "id", "branch_id");
-- an IP number is given once in a hospital
CREATE UNIQUE INDEX "ipd_admissions_ip_number_key" ON "ipd_admissions"("tenant_id", "ip_number");
CREATE UNIQUE INDEX "ipd_admissions_idempotency_key" ON "ipd_admissions"("tenant_id", "idempotency_key");
-- a patient has at most one admission that has not ended, in the whole hospital
CREATE UNIQUE INDEX "ipd_admissions_one_active_key"
  ON "ipd_admissions"("tenant_id", "patient_id") WHERE "status" <> 'DISCHARGED';
CREATE INDEX "ipd_admissions_branch_idx" ON "ipd_admissions"("tenant_id", "branch_id", "status", "admitted_at");

CREATE UNIQUE INDEX "ipd_bed_assignments_tenant_id_id_key" ON "ipd_bed_assignments"("tenant_id", "id");
-- one open assignment per bed and one per admission: two people can never take the same bed
CREATE UNIQUE INDEX "ipd_bed_assignments_open_bed_key"
  ON "ipd_bed_assignments"("tenant_id", "bed_id") WHERE "to_at" IS NULL;
CREATE UNIQUE INDEX "ipd_bed_assignments_open_admission_key"
  ON "ipd_bed_assignments"("tenant_id", "admission_id") WHERE "to_at" IS NULL;
CREATE INDEX "ipd_bed_assignments_bed_idx" ON "ipd_bed_assignments"("tenant_id", "bed_id", "to_at");
CREATE INDEX "ipd_bed_assignments_admission_idx" ON "ipd_bed_assignments"("tenant_id", "admission_id", "from_at");

ALTER TABLE "ipd_admissions" ADD CONSTRAINT "ipd_admissions_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_admissions" ADD CONSTRAINT "ipd_admissions_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_admissions" ADD CONSTRAINT "ipd_admissions_patient_fkey"
  FOREIGN KEY ("tenant_id", "patient_id") REFERENCES "patients"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_admissions" ADD CONSTRAINT "ipd_admissions_consultant_fkey"
  FOREIGN KEY ("tenant_id", "consultant_id") REFERENCES "doctor_profiles"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_admissions" ADD CONSTRAINT "ipd_admissions_created_by_fkey"
  FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ipd_bed_assignments" ADD CONSTRAINT "ipd_bed_assignments_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_bed_assignments" ADD CONSTRAINT "ipd_bed_assignments_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_bed_assignments" ADD CONSTRAINT "ipd_bed_assignments_admission_fkey"
  FOREIGN KEY ("tenant_id", "admission_id", "branch_id") REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_bed_assignments" ADD CONSTRAINT "ipd_bed_assignments_bed_fkey"
  FOREIGN KEY ("tenant_id", "bed_id", "branch_id") REFERENCES "ipd_beds"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_bed_assignments" ADD CONSTRAINT "ipd_bed_assignments_category_fkey"
  FOREIGN KEY ("tenant_id", "category_id", "branch_id") REFERENCES "ipd_room_categories"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_bed_assignments" ADD CONSTRAINT "ipd_bed_assignments_created_by_fkey"
  FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_bed_assignments" ADD CONSTRAINT "ipd_bed_assignments_ended_by_fkey"
  FOREIGN KEY ("tenant_id", "ended_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ipd_admissions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_admissions" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_admissions_app_all ON ipd_admissions
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
ALTER TABLE "ipd_bed_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_bed_assignments" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_bed_assignments_app_all ON ipd_bed_assignments
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE ON TABLE ipd_admissions, ipd_bed_assignments TO hospigo_app;
GRANT ALL ON TABLE ipd_admissions, ipd_bed_assignments TO hospigo_owner;

-- What an admission is never changes: whose it is, where, and its IP number.
CREATE FUNCTION ipd_admissions_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (NEW.tenant_id, NEW.branch_id, NEW.patient_id, NEW.ip_number, NEW.idempotency_key)
     IS DISTINCT FROM
     (OLD.tenant_id, OLD.branch_id, OLD.patient_id, OLD.ip_number, OLD.idempotency_key) THEN
    RAISE EXCEPTION 'an admission keeps its hospital, branch, patient and IP number'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ipd_admissions_guard_update
  BEFORE UPDATE ON ipd_admissions
  FOR EACH ROW EXECUTE FUNCTION ipd_admissions_guard();

-- Bed history: an open row can only be ended; a closed row never changes.
CREATE FUNCTION ipd_bed_assignments_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.to_at IS NOT NULL THEN
    RAISE EXCEPTION 'a closed bed assignment is never changed' USING ERRCODE = '23514';
  END IF;
  IF (NEW.tenant_id, NEW.branch_id, NEW.admission_id, NEW.bed_id, NEW.category_id, NEW.from_at,
      NEW.reason, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM
     (OLD.tenant_id, OLD.branch_id, OLD.admission_id, OLD.bed_id, OLD.category_id, OLD.from_at,
      OLD.reason, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'a bed assignment can only be ended' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ipd_bed_assignments_guard_update
  BEFORE UPDATE ON ipd_bed_assignments
  FOR EACH ROW EXECUTE FUNCTION ipd_bed_assignments_guard();
