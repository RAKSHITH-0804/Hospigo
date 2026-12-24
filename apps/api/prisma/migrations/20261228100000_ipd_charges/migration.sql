-- IPD Phase 4a to 4c: what an admission is charged (ipd_charges), flat discounts (ipd_discounts) and the dated
-- nursing and duty doctor fees (ipd_daily_fee_rates). All money is integer paise. All three are append-only:
-- a mistake is corrected only by a reversal row. No table of deposits, payments, refunds or bills is touched.
-- Hospital isolation by forced row level security, the branch by composite foreign keys and the service.
-- No UPDATE or DELETE grant, and no grant for hospigo_hq or hospigo_patient.

CREATE TYPE "ipd_charge_kind" AS ENUM
  ('ROOM_RENT', 'NURSING', 'DUTY_DOCTOR', 'CONSULTANT_VISIT', 'PROCEDURE', 'OTHER');
CREATE TYPE "ipd_charge_source" AS ENUM ('DAILY', 'TALLY', 'MANUAL');
CREATE TYPE "ipd_charge_entry" AS ENUM ('CHARGE', 'REVERSAL');
CREATE TYPE "ipd_discount_entry" AS ENUM ('DISCOUNT', 'REVERSAL');

CREATE TABLE "ipd_daily_fee_rates" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "nursing_paise" INTEGER NOT NULL,
    "duty_doctor_paise" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "created_by" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ipd_daily_fee_rates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_daily_fee_rates_amounts_chk" CHECK (
      "nursing_paise" BETWEEN 0 AND 1000000000 AND "duty_doctor_paise" BETWEEN 0 AND 1000000000
    )
);
CREATE UNIQUE INDEX "ipd_daily_fee_rates_tenant_id_id_key" ON "ipd_daily_fee_rates"("tenant_id", "id");
CREATE INDEX "ipd_daily_fee_rates_branch_idx"
  ON "ipd_daily_fee_rates"("tenant_id", "branch_id", "effective_from");

-- the amounts already set, from a date early enough to cover patients admitted before today
INSERT INTO "ipd_daily_fee_rates"
  ("id", "tenant_id", "branch_id", "nursing_paise", "duty_doctor_paise", "effective_from")
SELECT gen_random_uuid()::text, "tenant_id", "branch_id", "nursing_charge_paise",
       "duty_doctor_charge_paise", DATE '2000-01-01'
  FROM "ipd_settings";

-- needed so that a charge can only point at a bed of its own admission
CREATE UNIQUE INDEX "ipd_bed_assignments_tenant_id_id_admission_id_key"
  ON "ipd_bed_assignments"("tenant_id", "id", "admission_id");

CREATE TABLE "ipd_charges" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "admission_id" TEXT NOT NULL,
    "entry_type" "ipd_charge_entry" NOT NULL,
    "kind" "ipd_charge_kind" NOT NULL,
    "source" "ipd_charge_source" NOT NULL,
    "charge_date" DATE NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_paise" INTEGER NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "description_snapshot" TEXT NOT NULL,
    "bed_assignment_id" TEXT,
    "tally_entry_id" TEXT,
    "reverses_id" TEXT,
    "reversed_by_system" BOOLEAN NOT NULL DEFAULT false,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "reason" TEXT,
    "idempotency_key" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ipd_charges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_charges_amount_chk" CHECK (
      "quantity" > 0 AND "unit_price_paise" > 0 AND "amount_paise" BETWEEN 1 AND 1000000000
      AND "amount_paise"::bigint = "quantity"::bigint * "unit_price_paise"::bigint
    ),
    CONSTRAINT "ipd_charges_revision_chk" CHECK ("revision" > 0),
    CONSTRAINT "ipd_charges_reversal_chk" CHECK (("entry_type" = 'REVERSAL') = ("reverses_id" IS NOT NULL)),
    -- only the system reverses a daily charge (a person's reversal would be posted again)
    CONSTRAINT "ipd_charges_system_chk" CHECK (
      ("entry_type" = 'REVERSAL' AND "source" = 'DAILY') = "reversed_by_system"
    ),
    CONSTRAINT "ipd_charges_daily_chk" CHECK (
      "source" <> 'DAILY' OR (
        "kind" IN ('ROOM_RENT', 'NURSING', 'DUTY_DOCTOR') AND "quantity" = 1 AND "idempotency_key" IS NULL
      )
    ),
    CONSTRAINT "ipd_charges_manual_chk" CHECK (
      "source" <> 'MANUAL' OR (
        "kind" = 'OTHER' AND "idempotency_key" IS NOT NULL AND length(btrim("description_snapshot")) > 0
        AND ("entry_type" = 'CHARGE' OR length(btrim(coalesce("reason", ''))) > 0)
      )
    ),
    CONSTRAINT "ipd_charges_links_chk" CHECK (
      ("bed_assignment_id" IS NULL OR "kind" = 'ROOM_RENT')
      AND ("tally_entry_id" IS NULL OR "source" = 'TALLY')
    )
);

CREATE UNIQUE INDEX "ipd_charges_tenant_id_id_key" ON "ipd_charges"("tenant_id", "id");
CREATE UNIQUE INDEX "ipd_charges_tenant_id_id_admission_id_key"
  ON "ipd_charges"("tenant_id", "id", "admission_id");
-- a charge is reversed once
CREATE UNIQUE INDEX "ipd_charges_reverses_key" ON "ipd_charges"("tenant_id", "reverses_id");
-- one daily charge of a kind for a day, per attempt: the catch-up can never post a day twice
CREATE UNIQUE INDEX "ipd_charges_daily_key"
  ON "ipd_charges"("tenant_id", "admission_id", "charge_date", "kind", "revision")
  WHERE "source" = 'DAILY' AND "entry_type" = 'CHARGE';
CREATE UNIQUE INDEX "ipd_charges_tally_key"
  ON "ipd_charges"("tenant_id", "tally_entry_id") WHERE "entry_type" = 'CHARGE';
CREATE UNIQUE INDEX "ipd_charges_idempotency_key" ON "ipd_charges"("tenant_id", "idempotency_key");
CREATE INDEX "ipd_charges_admission_idx" ON "ipd_charges"("tenant_id", "admission_id", "charge_date");

CREATE TABLE "ipd_discounts" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "admission_id" TEXT NOT NULL,
    "entry_type" "ipd_discount_entry" NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "reverses_id" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "approved_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ipd_discounts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_discounts_amount_chk" CHECK ("amount_paise" BETWEEN 1 AND 1000000000),
    CONSTRAINT "ipd_discounts_reason_chk" CHECK (length(btrim("reason")) > 0),
    CONSTRAINT "ipd_discounts_reversal_chk" CHECK (("entry_type" = 'REVERSAL') = ("reverses_id" IS NOT NULL))
);

CREATE UNIQUE INDEX "ipd_discounts_tenant_id_id_key" ON "ipd_discounts"("tenant_id", "id");
CREATE UNIQUE INDEX "ipd_discounts_tenant_id_id_admission_id_key"
  ON "ipd_discounts"("tenant_id", "id", "admission_id");
CREATE UNIQUE INDEX "ipd_discounts_reverses_key" ON "ipd_discounts"("tenant_id", "reverses_id");
CREATE UNIQUE INDEX "ipd_discounts_idempotency_key" ON "ipd_discounts"("tenant_id", "idempotency_key");
CREATE INDEX "ipd_discounts_admission_idx" ON "ipd_discounts"("tenant_id", "admission_id", "created_at");

ALTER TABLE "ipd_daily_fee_rates"
  ADD CONSTRAINT "ipd_daily_fee_rates_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_daily_fee_rates_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id")
    REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_daily_fee_rates_created_by_fkey" FOREIGN KEY ("tenant_id", "created_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ipd_charges"
  ADD CONSTRAINT "ipd_charges_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_charges_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id")
    REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_charges_admission_fkey" FOREIGN KEY ("tenant_id", "admission_id", "branch_id")
    REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_charges_bed_fkey" FOREIGN KEY ("tenant_id", "bed_assignment_id", "admission_id")
    REFERENCES "ipd_bed_assignments"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_charges_reverses_fkey" FOREIGN KEY ("tenant_id", "reverses_id", "admission_id")
    REFERENCES "ipd_charges"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_charges_created_by_fkey" FOREIGN KEY ("tenant_id", "created_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ipd_discounts"
  ADD CONSTRAINT "ipd_discounts_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_discounts_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id")
    REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_discounts_admission_fkey" FOREIGN KEY ("tenant_id", "admission_id", "branch_id")
    REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_discounts_reverses_fkey" FOREIGN KEY ("tenant_id", "reverses_id", "admission_id")
    REFERENCES "ipd_discounts"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_discounts_approved_by_fkey" FOREIGN KEY ("tenant_id", "approved_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A reversal takes exactly one charge back, whole; nothing is added to a cancelled admission.
CREATE FUNCTION ipd_charges_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  target record;
BEGIN
  IF EXISTS (SELECT 1 FROM ipd_admissions a
              WHERE a.tenant_id = NEW.tenant_id AND a.id = NEW.admission_id AND a.status = 'CANCELLED') THEN
    RAISE EXCEPTION 'a cancelled admission takes no charge' USING ERRCODE = '23514';
  END IF;
  IF NEW.entry_type = 'REVERSAL' THEN
    SELECT entry_type, kind, source, charge_date, quantity, unit_price_paise INTO target
      FROM ipd_charges WHERE tenant_id = NEW.tenant_id AND id = NEW.reverses_id;
    IF NOT FOUND OR target.entry_type <> 'CHARGE'
       OR (target.kind, target.source, target.charge_date, target.quantity, target.unit_price_paise)
          IS DISTINCT FROM
          (NEW.kind, NEW.source, NEW.charge_date, NEW.quantity, NEW.unit_price_paise) THEN
      RAISE EXCEPTION 'a reversal takes back one charge as it was' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ipd_charges_guard_insert BEFORE INSERT ON ipd_charges
  FOR EACH ROW EXECUTE FUNCTION ipd_charges_guard_insert();

CREATE FUNCTION ipd_discounts_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM ipd_admissions a
              WHERE a.tenant_id = NEW.tenant_id AND a.id = NEW.admission_id AND a.status = 'CANCELLED') THEN
    RAISE EXCEPTION 'a cancelled admission takes no discount' USING ERRCODE = '23514';
  END IF;
  IF NEW.entry_type = 'REVERSAL' AND NOT EXISTS (
    SELECT 1 FROM ipd_discounts d
     WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.reverses_id AND d.entry_type = 'DISCOUNT'
       AND d.amount_paise = NEW.amount_paise
  ) THEN
    RAISE EXCEPTION 'a reversal takes back one discount as it was' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ipd_discounts_guard_insert BEFORE INSERT ON ipd_discounts
  FOR EACH ROW EXECUTE FUNCTION ipd_discounts_guard_insert();

ALTER TABLE "ipd_daily_fee_rates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_daily_fee_rates" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_daily_fee_rates_app_all ON ipd_daily_fee_rates
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
ALTER TABLE "ipd_charges" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_charges" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_charges_app_all ON ipd_charges
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
ALTER TABLE "ipd_discounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_discounts" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_discounts_app_all ON ipd_discounts
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT ON TABLE ipd_daily_fee_rates, ipd_charges, ipd_discounts TO hospigo_app;
GRANT ALL ON TABLE ipd_daily_fee_rates, ipd_charges, ipd_discounts TO hospigo_owner;

-- append-only, for the owner login as well
CREATE TRIGGER ipd_daily_fee_rates_refuse_update BEFORE UPDATE ON ipd_daily_fee_rates
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_daily_fee_rates_refuse_delete BEFORE DELETE ON ipd_daily_fee_rates
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_daily_fee_rates_refuse_truncate BEFORE TRUNCATE ON ipd_daily_fee_rates
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();
CREATE TRIGGER ipd_charges_refuse_update BEFORE UPDATE ON ipd_charges
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_charges_refuse_delete BEFORE DELETE ON ipd_charges
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_charges_refuse_truncate BEFORE TRUNCATE ON ipd_charges
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();
CREATE TRIGGER ipd_discounts_refuse_update BEFORE UPDATE ON ipd_discounts
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_discounts_refuse_delete BEFORE DELETE ON ipd_discounts
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_discounts_refuse_truncate BEFORE TRUNCATE ON ipd_discounts
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();
