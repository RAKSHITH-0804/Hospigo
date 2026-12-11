-- Pharmacy Part 15: cash closing per counter and user.
--
-- pharmacy_counters: the billing counters of a branch (a name). Switched off, never deleted.
-- pharmacy_shifts: a user works a counter from open to close. One open shift per counter and one per user. A closed
--   shift never changes. The opening float is recorded; the counted amounts at closing are what was collected in the
--   shift by mode (the float is not part of them).
-- pharmacy_shift_counts: at closing, per payment mode: what the system expected (payments taken less refunds paid in
--   the shift), what was counted, the difference. Written once, with the close.
-- pharmacy_sales, pharmacy_sale_payments and pharmacy_return_refunds get shift_id (NULL when no shift was open and the
--   hospital does not require one). A payment or refund can only join an OPEN shift of the same branch and the same user.
-- pharmacy_settings.require_open_shift: sell, take dues and refund only inside an open shift (off by default).
--
-- Grants: hospigo_app SELECT and INSERT, and UPDATE of the closing columns of a shift and of a counter's name and
-- on/off; never DELETE. Forced row level security.

ALTER TABLE "pharmacy_settings" ADD COLUMN "require_open_shift" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "pharmacy_counters" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_counters_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_counters_name_chk" CHECK (char_length(btrim("name")) BETWEEN 1 AND 40)
);
CREATE UNIQUE INDEX "pharmacy_counters_tenant_id_id_key" ON "pharmacy_counters"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_counters_tenant_id_id_branch_key" ON "pharmacy_counters"("tenant_id", "id", "branch_id");
CREATE UNIQUE INDEX "pharmacy_counters_name_key" ON "pharmacy_counters"("tenant_id", "branch_id", lower("name"));

CREATE TABLE "pharmacy_shifts" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "counter_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "opening_float_paise" INTEGER NOT NULL DEFAULT 0,
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(3),
    "closed_by" TEXT,
    "difference_reason" TEXT,
    CONSTRAINT "pharmacy_shifts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_shifts_status_chk" CHECK ("status" IN ('OPEN', 'CLOSED')),
    CONSTRAINT "pharmacy_shifts_float_chk" CHECK ("opening_float_paise" >= 0),
    CONSTRAINT "pharmacy_shifts_closed_chk" CHECK (
      ("status" = 'CLOSED') = ("closed_at" IS NOT NULL AND "closed_by" IS NOT NULL)),
    CONSTRAINT "pharmacy_shifts_reason_chk" CHECK ("difference_reason" IS NULL OR char_length(btrim("difference_reason")) BETWEEN 1 AND 300)
);
CREATE UNIQUE INDEX "pharmacy_shifts_tenant_id_id_key" ON "pharmacy_shifts"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_shifts_tenant_id_id_branch_key" ON "pharmacy_shifts"("tenant_id", "id", "branch_id");
CREATE UNIQUE INDEX "pharmacy_shifts_one_open_per_counter" ON "pharmacy_shifts"("tenant_id", "counter_id") WHERE "status" = 'OPEN';
CREATE UNIQUE INDEX "pharmacy_shifts_one_open_per_user" ON "pharmacy_shifts"("tenant_id", "user_id") WHERE "status" = 'OPEN';
CREATE INDEX "pharmacy_shifts_branch_idx" ON "pharmacy_shifts"("tenant_id", "branch_id", "opened_at" DESC);

CREATE TABLE "pharmacy_shift_counts" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "shift_id" TEXT NOT NULL,
    "payment_mode_id" TEXT NOT NULL,
    "expected_paise" INTEGER NOT NULL,
    "counted_paise" INTEGER NOT NULL,
    "difference_paise" INTEGER NOT NULL,
    CONSTRAINT "pharmacy_shift_counts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_shift_counts_counted_chk" CHECK ("counted_paise" >= 0),
    CONSTRAINT "pharmacy_shift_counts_diff_chk" CHECK ("difference_paise" = "counted_paise" - "expected_paise")
);
CREATE UNIQUE INDEX "pharmacy_shift_counts_tenant_id_id_key" ON "pharmacy_shift_counts"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_shift_counts_mode_key" ON "pharmacy_shift_counts"("tenant_id", "shift_id", "payment_mode_id");

ALTER TABLE "pharmacy_sales" ADD COLUMN "shift_id" TEXT;
ALTER TABLE "pharmacy_sale_payments" ADD COLUMN "shift_id" TEXT;
ALTER TABLE "pharmacy_return_refunds" ADD COLUMN "shift_id" TEXT;
CREATE INDEX "pharmacy_sale_payments_shift_idx" ON "pharmacy_sale_payments"("tenant_id", "shift_id") WHERE "shift_id" IS NOT NULL;
CREATE INDEX "pharmacy_return_refunds_shift_idx" ON "pharmacy_return_refunds"("tenant_id", "shift_id") WHERE "shift_id" IS NOT NULL;

ALTER TABLE "pharmacy_counters"
  ADD CONSTRAINT "pharmacy_counters_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_counters_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_shifts"
  ADD CONSTRAINT "pharmacy_shifts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_shifts_counter_fkey" FOREIGN KEY ("tenant_id", "counter_id", "branch_id") REFERENCES "pharmacy_counters"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_shifts_user_fkey" FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_shifts_closed_by_fkey" FOREIGN KEY ("tenant_id", "closed_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_shift_counts"
  ADD CONSTRAINT "pharmacy_shift_counts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_shift_counts_shift_fkey" FOREIGN KEY ("tenant_id", "shift_id") REFERENCES "pharmacy_shifts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_shift_counts_mode_fkey" FOREIGN KEY ("tenant_id", "payment_mode_id") REFERENCES "payment_modes"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_sales"
  ADD CONSTRAINT "pharmacy_sales_shift_fkey" FOREIGN KEY ("tenant_id", "shift_id", "branch_id") REFERENCES "pharmacy_shifts"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_sale_payments"
  ADD CONSTRAINT "pharmacy_sale_payments_shift_fkey" FOREIGN KEY ("tenant_id", "shift_id", "branch_id") REFERENCES "pharmacy_shifts"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_return_refunds"
  ADD CONSTRAINT "pharmacy_return_refunds_shift_fkey" FOREIGN KEY ("tenant_id", "shift_id", "branch_id") REFERENCES "pharmacy_shifts"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_counters" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_counters" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_shifts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_shifts" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_shift_counts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_shift_counts" FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_counters_app_all ON pharmacy_counters FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_shifts_app_all ON pharmacy_shifts FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_shift_counts_app_all ON pharmacy_shift_counts FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE pharmacy_counters, pharmacy_shifts, pharmacy_shift_counts TO hospigo_app;
GRANT UPDATE ("name", "active") ON TABLE pharmacy_counters TO hospigo_app;
GRANT UPDATE ("status", "closed_at", "closed_by", "difference_reason") ON TABLE pharmacy_shifts TO hospigo_app;
GRANT ALL ON TABLE pharmacy_counters, pharmacy_shifts, pharmacy_shift_counts TO hospigo_owner;

CREATE TRIGGER pharmacy_counters_refuse_delete BEFORE DELETE ON pharmacy_counters FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_counters_refuse_truncate BEFORE TRUNCATE ON pharmacy_counters FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();
CREATE TRIGGER pharmacy_shifts_refuse_delete BEFORE DELETE ON pharmacy_shifts FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_shifts_refuse_truncate BEFORE TRUNCATE ON pharmacy_shifts FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();
CREATE TRIGGER pharmacy_shift_counts_refuse_update BEFORE UPDATE ON pharmacy_shift_counts FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_shift_counts_refuse_delete BEFORE DELETE ON pharmacy_shift_counts FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_shift_counts_refuse_truncate BEFORE TRUNCATE ON pharmacy_shift_counts FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();

-- A shift only ever moves OPEN -> CLOSED; what it was opened with never changes; a closed shift never changes.
CREATE OR REPLACE FUNCTION pharmacy_shifts_guard_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF OLD.status = 'CLOSED' THEN
    RAISE EXCEPTION 'a closed shift does not change' USING ERRCODE = '23514';
  END IF;
  IF (NEW.id, NEW.tenant_id, NEW.branch_id, NEW.counter_id, NEW.user_id, NEW.opening_float_paise, NEW.opened_at)
     IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.branch_id, OLD.counter_id, OLD.user_id, OLD.opening_float_paise, OLD.opened_at) THEN
    RAISE EXCEPTION 'how a shift was opened never changes' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_shifts_guard_update BEFORE UPDATE ON pharmacy_shifts
  FOR EACH ROW EXECUTE FUNCTION pharmacy_shifts_guard_update();

-- A payment or refund joins an OPEN shift of its own branch and of the same user; the shared lock makes a close wait
-- for in-flight payments (and a payment wait for a close), so the expected amounts are never missed.
CREATE OR REPLACE FUNCTION pharmacy_money_joins_open_shift()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  sh record;
  v_user text;
BEGIN
  IF NEW.shift_id IS NULL THEN RETURN NEW; END IF;
  PERFORM opd_assert_tenant(NEW.tenant_id);
  SELECT status, branch_id, user_id INTO sh
    FROM pharmacy_shifts WHERE tenant_id = NEW.tenant_id AND id = NEW.shift_id FOR SHARE;
  IF NOT FOUND OR sh.status <> 'OPEN' OR sh.branch_id <> NEW.branch_id THEN
    RAISE EXCEPTION 'money can only be taken in an open shift of this branch' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME = 'pharmacy_sale_payments' THEN v_user := NEW.received_by; ELSE v_user := NEW.paid_by; END IF;
  IF sh.user_id <> v_user THEN
    RAISE EXCEPTION 'money can only be taken in the shift of the same person' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_sale_payments_shift BEFORE INSERT ON pharmacy_sale_payments
  FOR EACH ROW EXECUTE FUNCTION pharmacy_money_joins_open_shift();
CREATE TRIGGER pharmacy_return_refunds_shift BEFORE INSERT ON pharmacy_return_refunds
  FOR EACH ROW EXECUTE FUNCTION pharmacy_money_joins_open_shift();
