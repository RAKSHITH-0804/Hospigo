-- Pharmacy Part 10: the counter sale and the pharmacy's OWN money (separate from the hospital's bills and ledger).
--
-- pharmacy_customers: who buys (walk-in, an OPD patient, a staff member, an IPD patient). Credit is allowed only for
--   STAFF and IPD customers an admin marked credit_allowed. Switched off, never deleted.
-- pharmacy_sales: one bill. Created complete (header, lines, payments in one transaction); immutable afterwards. Only
--   paid_paise, refunded_paise, reversed_paise and payment_status move, and only through the ledger trigger.
-- pharmacy_sale_lines: one batch of one medicine, with everything printed on the bill copied in (name, maker, HSN,
--   batch, expiry, rate, GST). Append-only.
-- pharmacy_sale_payments: money received for a sale (split payment = several rows). Append-only.
-- pharmacy_ledger_entries: CHARGE, PAYMENT, REFUND, CHARGE_REVERSAL. Written ONLY by triggers; append-only. Paid,
--   refunded and status of a sale are recalculated from it (never incremented).
-- pharmacy_schedule_register: for a Schedule H1 or X (NARCOTIC) line, the patient and prescriber details the law asks
--   for. A line of those schedules without a register row cannot be committed.
--
-- Money is integer paise. Nothing here is ever updated or deleted by the app: a correction is a new entry (a return in
-- Part 14 writes REFUND and CHARGE_REVERSAL rows).
-- Grants: hospigo_app gets SELECT and INSERT (and UPDATE of a few customer columns), never DELETE; the ledger is SELECT
-- only. hospigo_owner gets ALL. Forced row level security on tenant_id.

CREATE TABLE "pharmacy_customers" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "customer_type" TEXT NOT NULL,
    "patient_id" TEXT,
    "staff_user_id" TEXT,
    "ipd_ref" TEXT,
    "credit_allowed" BOOLEAN NOT NULL DEFAULT false,
    "credit_limit_paise" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_customers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_customers_type_chk" CHECK ("customer_type" IN ('WALK_IN', 'OPD_PATIENT', 'STAFF', 'IPD')),
    CONSTRAINT "pharmacy_customers_name_chk" CHECK (char_length(btrim("name")) BETWEEN 1 AND 120),
    CONSTRAINT "pharmacy_customers_phone_chk" CHECK ("phone" IS NULL OR char_length("phone") BETWEEN 5 AND 20),
    CONSTRAINT "pharmacy_customers_ipd_ref_chk" CHECK ("ipd_ref" IS NULL OR char_length("ipd_ref") <= 60),
    CONSTRAINT "pharmacy_customers_links_chk" CHECK (
      ("customer_type" <> 'STAFF' OR "staff_user_id" IS NOT NULL)
      AND ("customer_type" <> 'OPD_PATIENT' OR "patient_id" IS NOT NULL)),
    -- credit only for hospital staff and IPD patients
    CONSTRAINT "pharmacy_customers_credit_chk" CHECK (NOT "credit_allowed" OR "customer_type" IN ('STAFF', 'IPD')),
    CONSTRAINT "pharmacy_customers_limit_chk" CHECK ("credit_limit_paise" IS NULL OR "credit_limit_paise" >= 0)
);
CREATE UNIQUE INDEX "pharmacy_customers_tenant_id_id_key" ON "pharmacy_customers"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_customers_patient_key" ON "pharmacy_customers"("tenant_id", "patient_id") WHERE "patient_id" IS NOT NULL;
CREATE UNIQUE INDEX "pharmacy_customers_staff_key" ON "pharmacy_customers"("tenant_id", "staff_user_id") WHERE "staff_user_id" IS NOT NULL;
CREATE UNIQUE INDEX "pharmacy_customers_walkin_phone_key"
  ON "pharmacy_customers"("tenant_id", "phone") WHERE "customer_type" = 'WALK_IN' AND "phone" IS NOT NULL;
CREATE INDEX "pharmacy_customers_name_idx" ON "pharmacy_customers"("tenant_id", lower("name"));

CREATE TABLE "pharmacy_sales" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "sale_number" TEXT NOT NULL,
    "financial_year" INTEGER NOT NULL,
    "sale_kind" TEXT NOT NULL DEFAULT 'SALE',
    "department_name" TEXT,
    "customer_id" TEXT,
    "customer_name" TEXT,
    "customer_phone" TEXT,
    "patient_id" TEXT,
    "prescription_id" TEXT,
    "doctor_name" TEXT,
    "rx_date" DATE,
    "mrp_total_paise" INTEGER NOT NULL,
    "discount_paise" INTEGER NOT NULL DEFAULT 0,
    "taxable_paise" INTEGER NOT NULL,
    "gst_paise" INTEGER NOT NULL,
    "round_off_paise" INTEGER NOT NULL DEFAULT 0,
    "total_paise" INTEGER NOT NULL,
    "paid_paise" INTEGER NOT NULL DEFAULT 0,
    "refunded_paise" INTEGER NOT NULL DEFAULT 0,
    "reversed_paise" INTEGER NOT NULL DEFAULT 0,
    "payment_status" TEXT NOT NULL DEFAULT 'UNPAID',
    "billed_by" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_sales_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_sales_kind_chk" CHECK ("sale_kind" IN ('SALE', 'DEPARTMENT_SUPPLY')),
    CONSTRAINT "pharmacy_sales_department_chk" CHECK (
      ("sale_kind" = 'DEPARTMENT_SUPPLY') = ("department_name" IS NOT NULL AND char_length(btrim("department_name")) BETWEEN 1 AND 80)),
    CONSTRAINT "pharmacy_sales_status_chk" CHECK ("payment_status" IN ('UNPAID', 'PART_PAID', 'PAID')),
    CONSTRAINT "pharmacy_sales_money_chk" CHECK (
      "mrp_total_paise" >= 0 AND "discount_paise" >= 0 AND "taxable_paise" >= 0 AND "gst_paise" >= 0
      AND "total_paise" >= 0 AND "paid_paise" >= 0 AND "refunded_paise" >= 0 AND "reversed_paise" >= 0
      AND "total_paise" = "taxable_paise" + "gst_paise" + "round_off_paise"),
    CONSTRAINT "pharmacy_sales_number_chk" CHECK (char_length("sale_number") BETWEEN 1 AND 60),
    CONSTRAINT "pharmacy_sales_names_chk" CHECK (
      ("customer_name" IS NULL OR char_length("customer_name") <= 120)
      AND ("customer_phone" IS NULL OR char_length("customer_phone") <= 20)
      AND ("doctor_name" IS NULL OR char_length("doctor_name") <= 120))
);
CREATE UNIQUE INDEX "pharmacy_sales_tenant_id_id_key" ON "pharmacy_sales"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_sales_tenant_id_id_branch_key" ON "pharmacy_sales"("tenant_id", "id", "branch_id");
CREATE UNIQUE INDEX "pharmacy_sales_number_key" ON "pharmacy_sales"("tenant_id", "profile_id", "sale_number");
CREATE UNIQUE INDEX "pharmacy_sales_idempotency_key" ON "pharmacy_sales"("tenant_id", "idempotency_key");
CREATE INDEX "pharmacy_sales_branch_date_idx" ON "pharmacy_sales"("tenant_id", "branch_id", "created_at" DESC);
CREATE INDEX "pharmacy_sales_customer_idx" ON "pharmacy_sales"("tenant_id", "customer_id", "created_at" DESC) WHERE "customer_id" IS NOT NULL;
CREATE INDEX "pharmacy_sales_patient_idx" ON "pharmacy_sales"("tenant_id", "patient_id") WHERE "patient_id" IS NOT NULL;
CREATE INDEX "pharmacy_sales_prescription_idx" ON "pharmacy_sales"("tenant_id", "prescription_id") WHERE "prescription_id" IS NOT NULL;

CREATE TABLE "pharmacy_sale_lines" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "sale_id" TEXT NOT NULL,
    "line_no" INTEGER NOT NULL,
    "medicine_id" TEXT NOT NULL,
    "medicine_name" TEXT NOT NULL,
    "manufacturer" TEXT,
    "hsn_code" TEXT,
    "schedule" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "batch_number" TEXT NOT NULL,
    "expiry_date" DATE NOT NULL,
    "unit_level" TEXT NOT NULL,
    "quantity_entered" INTEGER NOT NULL,
    "quantity_units" INTEGER NOT NULL,
    "units_per_pack" INTEGER NOT NULL,
    "packs_per_box" INTEGER,
    "mrp_per_pack_paise" INTEGER NOT NULL,
    "list_amount_paise" INTEGER NOT NULL,
    "price_changed" BOOLEAN NOT NULL DEFAULT false,
    "original_unit_price_paise" INTEGER,
    "entered_unit_price_paise" INTEGER,
    "price_change_reason" TEXT,
    "amount_paise" INTEGER NOT NULL,
    "discount_paise" INTEGER NOT NULL DEFAULT 0,
    "discount_reason" TEXT,
    "offer_id" TEXT,
    "gst_rate_bp" INTEGER NOT NULL,
    "taxable_paise" INTEGER NOT NULL,
    "gst_paise" INTEGER NOT NULL,
    "line_total_paise" INTEGER NOT NULL,
    "prescription_item_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_sale_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_sale_lines_line_chk" CHECK ("line_no" >= 1),
    CONSTRAINT "pharmacy_sale_lines_level_chk" CHECK ("unit_level" IN ('LOOSE', 'STRIP', 'BOX')),
    CONSTRAINT "pharmacy_sale_lines_qty_chk" CHECK (
      "quantity_entered" >= 1 AND "quantity_units" >= "quantity_entered" AND "units_per_pack" >= 1),
    CONSTRAINT "pharmacy_sale_lines_schedule_chk" CHECK ("schedule" IN ('NONE', 'H', 'H1', 'NARCOTIC')),
    CONSTRAINT "pharmacy_sale_lines_money_chk" CHECK (
      "mrp_per_pack_paise" >= 0 AND "list_amount_paise" >= 0 AND "amount_paise" >= 0 AND "discount_paise" >= 0
      AND "discount_paise" <= "amount_paise" AND "gst_rate_bp" BETWEEN 0 AND 10000
      AND "taxable_paise" >= 0 AND "gst_paise" >= 0
      AND "line_total_paise" = "amount_paise" - "discount_paise"
      AND "taxable_paise" + "gst_paise" = "line_total_paise"),
    -- a changed price carries the old price, the new price and a reason (the user is the sale's billed_by)
    CONSTRAINT "pharmacy_sale_lines_price_change_chk" CHECK (
      ("price_changed" AND "original_unit_price_paise" IS NOT NULL AND "entered_unit_price_paise" IS NOT NULL
         AND "price_change_reason" IS NOT NULL AND char_length(btrim("price_change_reason")) BETWEEN 1 AND 200
         AND "amount_paise" = "entered_unit_price_paise" * "quantity_entered")
      OR (NOT "price_changed" AND "entered_unit_price_paise" IS NULL AND "price_change_reason" IS NULL
         AND "amount_paise" = "list_amount_paise")),
    CONSTRAINT "pharmacy_sale_lines_discount_reason_chk" CHECK (
      "discount_paise" = 0 OR ("discount_reason" IS NOT NULL AND char_length(btrim("discount_reason")) BETWEEN 1 AND 200) OR "offer_id" IS NOT NULL)
);
CREATE UNIQUE INDEX "pharmacy_sale_lines_tenant_id_id_key" ON "pharmacy_sale_lines"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_sale_lines_line_key" ON "pharmacy_sale_lines"("tenant_id", "sale_id", "line_no");
CREATE INDEX "pharmacy_sale_lines_medicine_idx" ON "pharmacy_sale_lines"("tenant_id", "medicine_id");
CREATE INDEX "pharmacy_sale_lines_batch_idx" ON "pharmacy_sale_lines"("tenant_id", "batch_id");
CREATE INDEX "pharmacy_sale_lines_price_change_idx" ON "pharmacy_sale_lines"("tenant_id", "created_at") WHERE "price_changed";

CREATE TABLE "pharmacy_sale_payments" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "sale_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "payment_mode_id" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "reference_no" TEXT,
    "received_by" TEXT NOT NULL,
    "paid_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_sale_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_sale_payments_amount_chk" CHECK ("amount_paise" > 0),
    CONSTRAINT "pharmacy_sale_payments_ref_chk" CHECK ("reference_no" IS NULL OR char_length("reference_no") <= 60)
);
CREATE UNIQUE INDEX "pharmacy_sale_payments_tenant_id_id_key" ON "pharmacy_sale_payments"("tenant_id", "id");
CREATE INDEX "pharmacy_sale_payments_sale_idx" ON "pharmacy_sale_payments"("tenant_id", "sale_id");
CREATE INDEX "pharmacy_sale_payments_branch_paid_idx" ON "pharmacy_sale_payments"("tenant_id", "branch_id", "paid_at");

CREATE TABLE "pharmacy_ledger_entries" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "sale_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "entry_type" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "payment_id" TEXT,
    "ref_type" TEXT,
    "ref_id" TEXT,
    "posted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_ledger_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_ledger_entries_type_chk" CHECK ("entry_type" IN ('CHARGE', 'PAYMENT', 'REFUND', 'CHARGE_REVERSAL')),
    CONSTRAINT "pharmacy_ledger_entries_amount_chk" CHECK ("amount_paise" > 0)
);
CREATE UNIQUE INDEX "pharmacy_ledger_entries_tenant_id_id_key" ON "pharmacy_ledger_entries"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_ledger_entries_payment_key"
  ON "pharmacy_ledger_entries"("tenant_id", "payment_id") WHERE "payment_id" IS NOT NULL;
CREATE UNIQUE INDEX "pharmacy_ledger_entries_one_charge_key"
  ON "pharmacy_ledger_entries"("tenant_id", "sale_id") WHERE "entry_type" = 'CHARGE';
CREATE INDEX "pharmacy_ledger_entries_sale_idx" ON "pharmacy_ledger_entries"("tenant_id", "sale_id");
CREATE INDEX "pharmacy_ledger_entries_branch_posted_idx" ON "pharmacy_ledger_entries"("tenant_id", "branch_id", "posted_at");

CREATE TABLE "pharmacy_schedule_register" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "sale_id" TEXT NOT NULL,
    "sale_line_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "medicine_id" TEXT NOT NULL,
    "schedule" TEXT NOT NULL,
    "quantity_units" INTEGER NOT NULL,
    "patient_name" TEXT NOT NULL,
    "patient_age" INTEGER,
    "patient_address" TEXT NOT NULL,
    "patient_phone" TEXT,
    "prescriber_name" TEXT NOT NULL,
    "prescriber_reg_no" TEXT NOT NULL,
    "rx_date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_schedule_register_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_schedule_register_schedule_chk" CHECK ("schedule" IN ('H1', 'NARCOTIC')),
    CONSTRAINT "pharmacy_schedule_register_text_chk" CHECK (
      char_length(btrim("patient_name")) BETWEEN 1 AND 120 AND char_length(btrim("patient_address")) BETWEEN 1 AND 250
      AND char_length(btrim("prescriber_name")) BETWEEN 1 AND 120 AND char_length(btrim("prescriber_reg_no")) BETWEEN 1 AND 60
      AND ("patient_phone" IS NULL OR char_length("patient_phone") <= 20)),
    CONSTRAINT "pharmacy_schedule_register_age_chk" CHECK ("patient_age" IS NULL OR "patient_age" BETWEEN 0 AND 130)
);
CREATE UNIQUE INDEX "pharmacy_schedule_register_tenant_id_id_key" ON "pharmacy_schedule_register"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_schedule_register_line_key" ON "pharmacy_schedule_register"("tenant_id", "sale_line_id");
CREATE INDEX "pharmacy_schedule_register_branch_idx" ON "pharmacy_schedule_register"("tenant_id", "branch_id", "created_at" DESC);

-- foreign keys
ALTER TABLE "pharmacy_customers"
  ADD CONSTRAINT "pharmacy_customers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_customers_patient_fkey" FOREIGN KEY ("tenant_id", "patient_id") REFERENCES "patients"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_customers_staff_fkey" FOREIGN KEY ("tenant_id", "staff_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_customers_created_by_fkey" FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_sales"
  ADD CONSTRAINT "pharmacy_sales_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_sales_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_sales_profile_fkey" FOREIGN KEY ("tenant_id", "profile_id") REFERENCES "pharmacy_business_profiles"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_sales_customer_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "pharmacy_customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_sales_patient_fkey" FOREIGN KEY ("tenant_id", "patient_id") REFERENCES "patients"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_sales_billed_by_fkey" FOREIGN KEY ("tenant_id", "billed_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_sale_lines"
  ADD CONSTRAINT "pharmacy_sale_lines_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_sale_lines_sale_fkey" FOREIGN KEY ("tenant_id", "sale_id") REFERENCES "pharmacy_sales"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_sale_lines_medicine_fkey" FOREIGN KEY ("tenant_id", "medicine_id") REFERENCES "medicines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_sale_lines_batch_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "pharmacy_stock_batches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_sale_payments"
  ADD CONSTRAINT "pharmacy_sale_payments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_sale_payments_sale_fkey" FOREIGN KEY ("tenant_id", "sale_id", "branch_id") REFERENCES "pharmacy_sales"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_sale_payments_mode_fkey" FOREIGN KEY ("tenant_id", "payment_mode_id") REFERENCES "payment_modes"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_sale_payments_received_by_fkey" FOREIGN KEY ("tenant_id", "received_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_ledger_entries"
  ADD CONSTRAINT "pharmacy_ledger_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_ledger_entries_sale_fkey" FOREIGN KEY ("tenant_id", "sale_id", "branch_id") REFERENCES "pharmacy_sales"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_ledger_entries_payment_fkey" FOREIGN KEY ("tenant_id", "payment_id") REFERENCES "pharmacy_sale_payments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_schedule_register"
  ADD CONSTRAINT "pharmacy_schedule_register_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_schedule_register_line_fkey" FOREIGN KEY ("tenant_id", "sale_line_id") REFERENCES "pharmacy_sale_lines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_schedule_register_sale_fkey" FOREIGN KEY ("tenant_id", "sale_id", "branch_id") REFERENCES "pharmacy_sales"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- row level security
ALTER TABLE "pharmacy_customers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_customers" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_sales" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_sales" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_sale_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_sale_lines" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_sale_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_sale_payments" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_ledger_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_ledger_entries" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_schedule_register" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_schedule_register" FORCE ROW LEVEL SECURITY;

CREATE POLICY pharmacy_customers_app_all ON pharmacy_customers FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_sales_app_all ON pharmacy_sales FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_sale_lines_app_all ON pharmacy_sale_lines FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_sale_payments_app_all ON pharmacy_sale_payments FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_ledger_entries_app_all ON pharmacy_ledger_entries FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_schedule_register_app_all ON pharmacy_schedule_register FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

-- grants
GRANT SELECT, INSERT ON TABLE pharmacy_customers, pharmacy_sales, pharmacy_sale_lines, pharmacy_sale_payments,
  pharmacy_schedule_register TO hospigo_app;
GRANT UPDATE ("name", "phone", "ipd_ref", "credit_allowed", "credit_limit_paise", "active")
  ON TABLE pharmacy_customers TO hospigo_app;
-- paid, refunded, reversed and status are moved by the ledger trigger (a guard refuses any other change)
GRANT UPDATE ("paid_paise", "refunded_paise", "reversed_paise", "payment_status") ON TABLE pharmacy_sales TO hospigo_app;
GRANT SELECT ON TABLE pharmacy_ledger_entries TO hospigo_app;
GRANT ALL ON TABLE pharmacy_customers, pharmacy_sales, pharmacy_sale_lines, pharmacy_sale_payments,
  pharmacy_ledger_entries, pharmacy_schedule_register TO hospigo_owner;

-- ---------------------------------------------------------------------------------------------
-- Append-only and delete/truncate protection (reuses pharmacy_refuse_row_change / _truncate from the OPD masters)
-- ---------------------------------------------------------------------------------------------
CREATE TRIGGER pharmacy_sale_lines_refuse_update BEFORE UPDATE ON pharmacy_sale_lines FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_sale_lines_refuse_delete BEFORE DELETE ON pharmacy_sale_lines FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_sale_lines_refuse_truncate BEFORE TRUNCATE ON pharmacy_sale_lines FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();
CREATE TRIGGER pharmacy_sale_payments_refuse_update BEFORE UPDATE ON pharmacy_sale_payments FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_sale_payments_refuse_delete BEFORE DELETE ON pharmacy_sale_payments FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_sale_payments_refuse_truncate BEFORE TRUNCATE ON pharmacy_sale_payments FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();
CREATE TRIGGER pharmacy_ledger_entries_refuse_update BEFORE UPDATE ON pharmacy_ledger_entries FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_ledger_entries_refuse_delete BEFORE DELETE ON pharmacy_ledger_entries FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_ledger_entries_refuse_truncate BEFORE TRUNCATE ON pharmacy_ledger_entries FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();
CREATE TRIGGER pharmacy_schedule_register_refuse_update BEFORE UPDATE ON pharmacy_schedule_register FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_schedule_register_refuse_delete BEFORE DELETE ON pharmacy_schedule_register FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_schedule_register_refuse_truncate BEFORE TRUNCATE ON pharmacy_schedule_register FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();
CREATE TRIGGER pharmacy_sales_refuse_delete BEFORE DELETE ON pharmacy_sales FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_sales_refuse_truncate BEFORE TRUNCATE ON pharmacy_sales FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();
CREATE TRIGGER pharmacy_customers_refuse_delete BEFORE DELETE ON pharmacy_customers FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_customers_refuse_truncate BEFORE TRUNCATE ON pharmacy_customers FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();

-- ---------------------------------------------------------------------------------------------
-- Sales: created unpaid (settled when the total is zero); only the ledger moves the paid columns
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pharmacy_sales_before_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  -- Nothing the caller sends for these columns is trusted.
  NEW.paid_paise := 0;
  NEW.refunded_paise := 0;
  NEW.reversed_paise := 0;
  NEW.payment_status := CASE WHEN NEW.total_paise = 0 THEN 'PAID' ELSE 'UNPAID' END;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_sales_before_insert BEFORE INSERT ON pharmacy_sales
  FOR EACH ROW EXECUTE FUNCTION pharmacy_sales_before_insert();

CREATE OR REPLACE FUNCTION pharmacy_sales_guard_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF (to_jsonb(NEW) - 'paid_paise' - 'refunded_paise' - 'reversed_paise' - 'payment_status')
     IS DISTINCT FROM
     (to_jsonb(OLD) - 'paid_paise' - 'refunded_paise' - 'reversed_paise' - 'payment_status') THEN
    RAISE EXCEPTION 'a pharmacy sale is immutable' USING ERRCODE = '23514';
  END IF;
  IF (NEW.paid_paise, NEW.refunded_paise, NEW.reversed_paise, NEW.payment_status)
     IS DISTINCT FROM (OLD.paid_paise, OLD.refunded_paise, OLD.reversed_paise, OLD.payment_status)
     AND coalesce(current_setting('hospigo.ledger_update', true), '') <> 'on' THEN
    RAISE EXCEPTION 'paid amounts of a pharmacy sale are maintained by the ledger only' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_sales_guard_update BEFORE UPDATE ON pharmacy_sales
  FOR EACH ROW EXECUTE FUNCTION pharmacy_sales_guard_update();

-- Every sale with a total writes its CHARGE ledger row (a zero sale moves no money: no row).
CREATE OR REPLACE FUNCTION pharmacy_sales_after_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  IF NEW.total_paise > 0 THEN
    INSERT INTO pharmacy_ledger_entries (id, tenant_id, sale_id, branch_id, entry_type, amount_paise)
    VALUES (gen_random_uuid()::text, NEW.tenant_id, NEW.id, NEW.branch_id, 'CHARGE', NEW.total_paise);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_sales_after_insert AFTER INSERT ON pharmacy_sales
  FOR EACH ROW EXECUTE FUNCTION pharmacy_sales_after_insert();

-- ---------------------------------------------------------------------------------------------
-- Payments: lock the sale, refuse overpay / missing reference / inactive mode, write the ledger
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pharmacy_payments_before_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  s record;
  m record;
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  SELECT total_paise, paid_paise, refunded_paise, reversed_paise, branch_id INTO s
    FROM pharmacy_sales WHERE tenant_id = NEW.tenant_id AND id = NEW.sale_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'sale not found' USING ERRCODE = '23503';
  END IF;
  IF NEW.branch_id <> s.branch_id THEN
    RAISE EXCEPTION 'payment branch must be the sale branch' USING ERRCODE = '23514';
  END IF;
  -- what is still owed: the charge less what was reversed, less what was paid and not refunded
  IF NEW.amount_paise > (s.total_paise - s.reversed_paise) - (s.paid_paise - s.refunded_paise) THEN
    RAISE EXCEPTION 'payment exceeds the amount due' USING ERRCODE = '23514';
  END IF;
  SELECT requires_reference, active INTO m
    FROM payment_modes WHERE tenant_id = NEW.tenant_id AND id = NEW.payment_mode_id;
  IF NOT FOUND OR NOT m.active THEN
    RAISE EXCEPTION 'payment mode is not available' USING ERRCODE = '23514';
  END IF;
  IF m.requires_reference AND length(btrim(coalesce(NEW.reference_no, ''))) = 0 THEN
    RAISE EXCEPTION 'a reference number is required for this payment mode' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_payments_before_insert BEFORE INSERT ON pharmacy_sale_payments
  FOR EACH ROW EXECUTE FUNCTION pharmacy_payments_before_insert();

CREATE OR REPLACE FUNCTION pharmacy_payments_after_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  INSERT INTO pharmacy_ledger_entries (id, tenant_id, sale_id, branch_id, entry_type, amount_paise, payment_id)
  VALUES (gen_random_uuid()::text, NEW.tenant_id, NEW.sale_id, NEW.branch_id, 'PAYMENT', NEW.amount_paise, NEW.id);
  RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_payments_after_insert AFTER INSERT ON pharmacy_sale_payments
  FOR EACH ROW EXECUTE FUNCTION pharmacy_payments_after_insert();

-- ---------------------------------------------------------------------------------------------
-- Ledger -> sale: paid / refunded / reversed / status are RECALCULATED from the ledger (never incremented)
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pharmacy_ledger_after_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  PERFORM 1 FROM pharmacy_sales WHERE tenant_id = NEW.tenant_id AND id = NEW.sale_id FOR UPDATE;
  PERFORM set_config('hospigo.ledger_update', 'on', true);
  UPDATE pharmacy_sales b
     SET paid_paise = s.paid,
         refunded_paise = s.refunded,
         reversed_paise = s.reversed,
         payment_status = CASE
           WHEN b.total_paise - s.reversed <= 0 THEN 'PAID'
           WHEN s.paid - s.refunded <= 0 THEN 'UNPAID'
           WHEN s.paid - s.refunded >= b.total_paise - s.reversed THEN 'PAID'
           ELSE 'PART_PAID'
         END
    FROM (
      SELECT coalesce(sum(amount_paise) FILTER (WHERE entry_type = 'PAYMENT'), 0) AS paid,
             coalesce(sum(amount_paise) FILTER (WHERE entry_type = 'REFUND'), 0) AS refunded,
             coalesce(sum(amount_paise) FILTER (WHERE entry_type = 'CHARGE_REVERSAL'), 0) AS reversed
        FROM pharmacy_ledger_entries
       WHERE tenant_id = NEW.tenant_id AND sale_id = NEW.sale_id
    ) s
   WHERE b.tenant_id = NEW.tenant_id AND b.id = NEW.sale_id;
  PERFORM set_config('hospigo.ledger_update', 'off', true);
  RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_ledger_after_insert AFTER INSERT ON pharmacy_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION pharmacy_ledger_after_insert();

-- ---------------------------------------------------------------------------------------------
-- A sale equals its lines (checked at COMMIT, from both sides), and every H1 / X line has its register row
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pharmacy_sale_matches_lines()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  v_sale_id text;
  b record;
  l record;
BEGIN
  IF TG_TABLE_NAME = 'pharmacy_sales' THEN
    v_sale_id := NEW.id;
  ELSE
    v_sale_id := NEW.sale_id;
  END IF;
  SELECT taxable_paise, gst_paise, discount_paise, mrp_total_paise, total_paise, round_off_paise INTO b
    FROM pharmacy_sales WHERE tenant_id = NEW.tenant_id AND id = v_sale_id;
  SELECT count(*) AS n,
         coalesce(sum(line_total_paise::bigint), 0) AS total,
         coalesce(sum(taxable_paise::bigint), 0) AS taxable,
         coalesce(sum(gst_paise::bigint), 0) AS gst,
         coalesce(sum(discount_paise::bigint), 0) AS discount
    INTO l FROM pharmacy_sale_lines WHERE tenant_id = NEW.tenant_id AND sale_id = v_sale_id;
  IF l.n = 0 OR l.taxable <> b.taxable_paise OR l.gst <> b.gst_paise OR l.discount <> b.discount_paise
     OR (l.total + b.round_off_paise) <> b.total_paise THEN
    RAISE EXCEPTION 'sale amounts must equal the sum of its lines' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pharmacy_sale_lines sl
     WHERE sl.tenant_id = NEW.tenant_id AND sl.sale_id = v_sale_id AND sl.schedule IN ('H1', 'NARCOTIC')
       AND NOT EXISTS (SELECT 1 FROM pharmacy_schedule_register r
                        WHERE r.tenant_id = sl.tenant_id AND r.sale_line_id = sl.id)) THEN
    RAISE EXCEPTION 'a Schedule H1 or X line needs its register entry' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER pharmacy_sales_match_lines AFTER INSERT ON pharmacy_sales
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pharmacy_sale_matches_lines();
CREATE CONSTRAINT TRIGGER pharmacy_sale_lines_match_sale AFTER INSERT ON pharmacy_sale_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pharmacy_sale_matches_lines();
