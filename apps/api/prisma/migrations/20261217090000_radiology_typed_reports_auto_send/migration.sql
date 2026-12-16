-- Radiology fixes, group (b): the typed report, the "send reports automatically" setting, the doctor's "new scan report"
-- notice, and the records of an automatic send that could not go.
--
--   * radiology_reports: a version can now be TYPED (the radiologist types Findings and Impression in the website). A typed
--     version has no file and its text is kept here; a file version (DOCX / PDF) has a file and no text. The old room-for-later
--     value TEMPLATE is replaced by TYPED (no row ever used it). A version never changes after it is written (the existing
--     update guard), so the typed text of an older version is kept as it was.
--   * radiology_settings: one row per hospital at most, made the first time an admin changes it. The row only holds
--     auto_send (on when there is no row). The app role may change only auto_send, updated_by and updated_at.
--   * radiology_report_notices: one row per (report version, ordering doctor): the "New scan report" indicator. The only
--     change allowed afterwards is seen_at, once (null to a time). Never deleted.
--   * radiology_report_shares: more outcomes (NOT_SENT_NO_PHONE, NOT_SENT_NO_SENDER) and a flag for a send that the system
--     made on its own. Still no phone number and no text.
--
-- Grants: radiology_settings SELECT, INSERT and UPDATE of three columns; radiology_report_notices SELECT, INSERT and UPDATE
-- (seen_at) only; ALL to hospigo_owner. Forced RLS on tenant_id for both new tables.

-- ---------------------------------------------------------------------------------------------- typed reports
ALTER TABLE "radiology_reports" ADD COLUMN "findings" TEXT;
ALTER TABLE "radiology_reports" ADD COLUMN "impression" TEXT;

ALTER TABLE "radiology_reports" DROP CONSTRAINT "radiology_reports_format_chk";
ALTER TABLE "radiology_reports" DROP CONSTRAINT "radiology_reports_file_chk";
ALTER TABLE "radiology_reports" DROP CONSTRAINT "radiology_reports_type_chk";

ALTER TABLE "radiology_reports" ADD CONSTRAINT "radiology_reports_format_chk"
  CHECK ("format" IN ('DOCX', 'PDF', 'TYPED'));
-- a file report has its file described and no typed text; a typed report has its text and no file
ALTER TABLE "radiology_reports" ADD CONSTRAINT "radiology_reports_file_chk" CHECK (
  (
    "format" = 'TYPED'
    AND "storage_key" IS NULL AND "content_type" IS NULL AND "original_filename" IS NULL
    AND "size_bytes" IS NULL AND "sha256" IS NULL
    AND "findings" IS NOT NULL AND char_length(btrim("findings")) BETWEEN 1 AND 20000
    AND "impression" IS NOT NULL AND char_length(btrim("impression")) BETWEEN 1 AND 5000
  )
  OR (
    "format" IN ('DOCX', 'PDF')
    AND "storage_key" IS NOT NULL AND "content_type" IS NOT NULL
    AND "original_filename" IS NOT NULL AND "size_bytes" BETWEEN 1 AND 52428800
    AND "sha256" ~ '^[0-9a-f]{64}$'
    AND "findings" IS NULL AND "impression" IS NULL
  )
);
ALTER TABLE "radiology_reports" ADD CONSTRAINT "radiology_reports_type_chk" CHECK (
  "format" = 'TYPED'
  OR ("format" = 'PDF' AND "content_type" = 'application/pdf')
  OR ("format" = 'DOCX' AND "content_type" = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
);

-- ---------------------------------------------------------------------------------------------- settings
CREATE TABLE "radiology_settings" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "auto_send" BOOLEAN NOT NULL DEFAULT true,
    "updated_by" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "radiology_settings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "radiology_settings_tenant_id_id_key" ON "radiology_settings"("tenant_id", "id");
CREATE UNIQUE INDEX "radiology_settings_tenant_key" ON "radiology_settings"("tenant_id");
ALTER TABLE "radiology_settings" ADD CONSTRAINT "radiology_settings_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "radiology_settings" ADD CONSTRAINT "radiology_settings_updater_fkey"
  FOREIGN KEY ("tenant_id", "updated_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER radiology_settings_refuse_delete BEFORE DELETE ON radiology_settings FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER radiology_settings_refuse_truncate BEFORE TRUNCATE ON radiology_settings FOR EACH STATEMENT EXECUTE FUNCTION radiology_refuse_truncate();

-- ---------------------------------------------------------------------------------------------- doctor notices
CREATE TABLE "radiology_report_notices" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "report_id" TEXT NOT NULL,
    "study_id" TEXT NOT NULL,
    "doctor_profile_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seen_at" TIMESTAMPTZ(3),
    CONSTRAINT "radiology_report_notices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "radiology_report_notices_tenant_id_id_key" ON "radiology_report_notices"("tenant_id", "id");
CREATE UNIQUE INDEX "radiology_report_notices_report_doctor_key" ON "radiology_report_notices"("tenant_id", "report_id", "doctor_profile_id");
CREATE INDEX "radiology_report_notices_unseen_idx" ON "radiology_report_notices"("tenant_id", "doctor_profile_id", "branch_id") WHERE "seen_at" IS NULL;
CREATE INDEX "radiology_report_notices_study_idx" ON "radiology_report_notices"("tenant_id", "study_id");
ALTER TABLE "radiology_report_notices" ADD CONSTRAINT "radiology_report_notices_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "radiology_report_notices" ADD CONSTRAINT "radiology_report_notices_report_fkey"
  FOREIGN KEY ("tenant_id", "report_id") REFERENCES "radiology_reports"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_report_notices" ADD CONSTRAINT "radiology_report_notices_study_fkey"
  FOREIGN KEY ("tenant_id", "study_id", "branch_id") REFERENCES "radiology_studies"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_report_notices" ADD CONSTRAINT "radiology_report_notices_doctor_fkey"
  FOREIGN KEY ("tenant_id", "doctor_profile_id") REFERENCES "doctor_profiles"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- the only change a notice ever gets: it is seen, once
CREATE FUNCTION radiology_report_notices_update_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF OLD.seen_at IS NOT NULL OR NEW.seen_at IS NULL
     OR (to_jsonb(NEW) - 'seen_at') IS DISTINCT FROM (to_jsonb(OLD) - 'seen_at') THEN
    RAISE EXCEPTION 'radiology: a notice can only be marked as seen, once' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER radiology_report_notices_update_guard BEFORE UPDATE ON radiology_report_notices FOR EACH ROW EXECUTE FUNCTION radiology_report_notices_update_guard();
CREATE TRIGGER radiology_report_notices_refuse_delete BEFORE DELETE ON radiology_report_notices FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER radiology_report_notices_refuse_truncate BEFORE TRUNCATE ON radiology_report_notices FOR EACH STATEMENT EXECUTE FUNCTION radiology_refuse_truncate();

-- ---------------------------------------------------------------------------------------------- shares
ALTER TABLE "radiology_report_shares" DROP CONSTRAINT "radiology_report_shares_status_chk";
ALTER TABLE "radiology_report_shares" ADD CONSTRAINT "radiology_report_shares_status_chk"
  CHECK ("status" IN ('SENT', 'FAILED', 'NOT_SENT_NO_PHONE', 'NOT_SENT_NO_SENDER'));
-- true when the system sent it on its own right after the report was saved (the uploader is then the person of record)
ALTER TABLE "radiology_report_shares" ADD COLUMN "automatic" BOOLEAN NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------------------------- RLS and grants
ALTER TABLE "radiology_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "radiology_settings" FORCE ROW LEVEL SECURITY;
ALTER TABLE "radiology_report_notices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "radiology_report_notices" FORCE ROW LEVEL SECURITY;
CREATE POLICY radiology_settings_app_all ON radiology_settings
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY radiology_report_notices_app_all ON radiology_report_notices
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE radiology_settings TO hospigo_app;
GRANT UPDATE ("auto_send", "updated_by", "updated_at") ON TABLE radiology_settings TO hospigo_app;
GRANT SELECT, INSERT ON TABLE radiology_report_notices TO hospigo_app;
GRANT UPDATE ("seen_at") ON TABLE radiology_report_notices TO hospigo_app;
GRANT ALL ON TABLE radiology_settings TO hospigo_owner;
GRANT ALL ON TABLE radiology_report_notices TO hospigo_owner;
