-- Pharmacy P1b: purchase orders (create, send, receive against the order with partial deliveries).
--
-- pharmacy_purchase_orders: one row per order to a supplier, for one branch. DRAFT (can be edited) -> SENT (or
--   PENDING_APPROVAL first when the hospital setting asks for approval) -> PART_RECEIVED -> RECEIVED, or CANCELLED. The
--   status moves only along those paths (trigger). An order is edited only while DRAFT.
-- pharmacy_purchase_order_lines: what was ordered, per medicine (entered unit and quantity, the quantity in single units,
--   an optional expected price). A line is removed by a flag (no delete); lines change only while the order is DRAFT.
-- pharmacy_po_receipt_lines: the link from an order line to the goods receipt line that delivered it (the goods receipt
--   tables are not changed). A line can never receive more than was ordered (trigger, with a row lock).
-- pharmacy_po_counters: the last order number used per hospital and financial year (the number format is a setting).
-- pharmacy_settings gets two columns: po_requires_approval (default off) and po_number_format (default PO/{FY}/{SEQ}).
--
-- Grants: hospigo_app gets SELECT and INSERT and UPDATE of the named columns only; never DELETE. hospigo_owner gets ALL.
-- hospigo_hq, hospigo_patient and hospigo_security get nothing. Forced row level security on tenant_id.

ALTER TABLE "pharmacy_settings"
  ADD COLUMN "po_requires_approval" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "po_number_format" TEXT NOT NULL DEFAULT 'PO/{FY}/{SEQ}',
  ADD CONSTRAINT "pharmacy_settings_po_number_format_chk" CHECK (
    char_length("po_number_format") BETWEEN 5 AND 40
    AND "po_number_format" ~ '^[A-Za-z0-9/_.{}:-]+$'
    AND "po_number_format" ~ '\{SEQ(:[1-8])?\}'
  );

CREATE TABLE "pharmacy_purchase_orders" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "financial_year" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "expected_date" DATE,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by" TEXT,
    "approved_at" TIMESTAMPTZ(3),
    "sent_by" TEXT,
    "sent_at" TIMESTAMPTZ(3),
    "cancelled_by" TEXT,
    "cancelled_at" TIMESTAMPTZ(3),
    CONSTRAINT "pharmacy_purchase_orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_purchase_orders_status_chk"
      CHECK ("status" IN ('DRAFT', 'PENDING_APPROVAL', 'SENT', 'PART_RECEIVED', 'RECEIVED', 'CANCELLED')),
    CONSTRAINT "pharmacy_purchase_orders_number_chk" CHECK (char_length("number") BETWEEN 1 AND 60),
    CONSTRAINT "pharmacy_purchase_orders_note_chk" CHECK ("note" IS NULL OR char_length("note") <= 300),
    -- who sent it and when come together; an order that is out (or was, before it was cancelled) has them
    CONSTRAINT "pharmacy_purchase_orders_sent_chk"
      CHECK (("sent_by" IS NULL) = ("sent_at" IS NULL)
             AND ("status" NOT IN ('SENT', 'PART_RECEIVED', 'RECEIVED') OR "sent_by" IS NOT NULL)),
    CONSTRAINT "pharmacy_purchase_orders_cancelled_chk"
      CHECK (("status" = 'CANCELLED') = ("cancelled_by" IS NOT NULL AND "cancelled_at" IS NOT NULL))
);

CREATE UNIQUE INDEX "pharmacy_purchase_orders_tenant_id_id_key" ON "pharmacy_purchase_orders"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_purchase_orders_number_key" ON "pharmacy_purchase_orders"("tenant_id", "number");
CREATE INDEX "pharmacy_purchase_orders_branch_idx"
  ON "pharmacy_purchase_orders"("tenant_id", "branch_id", "created_at" DESC);
CREATE INDEX "pharmacy_purchase_orders_supplier_idx" ON "pharmacy_purchase_orders"("tenant_id", "supplier_id");

CREATE TABLE "pharmacy_purchase_order_lines" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "po_id" TEXT NOT NULL,
    "line_no" INTEGER NOT NULL,
    "medicine_id" TEXT NOT NULL,
    "entered_unit" TEXT NOT NULL,
    "entered_quantity" INTEGER NOT NULL,
    "ordered_units" INTEGER NOT NULL,
    "expected_price_paise" INTEGER,
    "removed" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "pharmacy_purchase_order_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_purchase_order_lines_line_chk" CHECK ("line_no" >= 1),
    CONSTRAINT "pharmacy_purchase_order_lines_unit_chk" CHECK ("entered_unit" IN ('BOX', 'PACK', 'UNIT')),
    CONSTRAINT "pharmacy_purchase_order_lines_qty_chk"
      CHECK ("entered_quantity" >= 1 AND "ordered_units" >= "entered_quantity" AND "ordered_units" <= 1000000),
    CONSTRAINT "pharmacy_purchase_order_lines_price_chk"
      CHECK ("expected_price_paise" IS NULL OR "expected_price_paise" >= 0)
);

CREATE UNIQUE INDEX "pharmacy_purchase_order_lines_tenant_id_id_key" ON "pharmacy_purchase_order_lines"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_purchase_order_lines_line_key"
  ON "pharmacy_purchase_order_lines"("tenant_id", "po_id", "line_no");
-- a medicine is on an order once (a removed line does not count)
CREATE UNIQUE INDEX "pharmacy_purchase_order_lines_medicine_key"
  ON "pharmacy_purchase_order_lines"("tenant_id", "po_id", "medicine_id") WHERE NOT "removed";

CREATE TABLE "pharmacy_po_receipt_lines" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "po_line_id" TEXT NOT NULL,
    "receipt_line_id" TEXT NOT NULL,
    "quantity_units" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_po_receipt_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_po_receipt_lines_qty_chk" CHECK ("quantity_units" >= 1)
);

CREATE UNIQUE INDEX "pharmacy_po_receipt_lines_tenant_id_id_key" ON "pharmacy_po_receipt_lines"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_po_receipt_lines_receipt_key" ON "pharmacy_po_receipt_lines"("tenant_id", "receipt_line_id");
CREATE INDEX "pharmacy_po_receipt_lines_po_line_idx" ON "pharmacy_po_receipt_lines"("tenant_id", "po_line_id");

CREATE TABLE "pharmacy_po_counters" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "financial_year" INTEGER NOT NULL,
    "last_number" INTEGER NOT NULL,
    CONSTRAINT "pharmacy_po_counters_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_po_counters_number_chk" CHECK ("last_number" >= 1)
);

CREATE UNIQUE INDEX "pharmacy_po_counters_tenant_id_id_key" ON "pharmacy_po_counters"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_po_counters_year_key" ON "pharmacy_po_counters"("tenant_id", "financial_year");

ALTER TABLE "pharmacy_purchase_orders"
  ADD CONSTRAINT "pharmacy_purchase_orders_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_purchase_orders_branch_fkey"
    FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_purchase_orders_supplier_fkey"
    FOREIGN KEY ("tenant_id", "supplier_id") REFERENCES "pharmacy_suppliers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_purchase_orders_created_by_fkey"
    FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_purchase_orders_approved_by_fkey"
    FOREIGN KEY ("tenant_id", "approved_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_purchase_orders_sent_by_fkey"
    FOREIGN KEY ("tenant_id", "sent_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_purchase_orders_cancelled_by_fkey"
    FOREIGN KEY ("tenant_id", "cancelled_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_purchase_order_lines"
  ADD CONSTRAINT "pharmacy_purchase_order_lines_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_purchase_order_lines_po_fkey"
    FOREIGN KEY ("tenant_id", "po_id") REFERENCES "pharmacy_purchase_orders"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_purchase_order_lines_medicine_fkey"
    FOREIGN KEY ("tenant_id", "medicine_id") REFERENCES "medicines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_po_receipt_lines"
  ADD CONSTRAINT "pharmacy_po_receipt_lines_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_po_receipt_lines_po_line_fkey"
    FOREIGN KEY ("tenant_id", "po_line_id") REFERENCES "pharmacy_purchase_order_lines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_po_receipt_lines_receipt_line_fkey"
    FOREIGN KEY ("tenant_id", "receipt_line_id") REFERENCES "pharmacy_goods_receipt_lines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_po_counters"
  ADD CONSTRAINT "pharmacy_po_counters_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The status of an order moves only along the allowed paths; a finished order (RECEIVED, CANCELLED) never changes;
-- the order is edited only while it is a DRAFT; nothing is cancelled once something was received against it.
CREATE FUNCTION pharmacy_purchase_orders_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.branch_id <> OLD.branch_id
     OR NEW.number <> OLD.number OR NEW.financial_year <> OLD.financial_year
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'pharmacy_purchase_orders: identity, number and creator never change' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('RECEIVED', 'CANCELLED') THEN
    RAISE EXCEPTION 'pharmacy_purchase_orders: a finished order does not change' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = OLD.status THEN
    IF OLD.status <> 'DRAFT' AND (NEW.note IS DISTINCT FROM OLD.note OR NEW.expected_date IS DISTINCT FROM OLD.expected_date
                                  OR NEW.supplier_id <> OLD.supplier_id) THEN
      RAISE EXCEPTION 'pharmacy_purchase_orders: only a draft order is edited' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT (
       (OLD.status = 'DRAFT' AND NEW.status IN ('PENDING_APPROVAL', 'SENT', 'CANCELLED'))
    OR (OLD.status = 'PENDING_APPROVAL' AND NEW.status IN ('DRAFT', 'SENT', 'CANCELLED'))
    OR (OLD.status = 'SENT' AND NEW.status IN ('PART_RECEIVED', 'RECEIVED', 'CANCELLED'))
    OR (OLD.status = 'PART_RECEIVED' AND NEW.status = 'RECEIVED')
  ) THEN
    RAISE EXCEPTION 'pharmacy_purchase_orders: status cannot move from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'CANCELLED' AND EXISTS (
       SELECT 1 FROM pharmacy_po_receipt_lines r
         JOIN pharmacy_purchase_order_lines l ON l.tenant_id = r.tenant_id AND l.id = r.po_line_id
        WHERE l.tenant_id = OLD.tenant_id AND l.po_id = OLD.id) THEN
    RAISE EXCEPTION 'pharmacy_purchase_orders: an order with goods received cannot be cancelled' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.supplier_id <> OLD.supplier_id OR NEW.note IS DISTINCT FROM OLD.note OR NEW.expected_date IS DISTINCT FROM OLD.expected_date THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'pharmacy_purchase_orders: only a draft order is edited' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pharmacy_purchase_orders_bu BEFORE UPDATE ON "pharmacy_purchase_orders"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_purchase_orders_guard();

-- Lines are added and changed only while the order is a DRAFT; a line keeps its place and order.
CREATE FUNCTION pharmacy_purchase_order_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status TEXT;
BEGIN
  SELECT status INTO parent_status FROM pharmacy_purchase_orders WHERE tenant_id = NEW.tenant_id AND id = NEW.po_id;
  IF parent_status IS DISTINCT FROM 'DRAFT' THEN
    RAISE EXCEPTION 'pharmacy_purchase_order_lines: lines change only while the order is a draft' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.po_id <> OLD.po_id OR NEW.line_no <> OLD.line_no) THEN
    RAISE EXCEPTION 'pharmacy_purchase_order_lines: a line keeps its order and number' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pharmacy_purchase_order_lines_biu BEFORE INSERT OR UPDATE ON "pharmacy_purchase_order_lines"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_purchase_order_lines_guard();

-- A line never receives more than was ordered. The order line is locked first, so two receipts at the same moment
-- cannot both pass. The receipt must be for the same medicine as the order line.
CREATE FUNCTION pharmacy_po_receipt_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ordered INTEGER; already INTEGER; line_medicine TEXT; receipt_medicine TEXT; is_removed BOOLEAN;
BEGIN
  SELECT ordered_units, medicine_id, removed INTO ordered, line_medicine, is_removed
    FROM pharmacy_purchase_order_lines WHERE tenant_id = NEW.tenant_id AND id = NEW.po_line_id FOR UPDATE;
  IF ordered IS NULL OR is_removed THEN
    RAISE EXCEPTION 'pharmacy_po_receipt_lines: the order line does not exist' USING ERRCODE = 'check_violation';
  END IF;
  SELECT medicine_id INTO receipt_medicine FROM pharmacy_goods_receipt_lines
   WHERE tenant_id = NEW.tenant_id AND id = NEW.receipt_line_id;
  IF receipt_medicine IS DISTINCT FROM line_medicine THEN
    RAISE EXCEPTION 'pharmacy_po_receipt_lines: the receipt line is for another medicine' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum(quantity_units), 0) INTO already FROM pharmacy_po_receipt_lines
   WHERE tenant_id = NEW.tenant_id AND po_line_id = NEW.po_line_id;
  IF already + NEW.quantity_units > ordered THEN
    RAISE EXCEPTION 'pharmacy_po_receipt_lines: more than was ordered' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pharmacy_po_receipt_lines_bi BEFORE INSERT ON "pharmacy_po_receipt_lines"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_po_receipt_lines_guard();

ALTER TABLE "pharmacy_purchase_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_purchase_orders" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_purchase_order_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_purchase_order_lines" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_po_receipt_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_po_receipt_lines" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_po_counters" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_po_counters" FORCE ROW LEVEL SECURITY;

CREATE POLICY pharmacy_purchase_orders_app_all ON pharmacy_purchase_orders
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_purchase_order_lines_app_all ON pharmacy_purchase_order_lines
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_po_receipt_lines_app_all ON pharmacy_po_receipt_lines
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_po_counters_app_all ON pharmacy_po_counters
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT ON TABLE
  pharmacy_purchase_orders, pharmacy_purchase_order_lines, pharmacy_po_receipt_lines, pharmacy_po_counters
  TO hospigo_app;
GRANT UPDATE ("supplier_id", "status", "note", "expected_date", "approved_by", "approved_at", "sent_by", "sent_at",
              "cancelled_by", "cancelled_at")
  ON TABLE pharmacy_purchase_orders TO hospigo_app;
GRANT UPDATE ("medicine_id", "entered_unit", "entered_quantity", "ordered_units", "expected_price_paise", "removed")
  ON TABLE pharmacy_purchase_order_lines TO hospigo_app;
GRANT UPDATE ("last_number") ON TABLE pharmacy_po_counters TO hospigo_app;
GRANT ALL ON TABLE
  pharmacy_purchase_orders, pharmacy_purchase_order_lines, pharmacy_po_receipt_lines, pharmacy_po_counters
  TO hospigo_owner;
