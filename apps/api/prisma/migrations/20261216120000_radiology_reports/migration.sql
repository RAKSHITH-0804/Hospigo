-- Radiology R5: the radiologist's report on a scan, kept in versions, and the log of every time it is opened.
--
--   * radiology_reports: one row per version of a report. The file itself is in object storage (never in the
--     database); the row keeps the key, the real content type, the size, the sha256 and the original file name. A scan
--     has at most ONE current version (a partial unique index) and versions run 1, 2, 3 ... without gaps. Rows are
--     never deleted; the only change allowed afterwards is that an older version stops being the current one. A
--     replacement version needs a written reason. `format` is DOCX or PDF now; TEMPLATE (a typed report, no file) is
--     room for later. A report can only be added to a scan that is DONE or REPORTED.
--   * radiology_report_views: every time a report is opened or downloaded, append only.
--
-- Grants: radiology_reports SELECT, INSERT and UPDATE (is_current) only; the views SELECT and INSERT only; ALL to
-- hospigo_owner. Forced RLS on tenant_id.

CREATE TABLE "radiology_reports" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "study_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "format" TEXT NOT NULL,
    "storage_key" TEXT,
    "content_type" TEXT,
    "original_filename" TEXT,
    "size_bytes" INTEGER,
    "sha256" TEXT,
    "reason" TEXT,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "uploaded_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "radiology_reports_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "radiology_reports_version_chk" CHECK ("version" >= 1),
    CONSTRAINT "radiology_reports_format_chk" CHECK ("format" IN ('DOCX', 'PDF', 'TEMPLATE')),
    -- a file report has its file described; a typed (template) report has none
    CONSTRAINT "radiology_reports_file_chk" CHECK (
      ("format" = 'TEMPLATE' AND "storage_key" IS NULL)
      OR ("format" IN ('DOCX', 'PDF') AND "storage_key" IS NOT NULL AND "content_type" IS NOT NULL
          AND "original_filename" IS NOT NULL AND "size_bytes" BETWEEN 1 AND 52428800
          AND "sha256" ~ '^[0-9a-f]{64}$')
    ),
    CONSTRAINT "radiology_reports_type_chk" CHECK (
      "format" = 'TEMPLATE'
      OR ("format" = 'PDF' AND "content_type" = 'application/pdf')
      OR ("format" = 'DOCX' AND "content_type" = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    ),
    -- a replacement is never silent
    CONSTRAINT "radiology_reports_reason_chk" CHECK (
      "version" = 1 OR ("reason" IS NOT NULL AND char_length(btrim("reason")) BETWEEN 3 AND 300)
    )
);
CREATE UNIQUE INDEX "radiology_reports_tenant_id_id_key" ON "radiology_reports"("tenant_id", "id");
CREATE UNIQUE INDEX "radiology_reports_study_version_key" ON "radiology_reports"("tenant_id", "study_id", "version");
CREATE UNIQUE INDEX "radiology_reports_one_current_key" ON "radiology_reports"("tenant_id", "study_id") WHERE "is_current";
CREATE INDEX "radiology_reports_study_idx" ON "radiology_reports"("tenant_id", "study_id");
ALTER TABLE "radiology_reports" ADD CONSTRAINT "radiology_reports_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "radiology_reports" ADD CONSTRAINT "radiology_reports_study_fkey"
  FOREIGN KEY ("tenant_id", "study_id", "branch_id") REFERENCES "radiology_studies"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_reports" ADD CONSTRAINT "radiology_reports_uploader_fkey"
  FOREIGN KEY ("tenant_id", "uploaded_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "radiology_report_views" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "report_id" TEXT NOT NULL,
    "study_id" TEXT NOT NULL,
    "viewed_by" TEXT NOT NULL,
    "view_kind" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "radiology_report_views_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "radiology_report_views_kind_chk" CHECK ("view_kind" IN ('VIEW', 'DOWNLOAD'))
);
CREATE UNIQUE INDEX "radiology_report_views_tenant_id_id_key" ON "radiology_report_views"("tenant_id", "id");
CREATE INDEX "radiology_report_views_report_idx" ON "radiology_report_views"("tenant_id", "report_id", "created_at");
ALTER TABLE "radiology_report_views" ADD CONSTRAINT "radiology_report_views_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "radiology_report_views" ADD CONSTRAINT "radiology_report_views_report_fkey"
  FOREIGN KEY ("tenant_id", "report_id") REFERENCES "radiology_reports"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_report_views" ADD CONSTRAINT "radiology_report_views_viewer_fkey"
  FOREIGN KEY ("tenant_id", "viewed_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Versions run without gaps, a report is only added to a scan that is done, and an old version only stops being current.
CREATE FUNCTION radiology_reports_insert_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  top INT;
  st TEXT;
BEGIN
  SELECT s.status INTO st FROM radiology_studies s WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.study_id;
  IF st IS NULL OR st NOT IN ('DONE', 'REPORTED') THEN
    RAISE EXCEPTION 'radiology: a report belongs to a scan that is done' USING ERRCODE = 'restrict_violation';
  END IF;
  SELECT COALESCE(MAX(r.version), 0) INTO top FROM radiology_reports r WHERE r.tenant_id = NEW.tenant_id AND r.study_id = NEW.study_id;
  IF NEW.version <> top + 1 THEN
    RAISE EXCEPTION 'radiology: report versions run 1, 2, 3 without gaps' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER radiology_reports_insert_guard BEFORE INSERT ON radiology_reports FOR EACH ROW EXECUTE FUNCTION radiology_reports_insert_guard();

CREATE FUNCTION radiology_reports_update_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF OLD.is_current IS NOT TRUE OR NEW.is_current IS NOT FALSE
     OR (to_jsonb(NEW) - 'is_current') IS DISTINCT FROM (to_jsonb(OLD) - 'is_current') THEN
    RAISE EXCEPTION 'radiology: a report version cannot be changed, it can only stop being the current one' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER radiology_reports_update_guard BEFORE UPDATE ON radiology_reports FOR EACH ROW EXECUTE FUNCTION radiology_reports_update_guard();
CREATE TRIGGER radiology_reports_refuse_delete BEFORE DELETE ON radiology_reports FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER radiology_reports_refuse_truncate BEFORE TRUNCATE ON radiology_reports FOR EACH STATEMENT EXECUTE FUNCTION radiology_refuse_truncate();
CREATE TRIGGER radiology_report_views_refuse_update BEFORE UPDATE ON radiology_report_views FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER radiology_report_views_refuse_delete BEFORE DELETE ON radiology_report_views FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER radiology_report_views_refuse_truncate BEFORE TRUNCATE ON radiology_report_views FOR EACH STATEMENT EXECUTE FUNCTION radiology_refuse_truncate();

-- A scan is REPORTED only with a current report on record.
CREATE OR REPLACE FUNCTION radiology_studies_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  old_rank INT;
  new_rank INT;
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.visit_id IS DISTINCT FROM OLD.visit_id
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.order_id IS DISTINCT FROM OLD.order_id
     OR NEW.bill_id IS DISTINCT FROM OLD.bill_id
     OR NEW.bill_line_id IS DISTINCT FROM OLD.bill_line_id
     OR NEW.charge_item_id IS DISTINCT FROM OLD.charge_item_id
     OR NEW.code_snapshot IS DISTINCT FROM OLD.code_snapshot
     OR NEW.name_snapshot IS DISTINCT FROM OLD.name_snapshot THEN
    RAISE EXCEPTION 'radiology: the identity of a scan cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  old_rank := CASE OLD.status WHEN 'BILLED' THEN 1 WHEN 'IN_PROGRESS' THEN 2 WHEN 'DONE' THEN 3 ELSE 4 END;
  new_rank := CASE NEW.status WHEN 'BILLED' THEN 1 WHEN 'IN_PROGRESS' THEN 2 WHEN 'DONE' THEN 3 ELSE 4 END;
  IF new_rank < old_rank THEN
    RAISE EXCEPTION 'radiology: a scan never goes back a step' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status = 'REPORTED' AND OLD.status <> 'DONE' AND OLD.status <> 'REPORTED' THEN
    RAISE EXCEPTION 'radiology: only a scan that is done can be reported' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status = 'DONE' AND OLD.status IN ('BILLED', 'IN_PROGRESS') AND EXISTS (
    SELECT 1 FROM refunds r WHERE r.tenant_id = NEW.tenant_id AND r.bill_id = NEW.bill_id
  ) THEN
    RAISE EXCEPTION 'radiology: money was refunded for this bill, the scan cannot be done' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status = 'REPORTED' AND OLD.status = 'DONE' AND NOT EXISTS (
    SELECT 1 FROM radiology_reports r WHERE r.tenant_id = NEW.tenant_id AND r.study_id = NEW.id AND r.is_current
  ) THEN
    RAISE EXCEPTION 'radiology: a scan is reported only with a report on record' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status IN ('DONE', 'REPORTED') AND (
       NEW.technician_id IS DISTINCT FROM OLD.technician_id
       OR NEW.done_at IS DISTINCT FROM OLD.done_at
       OR NEW.contrast_used IS DISTINCT FROM OLD.contrast_used) THEN
    RAISE EXCEPTION 'radiology: a finished scan cannot be rewritten' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;

ALTER TABLE "radiology_reports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "radiology_reports" FORCE ROW LEVEL SECURITY;
ALTER TABLE "radiology_report_views" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "radiology_report_views" FORCE ROW LEVEL SECURITY;
CREATE POLICY radiology_reports_app_all ON radiology_reports
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY radiology_report_views_app_all ON radiology_report_views
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE radiology_reports TO hospigo_app;
GRANT UPDATE ("is_current") ON TABLE radiology_reports TO hospigo_app;
GRANT SELECT, INSERT ON TABLE radiology_report_views TO hospigo_app;
GRANT ALL ON TABLE radiology_reports TO hospigo_owner;
GRANT ALL ON TABLE radiology_report_views TO hospigo_owner;
