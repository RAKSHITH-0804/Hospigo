-- IPD Phase 4f: what each doctor charges for one consultant visit of an inpatient, in paise, dated like the
-- room rates (a new fee applies from its date; the first one also covers earlier days not yet signed).
-- Separate from the OPD consultation fee. Append-only, forced RLS, SELECT and INSERT only, nothing for HQ.

CREATE TABLE "ipd_doctor_visit_fees" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "doctor_profile_id" TEXT NOT NULL,
    "fee_paise" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ipd_doctor_visit_fees_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_doctor_visit_fees_fee_chk" CHECK ("fee_paise" BETWEEN 0 AND 1000000000)
);
CREATE UNIQUE INDEX "ipd_doctor_visit_fees_tenant_id_id_key" ON "ipd_doctor_visit_fees"("tenant_id", "id");
CREATE INDEX "ipd_doctor_visit_fees_doctor_idx"
  ON "ipd_doctor_visit_fees"("tenant_id", "branch_id", "doctor_profile_id", "effective_from");

ALTER TABLE "ipd_doctor_visit_fees"
  ADD CONSTRAINT "ipd_doctor_visit_fees_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_doctor_visit_fees_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id")
    REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_doctor_visit_fees_doctor_fkey" FOREIGN KEY ("tenant_id", "doctor_profile_id")
    REFERENCES "doctor_profiles"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_doctor_visit_fees_created_by_fkey" FOREIGN KEY ("tenant_id", "created_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ipd_doctor_visit_fees" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_doctor_visit_fees" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_doctor_visit_fees_app_all ON ipd_doctor_visit_fees
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE ipd_doctor_visit_fees TO hospigo_app;
GRANT ALL ON TABLE ipd_doctor_visit_fees TO hospigo_owner;

CREATE TRIGGER ipd_doctor_visit_fees_refuse_update BEFORE UPDATE ON ipd_doctor_visit_fees
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_doctor_visit_fees_refuse_delete BEFORE DELETE ON ipd_doctor_visit_fees
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_doctor_visit_fees_refuse_truncate BEFORE TRUNCATE ON ipd_doctor_visit_fees
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();
