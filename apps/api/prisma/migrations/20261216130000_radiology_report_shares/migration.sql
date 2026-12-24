-- Radiology R6: a record of every time a report is sent to the patient.
--
--   * radiology_report_shares: one row per send (or failed send). It keeps no phone number and no message text, only
--     which report, who sent it, the channel and whether it went. Append only: no change, no delete, no truncate.
--
-- Grants: SELECT and INSERT to hospigo_app, ALL to hospigo_owner. Forced RLS on tenant_id.

CREATE TABLE "radiology_report_shares" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "report_id" TEXT NOT NULL,
    "study_id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "sent_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "radiology_report_shares_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "radiology_report_shares_channel_chk" CHECK ("channel" IN ('WHATSAPP')),
    CONSTRAINT "radiology_report_shares_status_chk" CHECK ("status" IN ('SENT', 'FAILED'))
);
CREATE UNIQUE INDEX "radiology_report_shares_tenant_id_id_key" ON "radiology_report_shares"("tenant_id", "id");
CREATE INDEX "radiology_report_shares_report_idx" ON "radiology_report_shares"("tenant_id", "report_id", "created_at");
ALTER TABLE "radiology_report_shares" ADD CONSTRAINT "radiology_report_shares_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "radiology_report_shares" ADD CONSTRAINT "radiology_report_shares_report_fkey"
  FOREIGN KEY ("tenant_id", "report_id") REFERENCES "radiology_reports"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_report_shares" ADD CONSTRAINT "radiology_report_shares_sender_fkey"
  FOREIGN KEY ("tenant_id", "sent_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER radiology_report_shares_refuse_update BEFORE UPDATE ON radiology_report_shares FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER radiology_report_shares_refuse_delete BEFORE DELETE ON radiology_report_shares FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER radiology_report_shares_refuse_truncate BEFORE TRUNCATE ON radiology_report_shares FOR EACH STATEMENT EXECUTE FUNCTION radiology_refuse_truncate();

ALTER TABLE "radiology_report_shares" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "radiology_report_shares" FORCE ROW LEVEL SECURITY;
CREATE POLICY radiology_report_shares_app_all ON radiology_report_shares
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE radiology_report_shares TO hospigo_app;
GRANT ALL ON TABLE radiology_report_shares TO hospigo_owner;
