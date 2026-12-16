-- Radiology fixes (c): the hospital's own WhatsApp sender.
-- Patients must receive a report from the HOSPITAL's number, not Indigo's. Indigo sets the sender up in its console; the
-- hospital only sees a status. One row per hospital and channel (WHATSAPP for now), written through the hospital's own
-- database door by the Indigo console, like the scan kinds.
--   * credentials_sealed holds the provider credentials encrypted by the API (AES-256-GCM, key in the environment). The
--     database never sees them in the clear, and no route returns them.
--   * Clearing a sender sets sender_number and credentials_sealed to NULL and enabled to false (a row is never deleted).
--   * A sender that is on must have both a number and credentials (a database check).
-- Grants: SELECT and INSERT to hospigo_app, UPDATE of five columns only, never DELETE; ALL to hospigo_owner. Forced RLS
-- on tenant_id. hospigo_hq, hospigo_patient and hospigo_security get nothing.

CREATE TABLE "hospital_message_senders" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "sender_number" TEXT,
    "credentials_sealed" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "changed_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hospital_message_senders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "hospital_message_senders_channel_chk" CHECK ("channel" IN ('WHATSAPP')),
    CONSTRAINT "hospital_message_senders_number_chk" CHECK ("sender_number" IS NULL OR "sender_number" ~ '^\+[1-9][0-9]{7,14}$'),
    CONSTRAINT "hospital_message_senders_on_chk" CHECK (
      "enabled" = false OR ("sender_number" IS NOT NULL AND "credentials_sealed" IS NOT NULL)
    )
);
CREATE UNIQUE INDEX "hospital_message_senders_tenant_id_id_key" ON "hospital_message_senders"("tenant_id", "id");
CREATE UNIQUE INDEX "hospital_message_senders_tenant_channel_key" ON "hospital_message_senders"("tenant_id", "channel");
ALTER TABLE "hospital_message_senders" ADD CONSTRAINT "hospital_message_senders_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TRIGGER hospital_message_senders_refuse_delete BEFORE DELETE ON hospital_message_senders FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER hospital_message_senders_refuse_truncate BEFORE TRUNCATE ON hospital_message_senders FOR EACH STATEMENT EXECUTE FUNCTION radiology_refuse_truncate();

ALTER TABLE "hospital_message_senders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "hospital_message_senders" FORCE ROW LEVEL SECURITY;
CREATE POLICY hospital_message_senders_app_all ON hospital_message_senders
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE hospital_message_senders TO hospigo_app;
GRANT UPDATE ("sender_number", "credentials_sealed", "enabled", "changed_by", "updated_at") ON TABLE hospital_message_senders TO hospigo_app;
GRANT ALL ON TABLE hospital_message_senders TO hospigo_owner;
