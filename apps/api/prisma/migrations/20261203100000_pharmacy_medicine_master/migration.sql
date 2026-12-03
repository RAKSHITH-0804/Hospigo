-- Pharmacy P1-1: the medicine master.
-- One concern: the medicines list gains the pharmacy fields, and each branch can switch medicines off.
--
--   * medicines gets strength, unit, pack_size, manufacturer, schedule (a label only), hsn_code and
--     reorder_level. Every existing row gets the defaults (pack_size 1, schedule NONE, reorder_level 0);
--     prescription items still point at medicines exactly as before, so OPD is not touched.
--   * unit is plain text: the allowed codes live in the API config, not here (same as charge item modality).
--   * pharmacy_branch_medicines is the branch subset. NO row = the medicine is enabled in every branch;
--     a row with enabled = false hides it in that branch. New medicines therefore need no extra step.
--     The branch and the medicine must belong to the same hospital (composite foreign keys).
--
-- Grants: medicines already has TABLE-level SELECT, INSERT, UPDATE for hospigo_app (and ALL for
-- hospigo_owner), so the new columns are covered; they are repeated below so this migration states the
-- access it relies on. The new table gets SELECT, INSERT, UPDATE for hospigo_app (never DELETE) and ALL
-- for hospigo_owner. hospigo_hq, hospigo_patient and hospigo_security get nothing.

CREATE TYPE "medicine_schedule" AS ENUM ('NONE', 'H', 'H1', 'NARCOTIC');

ALTER TABLE "medicines"
  ADD COLUMN "strength" TEXT,
  ADD COLUMN "unit" TEXT,
  ADD COLUMN "pack_size" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "manufacturer" TEXT,
  ADD COLUMN "schedule" "medicine_schedule" NOT NULL DEFAULT 'NONE',
  ADD COLUMN "hsn_code" TEXT,
  ADD COLUMN "reorder_level" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "medicines" ADD CONSTRAINT "medicines_pack_size_chk" CHECK ("pack_size" >= 1);
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_reorder_level_chk" CHECK ("reorder_level" >= 0);

CREATE TABLE "pharmacy_branch_medicines" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "medicine_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "pharmacy_branch_medicines_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "pharmacy_branch_medicines_tenant_id_id_key"
  ON "pharmacy_branch_medicines"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_branch_medicines_tenant_id_branch_id_medicine_id_key"
  ON "pharmacy_branch_medicines"("tenant_id", "branch_id", "medicine_id");
CREATE INDEX "pharmacy_branch_medicines_tenant_id_medicine_id_idx"
  ON "pharmacy_branch_medicines"("tenant_id", "medicine_id");

ALTER TABLE "pharmacy_branch_medicines" ADD CONSTRAINT "pharmacy_branch_medicines_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pharmacy_branch_medicines" ADD CONSTRAINT "pharmacy_branch_medicines_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_branch_medicines" ADD CONSTRAINT "pharmacy_branch_medicines_medicine_fkey"
  FOREIGN KEY ("tenant_id", "medicine_id") REFERENCES "medicines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_branch_medicines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_branch_medicines" FORCE ROW LEVEL SECURITY;

CREATE POLICY pharmacy_branch_medicines_app_all ON pharmacy_branch_medicines
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE ON TABLE medicines TO hospigo_app;
GRANT ALL ON TABLE medicines TO hospigo_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE pharmacy_branch_medicines TO hospigo_app;
GRANT ALL ON TABLE pharmacy_branch_medicines TO hospigo_owner;
