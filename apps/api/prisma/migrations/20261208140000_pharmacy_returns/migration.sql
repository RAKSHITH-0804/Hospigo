-- Pharmacy Part 14: customer returns, credit notes and refunds.
--
-- pharmacy_returns: a return against ONE original bill, with a credit note number, the reason and the value (taxable +
--   GST = total, copied from the original lines in proportion, so what is returned never exceeds what was charged).
--   refund_paise goes back to the customer by mode; due_reduction_paise only lowers what a credit customer still owes.
-- pharmacy_return_lines: which original line, how many single units, where the stock went (RESTOCK back to the same
--   batch, DAMAGED to write-off, EXPIRED: the batch had expired, so it went to write-off automatically).
-- pharmacy_return_refunds: money paid back, per payment mode (a ledger REFUND row is written by trigger).
-- A return writes a CHARGE_REVERSAL ledger row by trigger; the sale's paid, refunded, reversed and status are
-- recalculated from the ledger as before. Nothing here is ever updated or deleted: a mistake in a return is not undone,
-- the bill is simply sold again.
-- pharmacy_settings: return_max_days (NULL = no day limit), return_needs_approval (off: a return by an approver only).
--
-- Grants: hospigo_app SELECT and INSERT only. hospigo_owner ALL. Forced row level security on tenant_id.

ALTER TABLE "pharmacy_settings"
  ADD COLUMN "return_max_days" INTEGER,
  ADD COLUMN "return_needs_approval" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "pharmacy_settings_return_days_chk" CHECK ("return_max_days" IS NULL OR "return_max_days" BETWEEN 1 AND 3650);

CREATE TABLE "pharmacy_returns" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "sale_id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "credit_note_number" TEXT NOT NULL,
    "financial_year" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "total_paise" INTEGER NOT NULL,
    "taxable_paise" INTEGER NOT NULL,
    "gst_paise" INTEGER NOT NULL,
    "refund_paise" INTEGER NOT NULL DEFAULT 0,
    "due_reduction_paise" INTEGER NOT NULL DEFAULT 0,
    "created_by" TEXT NOT NULL,
    "approved_by" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_returns_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_returns_reason_chk" CHECK (char_length(btrim("reason")) BETWEEN 1 AND 200),
    CONSTRAINT "pharmacy_returns_number_chk" CHECK (char_length("credit_note_number") BETWEEN 1 AND 60),
    CONSTRAINT "pharmacy_returns_money_chk" CHECK (
      "total_paise" > 0 AND "taxable_paise" >= 0 AND "gst_paise" >= 0 AND "taxable_paise" + "gst_paise" = "total_paise"
      AND "refund_paise" >= 0 AND "due_reduction_paise" >= 0 AND "refund_paise" + "due_reduction_paise" = "total_paise")
);
CREATE UNIQUE INDEX "pharmacy_returns_tenant_id_id_key" ON "pharmacy_returns"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_returns_number_key" ON "pharmacy_returns"("tenant_id", "profile_id", "credit_note_number");
CREATE UNIQUE INDEX "pharmacy_returns_idempotency_key" ON "pharmacy_returns"("tenant_id", "idempotency_key");
CREATE INDEX "pharmacy_returns_sale_idx" ON "pharmacy_returns"("tenant_id", "sale_id");
CREATE INDEX "pharmacy_returns_branch_date_idx" ON "pharmacy_returns"("tenant_id", "branch_id", "created_at" DESC);

CREATE TABLE "pharmacy_return_lines" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "return_id" TEXT NOT NULL,
    "line_no" INTEGER NOT NULL,
    "sale_line_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "unit_level" TEXT NOT NULL,
    "quantity_entered" INTEGER NOT NULL,
    "quantity_units" INTEGER NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "taxable_paise" INTEGER NOT NULL,
    "gst_paise" INTEGER NOT NULL,
    "disposition" TEXT NOT NULL,
    CONSTRAINT "pharmacy_return_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_return_lines_line_chk" CHECK ("line_no" >= 1),
    CONSTRAINT "pharmacy_return_lines_level_chk" CHECK ("unit_level" IN ('LOOSE', 'STRIP', 'BOX')),
    CONSTRAINT "pharmacy_return_lines_qty_chk" CHECK ("quantity_entered" >= 1 AND "quantity_units" >= "quantity_entered"),
    CONSTRAINT "pharmacy_return_lines_disposition_chk" CHECK ("disposition" IN ('RESTOCK', 'DAMAGED', 'EXPIRED')),
    CONSTRAINT "pharmacy_return_lines_money_chk" CHECK (
      "amount_paise" >= 0 AND "taxable_paise" >= 0 AND "gst_paise" >= 0 AND "taxable_paise" + "gst_paise" = "amount_paise")
);
CREATE UNIQUE INDEX "pharmacy_return_lines_tenant_id_id_key" ON "pharmacy_return_lines"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_return_lines_line_key" ON "pharmacy_return_lines"("tenant_id", "return_id", "line_no");
CREATE INDEX "pharmacy_return_lines_sale_line_idx" ON "pharmacy_return_lines"("tenant_id", "sale_line_id");

CREATE TABLE "pharmacy_return_refunds" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "return_id" TEXT NOT NULL,
    "sale_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "payment_mode_id" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "reference_no" TEXT,
    "paid_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_return_refunds_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_return_refunds_amount_chk" CHECK ("amount_paise" > 0),
    CONSTRAINT "pharmacy_return_refunds_ref_chk" CHECK ("reference_no" IS NULL OR char_length("reference_no") <= 60)
);
CREATE UNIQUE INDEX "pharmacy_return_refunds_tenant_id_id_key" ON "pharmacy_return_refunds"("tenant_id", "id");
CREATE INDEX "pharmacy_return_refunds_return_idx" ON "pharmacy_return_refunds"("tenant_id", "return_id");
CREATE INDEX "pharmacy_return_refunds_branch_idx" ON "pharmacy_return_refunds"("tenant_id", "branch_id", "created_at");

ALTER TABLE "pharmacy_returns"
  ADD CONSTRAINT "pharmacy_returns_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_returns_sale_fkey" FOREIGN KEY ("tenant_id", "sale_id", "branch_id") REFERENCES "pharmacy_sales"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_returns_profile_fkey" FOREIGN KEY ("tenant_id", "profile_id") REFERENCES "pharmacy_business_profiles"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_returns_created_by_fkey" FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_returns_approved_by_fkey" FOREIGN KEY ("tenant_id", "approved_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_return_lines"
  ADD CONSTRAINT "pharmacy_return_lines_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_return_lines_return_fkey" FOREIGN KEY ("tenant_id", "return_id") REFERENCES "pharmacy_returns"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_return_lines_sale_line_fkey" FOREIGN KEY ("tenant_id", "sale_line_id") REFERENCES "pharmacy_sale_lines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_return_lines_batch_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "pharmacy_stock_batches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_return_refunds"
  ADD CONSTRAINT "pharmacy_return_refunds_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_return_refunds_return_fkey" FOREIGN KEY ("tenant_id", "return_id") REFERENCES "pharmacy_returns"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_return_refunds_sale_fkey" FOREIGN KEY ("tenant_id", "sale_id", "branch_id") REFERENCES "pharmacy_sales"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_return_refunds_mode_fkey" FOREIGN KEY ("tenant_id", "payment_mode_id") REFERENCES "payment_modes"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_return_refunds_paid_by_fkey" FOREIGN KEY ("tenant_id", "paid_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_returns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_returns" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_return_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_return_lines" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_return_refunds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_return_refunds" FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_returns_app_all ON pharmacy_returns FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_return_lines_app_all ON pharmacy_return_lines FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_return_refunds_app_all ON pharmacy_return_refunds FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE pharmacy_returns, pharmacy_return_lines, pharmacy_return_refunds TO hospigo_app;
GRANT ALL ON TABLE pharmacy_returns, pharmacy_return_lines, pharmacy_return_refunds TO hospigo_owner;

CREATE TRIGGER pharmacy_returns_refuse_update BEFORE UPDATE ON pharmacy_returns FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_returns_refuse_delete BEFORE DELETE ON pharmacy_returns FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_returns_refuse_truncate BEFORE TRUNCATE ON pharmacy_returns FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();
CREATE TRIGGER pharmacy_return_lines_refuse_update BEFORE UPDATE ON pharmacy_return_lines FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_return_lines_refuse_delete BEFORE DELETE ON pharmacy_return_lines FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_return_lines_refuse_truncate BEFORE TRUNCATE ON pharmacy_return_lines FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();
CREATE TRIGGER pharmacy_return_refunds_refuse_update BEFORE UPDATE ON pharmacy_return_refunds FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_return_refunds_refuse_delete BEFORE DELETE ON pharmacy_return_refunds FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_return_refunds_refuse_truncate BEFORE TRUNCATE ON pharmacy_return_refunds FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();

-- A return: lock the original sale, refuse more than is left of the charge, then write the CHARGE_REVERSAL ledger row.
CREATE OR REPLACE FUNCTION pharmacy_returns_before_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE s record;
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  SELECT total_paise, reversed_paise, branch_id INTO s
    FROM pharmacy_sales WHERE tenant_id = NEW.tenant_id AND id = NEW.sale_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'sale not found' USING ERRCODE = '23503'; END IF;
  IF NEW.total_paise > s.total_paise - s.reversed_paise THEN
    RAISE EXCEPTION 'a return cannot be worth more than what is left of the bill' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_returns_before_insert BEFORE INSERT ON pharmacy_returns
  FOR EACH ROW EXECUTE FUNCTION pharmacy_returns_before_insert();

CREATE OR REPLACE FUNCTION pharmacy_returns_after_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  INSERT INTO pharmacy_ledger_entries (id, tenant_id, sale_id, branch_id, entry_type, amount_paise, ref_type, ref_id)
  VALUES (gen_random_uuid()::text, NEW.tenant_id, NEW.sale_id, NEW.branch_id, 'CHARGE_REVERSAL', NEW.total_paise, 'RETURN', NEW.id);
  RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_returns_after_insert AFTER INSERT ON pharmacy_returns
  FOR EACH ROW EXECUTE FUNCTION pharmacy_returns_after_insert();

-- A return line: never more units than were sold, counting every earlier return of that line.
CREATE OR REPLACE FUNCTION pharmacy_return_lines_before_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  l record;
  r record;
  already bigint;
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  SELECT sale_id, batch_id, quantity_units, line_total_paise INTO l
    FROM pharmacy_sale_lines WHERE tenant_id = NEW.tenant_id AND id = NEW.sale_line_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'sale line not found' USING ERRCODE = '23503'; END IF;
  SELECT sale_id INTO r FROM pharmacy_returns WHERE tenant_id = NEW.tenant_id AND id = NEW.return_id;
  IF r.sale_id IS DISTINCT FROM l.sale_id THEN
    RAISE EXCEPTION 'a return line must belong to the bill that is returned' USING ERRCODE = '23514';
  END IF;
  IF NEW.batch_id <> l.batch_id THEN
    RAISE EXCEPTION 'stock goes back to the batch it came from' USING ERRCODE = '23514';
  END IF;
  SELECT coalesce(sum(quantity_units), 0) INTO already
    FROM pharmacy_return_lines WHERE tenant_id = NEW.tenant_id AND sale_line_id = NEW.sale_line_id;
  IF already + NEW.quantity_units > l.quantity_units THEN
    RAISE EXCEPTION 'more units returned than were sold' USING ERRCODE = '23514';
  END IF;
  IF NEW.amount_paise > l.line_total_paise THEN
    RAISE EXCEPTION 'a return line cannot be worth more than the line' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_return_lines_before_insert BEFORE INSERT ON pharmacy_return_lines
  FOR EACH ROW EXECUTE FUNCTION pharmacy_return_lines_before_insert();

-- A refund: only what the customer has overpaid after the reversal, in an active mode, with a reference when it needs one.
CREATE OR REPLACE FUNCTION pharmacy_return_refunds_before_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  s record;
  m record;
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  SELECT total_paise, paid_paise, refunded_paise, reversed_paise, branch_id INTO s
    FROM pharmacy_sales WHERE tenant_id = NEW.tenant_id AND id = NEW.sale_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'sale not found' USING ERRCODE = '23503'; END IF;
  IF NEW.amount_paise > (s.paid_paise - s.refunded_paise) - (s.total_paise - s.reversed_paise) THEN
    RAISE EXCEPTION 'a refund cannot be more than the customer overpaid' USING ERRCODE = '23514';
  END IF;
  SELECT requires_reference, active INTO m
    FROM payment_modes WHERE tenant_id = NEW.tenant_id AND id = NEW.payment_mode_id;
  IF NOT FOUND OR NOT m.active THEN RAISE EXCEPTION 'payment mode is not available' USING ERRCODE = '23514'; END IF;
  IF m.requires_reference AND length(btrim(coalesce(NEW.reference_no, ''))) = 0 THEN
    RAISE EXCEPTION 'a reference number is required for this payment mode' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_return_refunds_before_insert BEFORE INSERT ON pharmacy_return_refunds
  FOR EACH ROW EXECUTE FUNCTION pharmacy_return_refunds_before_insert();

CREATE OR REPLACE FUNCTION pharmacy_return_refunds_after_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  INSERT INTO pharmacy_ledger_entries (id, tenant_id, sale_id, branch_id, entry_type, amount_paise, ref_type, ref_id)
  VALUES (gen_random_uuid()::text, NEW.tenant_id, NEW.sale_id, NEW.branch_id, 'REFUND', NEW.amount_paise, 'RETURN', NEW.return_id);
  RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_return_refunds_after_insert AFTER INSERT ON pharmacy_return_refunds
  FOR EACH ROW EXECUTE FUNCTION pharmacy_return_refunds_after_insert();

-- A return equals its lines and its refunds (checked at COMMIT, from every side).
CREATE OR REPLACE FUNCTION pharmacy_return_matches_parts()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  v_id text;
  r record;
  l record;
  f record;
BEGIN
  IF TG_TABLE_NAME = 'pharmacy_returns' THEN v_id := NEW.id; ELSE v_id := NEW.return_id; END IF;
  SELECT total_paise, taxable_paise, gst_paise, refund_paise INTO r
    FROM pharmacy_returns WHERE tenant_id = NEW.tenant_id AND id = v_id;
  SELECT count(*) AS n, coalesce(sum(amount_paise::bigint), 0) AS total,
         coalesce(sum(taxable_paise::bigint), 0) AS taxable, coalesce(sum(gst_paise::bigint), 0) AS gst
    INTO l FROM pharmacy_return_lines WHERE tenant_id = NEW.tenant_id AND return_id = v_id;
  SELECT coalesce(sum(amount_paise::bigint), 0) AS total INTO f
    FROM pharmacy_return_refunds WHERE tenant_id = NEW.tenant_id AND return_id = v_id;
  IF l.n = 0 OR l.total <> r.total_paise OR l.taxable <> r.taxable_paise OR l.gst <> r.gst_paise OR f.total <> r.refund_paise THEN
    RAISE EXCEPTION 'return amounts must equal the sum of its lines and refunds' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER pharmacy_returns_match_parts AFTER INSERT ON pharmacy_returns
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pharmacy_return_matches_parts();
CREATE CONSTRAINT TRIGGER pharmacy_return_lines_match_return AFTER INSERT ON pharmacy_return_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pharmacy_return_matches_parts();
CREATE CONSTRAINT TRIGGER pharmacy_return_refunds_match_return AFTER INSERT ON pharmacy_return_refunds
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pharmacy_return_matches_parts();
