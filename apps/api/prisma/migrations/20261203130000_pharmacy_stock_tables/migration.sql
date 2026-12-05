-- Pharmacy P1-3, part 1: the stock tables (structure only; the rules and triggers are the next migration).
-- One concern: goods receipts and their lines, stock batches and stock movements, with forced RLS, composite
-- foreign keys, CHECKs, grants, and the small pure SQL functions the CHECKs use.
--
--   * Stock is kept in the SMALLEST unit. A receipt line is entered as BOX, PACK or UNIT, with an optional free
--     quantity in the same entry unit; the CHECKs make the database agree with the arithmetic.
--   * Money is integer paise. The line total is entered quantity x entered price EXACTLY (free goods add stock,
--     not cost). The cost per pack is derived ONCE with round half up (pharmacy_scale_paise) and spread over
--     paid plus free units.
--   * quantity_on_hand is only a CACHE of the movements (maintained by a trigger, next migration).
--   * Nothing here is ever deleted or changed afterwards (next migration), and nothing crosses a branch or a
--     hospital (composite foreign keys).
--
-- Grants: SELECT and INSERT to hospigo_app (no UPDATE, no DELETE; the batch quantity changes only inside the
-- movement trigger), ALL to hospigo_owner. hospigo_hq, hospigo_patient and hospigo_security get nothing.

CREATE TYPE "pharmacy_stock_movement_type" AS ENUM (
  'PURCHASE', 'SALE', 'RETURN', 'ADJUSTMENT', 'EXPIRED', 'WRITE_OFF', 'SUPPLIER_RETURN', 'TRANSFER_OUT', 'TRANSFER_IN'
);
CREATE TYPE "pharmacy_entry_unit" AS ENUM ('BOX', 'PACK', 'UNIT');

-- ---------------------------------------------------------------------------------------------
-- Pure helper functions (used by the CHECKs below)
-- ---------------------------------------------------------------------------------------------

-- amount x numerator / denominator, rounded HALF UP once (whole numbers only, never negative).
CREATE FUNCTION pharmacy_scale_paise(p_amount bigint, p_num bigint, p_den bigint)
RETURNS bigint LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$ SELECT CASE WHEN p_den <= 0 OR p_amount < 0 OR p_num < 0 THEN NULL
                  ELSE (p_amount * p_num * 2 + p_den) / (2 * p_den) END $$;

-- units in one entered unit: BOX = packs_per_box x units_per_pack, PACK = units_per_pack, UNIT = 1.
CREATE FUNCTION pharmacy_entry_factor(p_unit pharmacy_entry_unit, p_units_per_pack integer, p_packs_per_box integer)
RETURNS bigint LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$ SELECT CASE p_unit
                WHEN 'BOX' THEN p_packs_per_box::bigint * p_units_per_pack
                WHEN 'PACK' THEN p_units_per_pack::bigint
                ELSE 1::bigint END $$;

-- The financial year (April to March) a date falls in, as the year it starts in.
CREATE FUNCTION pharmacy_financial_year(p_date date)
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$ SELECT CASE WHEN extract(month FROM p_date) >= 4 THEN extract(year FROM p_date)::integer
                  ELSE extract(year FROM p_date)::integer - 1 END $$;

-- The CHECKs run as the person inserting, so the application login needs to execute these.
GRANT EXECUTE ON FUNCTION pharmacy_scale_paise(bigint, bigint, bigint) TO hospigo_app, hospigo_owner;
GRANT EXECUTE ON FUNCTION pharmacy_entry_factor(pharmacy_entry_unit, integer, integer) TO hospigo_app, hospigo_owner;
GRANT EXECUTE ON FUNCTION pharmacy_financial_year(date) TO hospigo_app, hospigo_owner;

-- ---------------------------------------------------------------------------------------------
-- pharmacy_goods_receipts
-- ---------------------------------------------------------------------------------------------

CREATE TABLE "pharmacy_goods_receipts" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "supplier_invoice_no" TEXT NOT NULL,
    "invoice_no_key" TEXT NOT NULL,
    "financial_year" INTEGER NOT NULL,
    "received_date" DATE NOT NULL,
    "note" TEXT,
    "total_paise" INTEGER NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    CONSTRAINT "pharmacy_goods_receipts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_goods_receipts_invoice_chk"
      CHECK (char_length(btrim("supplier_invoice_no")) BETWEEN 1 AND 60
             AND "supplier_invoice_no" = btrim("supplier_invoice_no")
             AND "invoice_no_key" = lower("supplier_invoice_no")),
    CONSTRAINT "pharmacy_goods_receipts_fy_chk" CHECK ("financial_year" = pharmacy_financial_year("received_date")),
    CONSTRAINT "pharmacy_goods_receipts_note_chk" CHECK ("note" IS NULL OR char_length("note") <= 300),
    CONSTRAINT "pharmacy_goods_receipts_total_chk" CHECK ("total_paise" >= 0),
    CONSTRAINT "pharmacy_goods_receipts_key_chk" CHECK (char_length("idempotency_key") BETWEEN 8 AND 80)
);

CREATE UNIQUE INDEX "pharmacy_goods_receipts_tenant_id_id_key" ON "pharmacy_goods_receipts"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_goods_receipts_tenant_id_idempotency_key_key"
  ON "pharmacy_goods_receipts"("tenant_id", "idempotency_key");
-- the same supplier invoice number twice in one financial year (April to March) is refused
CREATE UNIQUE INDEX "pharmacy_goods_receipts_invoice_fy_key"
  ON "pharmacy_goods_receipts"("tenant_id", "supplier_id", "invoice_no_key", "financial_year");
CREATE INDEX "pharmacy_goods_receipts_branch_date_idx"
  ON "pharmacy_goods_receipts"("tenant_id", "branch_id", "received_date" DESC);

-- ---------------------------------------------------------------------------------------------
-- pharmacy_stock_batches (per branch)
-- ---------------------------------------------------------------------------------------------

CREATE TABLE "pharmacy_stock_batches" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "medicine_id" TEXT NOT NULL,
    "batch_number" TEXT NOT NULL,
    "expiry_date" DATE NOT NULL,
    "units_per_pack" INTEGER NOT NULL,
    "packs_per_box" INTEGER,
    "cost_per_pack_paise" INTEGER NOT NULL,
    "mrp_per_pack_paise" INTEGER NOT NULL,
    "quantity_on_hand" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_stock_batches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_stock_batches_number_chk"
      CHECK (char_length("batch_number") BETWEEN 1 AND 40 AND "batch_number" = upper(btrim("batch_number"))),
    CONSTRAINT "pharmacy_stock_batches_structure_chk"
      CHECK ("units_per_pack" >= 1 AND ("packs_per_box" IS NULL OR "packs_per_box" >= 1)),
    CONSTRAINT "pharmacy_stock_batches_money_chk" CHECK ("cost_per_pack_paise" >= 0 AND "mrp_per_pack_paise" > 0),
    CONSTRAINT "pharmacy_stock_batches_quantity_chk" CHECK ("quantity_on_hand" >= 0)
);

CREATE UNIQUE INDEX "pharmacy_stock_batches_tenant_id_id_key" ON "pharmacy_stock_batches"("tenant_id", "id");
-- one batch per number, medicine and branch (the expiry is part of the batch, never a second batch)
CREATE UNIQUE INDEX "pharmacy_stock_batches_identity_key"
  ON "pharmacy_stock_batches"("tenant_id", "branch_id", "medicine_id", "batch_number");
-- lets a movement name its batch, branch AND medicine in one foreign key
CREATE UNIQUE INDEX "pharmacy_stock_batches_tenant_id_id_branch_id_medicine_id_key"
  ON "pharmacy_stock_batches"("tenant_id", "id", "branch_id", "medicine_id");
CREATE INDEX "pharmacy_stock_batches_in_stock_idx"
  ON "pharmacy_stock_batches"("tenant_id", "branch_id", "medicine_id", "expiry_date")
  WHERE "quantity_on_hand" > 0;

-- ---------------------------------------------------------------------------------------------
-- pharmacy_stock_movements (the permanent record)
-- ---------------------------------------------------------------------------------------------

CREATE TABLE "pharmacy_stock_movements" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "medicine_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "movement_type" "pharmacy_stock_movement_type" NOT NULL,
    "quantity_delta" INTEGER NOT NULL,
    "quantity_after" INTEGER NOT NULL DEFAULT 0,
    "cost_per_pack_paise" INTEGER NOT NULL,
    "units_per_pack" INTEGER NOT NULL,
    "reason" TEXT,
    "receipt_id" TEXT,
    "reference_type" TEXT,
    "reference_id" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotency_key" TEXT NOT NULL,
    CONSTRAINT "pharmacy_stock_movements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_stock_movements_delta_chk" CHECK ("quantity_delta" <> 0),
    -- the sign follows the type
    CONSTRAINT "pharmacy_stock_movements_sign_chk" CHECK (
      ("movement_type" IN ('PURCHASE', 'RETURN', 'TRANSFER_IN') AND "quantity_delta" > 0)
      OR ("movement_type" IN ('SALE', 'EXPIRED', 'WRITE_OFF', 'SUPPLIER_RETURN', 'TRANSFER_OUT') AND "quantity_delta" < 0)
      OR "movement_type" = 'ADJUSTMENT'
    ),
    -- an adjustment and a write-off carry a written reason; a purchase belongs to a receipt
    CONSTRAINT "pharmacy_stock_movements_reason_chk" CHECK (
      ("movement_type" NOT IN ('ADJUSTMENT', 'WRITE_OFF') OR char_length(btrim(coalesce("reason", ''))) > 0)
      AND ("reason" IS NULL OR char_length("reason") <= 300)
    ),
    CONSTRAINT "pharmacy_stock_movements_receipt_chk" CHECK ("movement_type" <> 'PURCHASE' OR "receipt_id" IS NOT NULL),
    CONSTRAINT "pharmacy_stock_movements_reference_chk" CHECK (
      ("reference_type" IS NULL) = ("reference_id" IS NULL)
      AND ("reference_type" IS NULL OR (char_length("reference_type") BETWEEN 1 AND 40 AND char_length("reference_id") BETWEEN 1 AND 64))
    ),
    CONSTRAINT "pharmacy_stock_movements_after_chk" CHECK ("quantity_after" >= 0),
    CONSTRAINT "pharmacy_stock_movements_cost_chk" CHECK ("cost_per_pack_paise" >= 0 AND "units_per_pack" >= 1),
    CONSTRAINT "pharmacy_stock_movements_key_chk" CHECK (char_length("idempotency_key") BETWEEN 8 AND 100)
);

CREATE UNIQUE INDEX "pharmacy_stock_movements_tenant_id_id_key" ON "pharmacy_stock_movements"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_stock_movements_tenant_id_idempotency_key_key"
  ON "pharmacy_stock_movements"("tenant_id", "idempotency_key");
CREATE INDEX "pharmacy_stock_movements_batch_idx" ON "pharmacy_stock_movements"("tenant_id", "batch_id", "created_at", "id");
CREATE INDEX "pharmacy_stock_movements_receipt_idx" ON "pharmacy_stock_movements"("tenant_id", "receipt_id");

-- ---------------------------------------------------------------------------------------------
-- pharmacy_goods_receipt_lines
-- ---------------------------------------------------------------------------------------------

CREATE TABLE "pharmacy_goods_receipt_lines" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "receipt_id" TEXT NOT NULL,
    "line_no" INTEGER NOT NULL,
    "medicine_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "movement_id" TEXT NOT NULL,
    "batch_number" TEXT NOT NULL,
    "expiry_date" DATE NOT NULL,
    "entered_unit" "pharmacy_entry_unit" NOT NULL,
    "entered_quantity" INTEGER NOT NULL,
    "free_quantity" INTEGER NOT NULL DEFAULT 0,
    "units_per_pack" INTEGER NOT NULL,
    "packs_per_box" INTEGER,
    "paid_units" INTEGER NOT NULL,
    "free_units" INTEGER NOT NULL,
    "quantity_units" INTEGER NOT NULL,
    "entered_price_paise" INTEGER NOT NULL,
    "line_total_paise" INTEGER NOT NULL,
    "cost_per_pack_paise" INTEGER NOT NULL,
    "mrp_per_pack_paise" INTEGER NOT NULL,
    CONSTRAINT "pharmacy_goods_receipt_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_goods_receipt_lines_line_chk" CHECK ("line_no" >= 1),
    CONSTRAINT "pharmacy_goods_receipt_lines_structure_chk"
      CHECK ("units_per_pack" >= 1 AND ("packs_per_box" IS NULL OR "packs_per_box" >= 1)
             AND ("entered_unit" <> 'BOX' OR "packs_per_box" IS NOT NULL)),
    CONSTRAINT "pharmacy_goods_receipt_lines_entered_chk"
      CHECK ("entered_quantity" >= 0 AND "free_quantity" >= 0 AND "entered_quantity" + "free_quantity" > 0),
    -- BOX x packs per box x units per pack, PACK x units per pack, UNIT x 1: the database agrees with the server
    CONSTRAINT "pharmacy_goods_receipt_lines_units_chk" CHECK (
      "paid_units"::bigint = "entered_quantity"::bigint * pharmacy_entry_factor("entered_unit", "units_per_pack", "packs_per_box")
      AND "free_units"::bigint = "free_quantity"::bigint * pharmacy_entry_factor("entered_unit", "units_per_pack", "packs_per_box")
      AND "quantity_units" = "paid_units" + "free_units"
      AND "quantity_units" BETWEEN 1 AND 1000000
    ),
    -- line total = paid quantity x entered price, exactly; free goods add stock and no cost
    CONSTRAINT "pharmacy_goods_receipt_lines_total_chk"
      CHECK ("entered_price_paise" >= 0
             AND "line_total_paise"::bigint = "entered_quantity"::bigint * "entered_price_paise"),
    -- the cost per pack is the line total spread over paid plus free units, rounded half up ONCE
    CONSTRAINT "pharmacy_goods_receipt_lines_cost_chk"
      CHECK ("cost_per_pack_paise"::bigint = pharmacy_scale_paise("line_total_paise", "units_per_pack", "quantity_units")),
    CONSTRAINT "pharmacy_goods_receipt_lines_mrp_chk" CHECK ("mrp_per_pack_paise" > 0)
);

CREATE UNIQUE INDEX "pharmacy_goods_receipt_lines_tenant_id_id_key" ON "pharmacy_goods_receipt_lines"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_goods_receipt_lines_receipt_line_key"
  ON "pharmacy_goods_receipt_lines"("tenant_id", "receipt_id", "line_no");
CREATE UNIQUE INDEX "pharmacy_goods_receipt_lines_movement_key"
  ON "pharmacy_goods_receipt_lines"("tenant_id", "movement_id");
CREATE INDEX "pharmacy_goods_receipt_lines_batch_idx" ON "pharmacy_goods_receipt_lines"("tenant_id", "batch_id");

-- ---------------------------------------------------------------------------------------------
-- Foreign keys: nothing crosses a branch or a hospital
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "pharmacy_goods_receipts"
  ADD CONSTRAINT "pharmacy_goods_receipts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_goods_receipts_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_goods_receipts_supplier_fkey" FOREIGN KEY ("tenant_id", "supplier_id") REFERENCES "pharmacy_suppliers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_goods_receipts_created_by_fkey" FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_stock_batches"
  ADD CONSTRAINT "pharmacy_stock_batches_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_stock_batches_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_stock_batches_medicine_fkey" FOREIGN KEY ("tenant_id", "medicine_id") REFERENCES "medicines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_stock_movements"
  ADD CONSTRAINT "pharmacy_stock_movements_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_stock_movements_batch_fkey" FOREIGN KEY ("tenant_id", "batch_id", "branch_id", "medicine_id") REFERENCES "pharmacy_stock_batches"("tenant_id", "id", "branch_id", "medicine_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_stock_movements_receipt_fkey" FOREIGN KEY ("tenant_id", "receipt_id") REFERENCES "pharmacy_goods_receipts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_stock_movements_created_by_fkey" FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_goods_receipt_lines"
  ADD CONSTRAINT "pharmacy_goods_receipt_lines_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_goods_receipt_lines_receipt_fkey" FOREIGN KEY ("tenant_id", "receipt_id") REFERENCES "pharmacy_goods_receipts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_goods_receipt_lines_batch_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "pharmacy_stock_batches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_goods_receipt_lines_movement_fkey" FOREIGN KEY ("tenant_id", "movement_id") REFERENCES "pharmacy_stock_movements"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_goods_receipt_lines_medicine_fkey" FOREIGN KEY ("tenant_id", "medicine_id") REFERENCES "medicines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Forced row level security, policies, grants
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "pharmacy_goods_receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_goods_receipts" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_stock_batches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_stock_batches" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_stock_movements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_stock_movements" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_goods_receipt_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_goods_receipt_lines" FORCE ROW LEVEL SECURITY;

CREATE POLICY pharmacy_goods_receipts_app_all ON pharmacy_goods_receipts
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_stock_batches_app_all ON pharmacy_stock_batches
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_stock_movements_app_all ON pharmacy_stock_movements
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_goods_receipt_lines_app_all ON pharmacy_goods_receipt_lines
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT ON TABLE
  pharmacy_goods_receipts, pharmacy_stock_batches, pharmacy_stock_movements, pharmacy_goods_receipt_lines
  TO hospigo_app;
-- Locking a batch row (SELECT ... FOR UPDATE, which first-expiry-first issuing needs) takes UPDATE rights on at
-- least one column. The one column granted is the quantity cache; the guard trigger refuses every hand edit of it,
-- so this grant lets the application LOCK rows and nothing more.
GRANT UPDATE (quantity_on_hand) ON TABLE pharmacy_stock_batches TO hospigo_app;
GRANT ALL ON TABLE
  pharmacy_goods_receipts, pharmacy_stock_batches, pharmacy_stock_movements, pharmacy_goods_receipt_lines
  TO hospigo_owner;
