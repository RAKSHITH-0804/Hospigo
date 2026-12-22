-- IPD Phase 2: room categories, their rates, wards or rooms, beds and the Inpatient settings.
-- Everything is per hospital AND branch. Row level security isolates the hospital; the branch is filtered by
-- the service and held together here by composite foreign keys that carry branch_id.
-- Nothing is deleted (no DELETE grant): "remove" sets removed_at and is allowed only before any patient.
-- hospigo_hq and hospigo_patient get no grant.

CREATE TYPE "ipd_ward_gender" AS ENUM ('ANYONE', 'MALE_ONLY', 'FEMALE_ONLY');

CREATE TABLE "ipd_room_categories" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "removed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ipd_room_categories_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ipd_room_rates" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "rate_paise" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ipd_room_rates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_room_rates_rate_chk" CHECK ("rate_paise" >= 0)
);

CREATE TABLE "ipd_wards" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "gender" "ipd_ward_gender" NOT NULL DEFAULT 'ANYONE',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "removed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ipd_wards_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ipd_beds" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "ward_id" TEXT NOT NULL,
    "bed_no" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "removed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ipd_beds_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_beds_bed_no_chk" CHECK ("bed_no" >= 1)
);

CREATE TABLE "ipd_settings" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "nursing_charge_paise" INTEGER NOT NULL DEFAULT 0,
    "duty_doctor_charge_paise" INTEGER NOT NULL DEFAULT 0,
    "deposit_ipd_paise" INTEGER NOT NULL DEFAULT 0,
    "deposit_surgery_paise" INTEGER NOT NULL DEFAULT 0,
    "bill_alert_paise" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ipd_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_settings_amounts_chk" CHECK (
      "nursing_charge_paise" >= 0 AND "duty_doctor_charge_paise" >= 0 AND "deposit_ipd_paise" >= 0
      AND "deposit_surgery_paise" >= 0 AND "bill_alert_paise" >= 0
    )
);

CREATE UNIQUE INDEX "ipd_room_categories_tenant_id_id_key" ON "ipd_room_categories"("tenant_id", "id");
CREATE UNIQUE INDEX "ipd_room_rates_tenant_id_id_key" ON "ipd_room_rates"("tenant_id", "id");
CREATE UNIQUE INDEX "ipd_wards_tenant_id_id_key" ON "ipd_wards"("tenant_id", "id");
CREATE UNIQUE INDEX "ipd_beds_tenant_id_id_key" ON "ipd_beds"("tenant_id", "id");
CREATE UNIQUE INDEX "ipd_settings_tenant_id_id_key" ON "ipd_settings"("tenant_id", "id");
CREATE UNIQUE INDEX "ipd_room_categories_tenant_id_id_branch_id_key" ON "ipd_room_categories"("tenant_id", "id", "branch_id");
CREATE UNIQUE INDEX "ipd_wards_tenant_id_id_branch_id_key" ON "ipd_wards"("tenant_id", "id", "branch_id");
CREATE UNIQUE INDEX "ipd_beds_tenant_id_id_branch_id_key" ON "ipd_beds"("tenant_id", "id", "branch_id");
CREATE UNIQUE INDEX "ipd_room_categories_name_key"
  ON "ipd_room_categories"("tenant_id", "branch_id", lower("name")) WHERE "removed_at" IS NULL;
CREATE UNIQUE INDEX "ipd_wards_name_key"
  ON "ipd_wards"("tenant_id", "branch_id", lower("name")) WHERE "removed_at" IS NULL;
CREATE UNIQUE INDEX "ipd_beds_number_key"
  ON "ipd_beds"("tenant_id", "ward_id", "bed_no") WHERE "removed_at" IS NULL;
CREATE UNIQUE INDEX "ipd_settings_branch_key" ON "ipd_settings"("tenant_id", "branch_id");
CREATE INDEX "ipd_room_rates_category_idx" ON "ipd_room_rates"("tenant_id", "category_id", "effective_from");
CREATE INDEX "ipd_wards_category_idx" ON "ipd_wards"("tenant_id", "category_id");
CREATE INDEX "ipd_beds_ward_idx" ON "ipd_beds"("tenant_id", "ward_id");

ALTER TABLE "ipd_room_categories" ADD CONSTRAINT "ipd_room_categories_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_room_categories" ADD CONSTRAINT "ipd_room_categories_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_room_rates" ADD CONSTRAINT "ipd_room_rates_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_room_rates" ADD CONSTRAINT "ipd_room_rates_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_wards" ADD CONSTRAINT "ipd_wards_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_wards" ADD CONSTRAINT "ipd_wards_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_beds" ADD CONSTRAINT "ipd_beds_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_beds" ADD CONSTRAINT "ipd_beds_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_settings" ADD CONSTRAINT "ipd_settings_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_settings" ADD CONSTRAINT "ipd_settings_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_room_rates" ADD CONSTRAINT "ipd_room_rates_category_fkey"
  FOREIGN KEY ("tenant_id", "category_id", "branch_id") REFERENCES "ipd_room_categories"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_wards" ADD CONSTRAINT "ipd_wards_category_fkey"
  FOREIGN KEY ("tenant_id", "category_id", "branch_id") REFERENCES "ipd_room_categories"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_beds" ADD CONSTRAINT "ipd_beds_ward_fkey"
  FOREIGN KEY ("tenant_id", "ward_id", "branch_id") REFERENCES "ipd_wards"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_room_rates" ADD CONSTRAINT "ipd_room_rates_created_by_fkey"
  FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ipd_room_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_room_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_room_categories_app_all ON ipd_room_categories
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT ALL ON TABLE ipd_room_categories TO hospigo_owner;
ALTER TABLE "ipd_room_rates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_room_rates" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_room_rates_app_all ON ipd_room_rates
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT ALL ON TABLE ipd_room_rates TO hospigo_owner;
ALTER TABLE "ipd_wards" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_wards" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_wards_app_all ON ipd_wards
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT ALL ON TABLE ipd_wards TO hospigo_owner;
ALTER TABLE "ipd_beds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_beds" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_beds_app_all ON ipd_beds
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT ALL ON TABLE ipd_beds TO hospigo_owner;
ALTER TABLE "ipd_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_settings" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_settings_app_all ON ipd_settings
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT ALL ON TABLE ipd_settings TO hospigo_owner;

GRANT SELECT, INSERT, UPDATE ON TABLE ipd_room_categories, ipd_wards, ipd_beds, ipd_settings TO hospigo_app;
-- rates are history: a change is a new row
GRANT SELECT, INSERT ON TABLE ipd_room_rates TO hospigo_app;

-- the refusal functions of the OPD price tables; they bind the owner login as well
CREATE TRIGGER ipd_room_rates_refuse_update
  BEFORE UPDATE ON ipd_room_rates
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_room_rates_refuse_delete
  BEFORE DELETE ON ipd_room_rates
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_room_rates_refuse_truncate
  BEFORE TRUNCATE ON ipd_room_rates
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();
