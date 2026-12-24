-- Radiology R4: the technician's work on a scan.
--
--   * radiology_contrast_consents: the patient's consent to contrast, recorded BEFORE the scan. One row per scan,
--     append only. The database refuses a scan that uses contrast (contrast_used = true) while it is IN_PROGRESS or
--     DONE without such a row, and refuses contrast on a scan whose catalogue profile says contrast is not possible.
--   * radiology_study_usage: the contrast and film used on a scan, one line per item, append only. Each line points at the
--     stock move (USAGE) that reduced the count, so the count and the usage can never disagree.
--
-- Grants: SELECT and INSERT to hospigo_app (never UPDATE or DELETE), ALL to hospigo_owner. Forced RLS on tenant_id.

ALTER TABLE "radiology_studies" ADD CONSTRAINT "radiology_studies_contrast_possible_chk"
  CHECK ("contrast_used" IS NOT TRUE OR "contrast_possible");

CREATE TABLE "radiology_contrast_consents" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "study_id" TEXT NOT NULL,
    "screening_note" TEXT,
    "recorded_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "radiology_contrast_consents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "radiology_contrast_consents_note_chk" CHECK ("screening_note" IS NULL OR char_length("screening_note") <= 300)
);
CREATE UNIQUE INDEX "radiology_contrast_consents_tenant_id_id_key" ON "radiology_contrast_consents"("tenant_id", "id");
CREATE UNIQUE INDEX "radiology_contrast_consents_study_key" ON "radiology_contrast_consents"("tenant_id", "study_id");
ALTER TABLE "radiology_contrast_consents" ADD CONSTRAINT "radiology_contrast_consents_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "radiology_contrast_consents" ADD CONSTRAINT "radiology_contrast_consents_study_fkey"
  FOREIGN KEY ("tenant_id", "study_id", "branch_id") REFERENCES "radiology_studies"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_contrast_consents" ADD CONSTRAINT "radiology_contrast_consents_recorder_fkey"
  FOREIGN KEY ("tenant_id", "recorded_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "radiology_study_usage" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "study_id" TEXT NOT NULL,
    "consumable_id" TEXT NOT NULL,
    "move_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "recorded_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "radiology_study_usage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "radiology_study_usage_quantity_chk" CHECK ("quantity" > 0)
);
CREATE UNIQUE INDEX "radiology_study_usage_tenant_id_id_key" ON "radiology_study_usage"("tenant_id", "id");
CREATE UNIQUE INDEX "radiology_study_usage_item_key" ON "radiology_study_usage"("tenant_id", "study_id", "consumable_id");
CREATE UNIQUE INDEX "radiology_study_usage_move_key" ON "radiology_study_usage"("tenant_id", "move_id");
CREATE INDEX "radiology_study_usage_consumable_idx" ON "radiology_study_usage"("tenant_id", "consumable_id");
ALTER TABLE "radiology_study_usage" ADD CONSTRAINT "radiology_study_usage_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "radiology_study_usage" ADD CONSTRAINT "radiology_study_usage_study_fkey"
  FOREIGN KEY ("tenant_id", "study_id", "branch_id") REFERENCES "radiology_studies"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_study_usage" ADD CONSTRAINT "radiology_study_usage_consumable_fkey"
  FOREIGN KEY ("tenant_id", "consumable_id", "branch_id") REFERENCES "radiology_consumables"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_study_usage" ADD CONSTRAINT "radiology_study_usage_move_fkey"
  FOREIGN KEY ("tenant_id", "move_id") REFERENCES "radiology_consumable_moves"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_study_usage" ADD CONSTRAINT "radiology_study_usage_recorder_fkey"
  FOREIGN KEY ("tenant_id", "recorded_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER radiology_contrast_consents_refuse_update BEFORE UPDATE ON radiology_contrast_consents FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER radiology_contrast_consents_refuse_delete BEFORE DELETE ON radiology_contrast_consents FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER radiology_contrast_consents_refuse_truncate BEFORE TRUNCATE ON radiology_contrast_consents FOR EACH STATEMENT EXECUTE FUNCTION radiology_refuse_truncate();
CREATE TRIGGER radiology_study_usage_refuse_update BEFORE UPDATE ON radiology_study_usage FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER radiology_study_usage_refuse_delete BEFORE DELETE ON radiology_study_usage FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER radiology_study_usage_refuse_truncate BEFORE TRUNCATE ON radiology_study_usage FOR EACH STATEMENT EXECUTE FUNCTION radiology_refuse_truncate();

-- Consent before the scan: contrast on a scan needs the consent row first.
CREATE FUNCTION radiology_studies_consent_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.contrast_used IS TRUE AND NEW.status IN ('IN_PROGRESS', 'DONE', 'REPORTED') AND NOT EXISTS (
    SELECT 1 FROM radiology_contrast_consents c WHERE c.tenant_id = NEW.tenant_id AND c.study_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'radiology: contrast needs the patient''s consent recorded first' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER radiology_studies_consent_guard BEFORE INSERT OR UPDATE ON radiology_studies FOR EACH ROW EXECUTE FUNCTION radiology_studies_consent_guard();

ALTER TABLE "radiology_contrast_consents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "radiology_contrast_consents" FORCE ROW LEVEL SECURITY;
ALTER TABLE "radiology_study_usage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "radiology_study_usage" FORCE ROW LEVEL SECURITY;
CREATE POLICY radiology_contrast_consents_app_all ON radiology_contrast_consents
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY radiology_study_usage_app_all ON radiology_study_usage
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE radiology_contrast_consents TO hospigo_app;
GRANT SELECT, INSERT ON TABLE radiology_study_usage TO hospigo_app;
GRANT ALL ON TABLE radiology_contrast_consents TO hospigo_owner;
GRANT ALL ON TABLE radiology_study_usage TO hospigo_owner;
