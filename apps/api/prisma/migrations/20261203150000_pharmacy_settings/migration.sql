-- Pharmacy P1-4a: the hospital's Pharmacy settings (one row per hospital, made on first save).
-- One setting so far: expiring_soon_days, how many days before expiry a batch counts as "expiring soon".
-- No row means the default of 90 days. Range 1 to 730.
--
-- Grants: SELECT, INSERT, UPDATE to hospigo_app (never DELETE), ALL to hospigo_owner. hospigo_hq,
-- hospigo_patient and hospigo_security get nothing. Forced RLS on tenant_id.

CREATE TABLE "pharmacy_settings" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "expiring_soon_days" INTEGER NOT NULL DEFAULT 90,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "pharmacy_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_settings_expiring_soon_days_chk" CHECK ("expiring_soon_days" BETWEEN 1 AND 730)
);

CREATE UNIQUE INDEX "pharmacy_settings_tenant_id_id_key" ON "pharmacy_settings"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_settings_tenant_id_key" ON "pharmacy_settings"("tenant_id");

ALTER TABLE "pharmacy_settings" ADD CONSTRAINT "pharmacy_settings_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "pharmacy_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_settings" FORCE ROW LEVEL SECURITY;

CREATE POLICY pharmacy_settings_app_all ON pharmacy_settings
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE ON TABLE pharmacy_settings TO hospigo_app;
GRANT ALL ON TABLE pharmacy_settings TO hospigo_owner;
