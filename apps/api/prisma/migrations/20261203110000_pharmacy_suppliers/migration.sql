-- Pharmacy P1-2: the supplier master.
-- One concern: one new table, pharmacy_suppliers (the companies the pharmacy buys from).
--
--   * code is chosen by the user when the supplier is added, unique per hospital, and never changes
--     (same as medicines, payment modes and tests: a master code is typed, not numbered).
--   * gstin and drug_licence_no are optional plain text: no format check yet.
--   * A supplier is never deleted, only switched off (active = false): goods receipts will point at it.
--
-- Grants: SELECT, INSERT, UPDATE to hospigo_app (never DELETE), ALL to hospigo_owner. hospigo_hq,
-- hospigo_patient and hospigo_security get nothing. Forced RLS on tenant_id.

CREATE TABLE "pharmacy_suppliers" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact_person" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "gstin" TEXT,
    "drug_licence_no" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "pharmacy_suppliers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "pharmacy_suppliers_tenant_id_id_key" ON "pharmacy_suppliers"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_suppliers_tenant_id_code_key" ON "pharmacy_suppliers"("tenant_id", "code");
CREATE INDEX "pharmacy_suppliers_tenant_id_idx" ON "pharmacy_suppliers"("tenant_id");

ALTER TABLE "pharmacy_suppliers" ADD CONSTRAINT "pharmacy_suppliers_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "pharmacy_suppliers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_suppliers" FORCE ROW LEVEL SECURITY;

CREATE POLICY pharmacy_suppliers_app_all ON pharmacy_suppliers
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE ON TABLE pharmacy_suppliers TO hospigo_app;
GRANT ALL ON TABLE pharmacy_suppliers TO hospigo_owner;
