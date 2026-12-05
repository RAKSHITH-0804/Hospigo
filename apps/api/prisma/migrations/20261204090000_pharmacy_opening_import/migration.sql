-- Pharmacy P1c(b): opening stock import (one Excel file per branch and financial year, posted through the stock
-- engine as PURCHASE movements with reference_type OPENING_IMPORT; undone as a whole by ADJUSTMENT reversals).
--
-- pharmacy_opening_imports: one row per uploaded file. status PREVIEW (nothing posted) -> POSTED -> UNDONE. Only
--   those status moves are allowed (trigger) and only the status and who/when columns can change (column grants).
--   A branch has at most ONE posted import per financial year (partial unique index); after an undo it may post again.
-- pharmacy_opening_import_rows: the rows of the preview, with the row error if any. Insert only (never changed).
--
-- Grants: hospigo_app gets SELECT and INSERT (rows) and SELECT, INSERT and UPDATE of the status columns (imports),
-- never DELETE. hospigo_owner gets ALL. hospigo_hq, hospigo_patient and hospigo_security get nothing. Forced RLS.

CREATE TABLE "pharmacy_opening_imports" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PREVIEW',
    "period" INTEGER,
    "file_name" TEXT NOT NULL,
    "file_sha256" TEXT NOT NULL,
    "total_rows" INTEGER NOT NULL,
    "error_rows" INTEGER NOT NULL,
    "total_paise" BIGINT NOT NULL DEFAULT 0,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "posted_by" TEXT,
    "posted_at" TIMESTAMPTZ(3),
    "undone_by" TEXT,
    "undone_at" TIMESTAMPTZ(3),
    CONSTRAINT "pharmacy_opening_imports_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_opening_imports_status_chk" CHECK ("status" IN ('PREVIEW', 'POSTED', 'UNDONE')),
    CONSTRAINT "pharmacy_opening_imports_counts_chk"
      CHECK ("total_rows" >= 1 AND "error_rows" >= 0 AND "error_rows" <= "total_rows" AND "total_paise" >= 0),
    CONSTRAINT "pharmacy_opening_imports_file_chk"
      CHECK (char_length("file_name") BETWEEN 1 AND 200 AND char_length("file_sha256") = 64),
    CONSTRAINT "pharmacy_opening_imports_posted_chk"
      CHECK ("status" = 'PREVIEW' OR ("period" IS NOT NULL AND "posted_by" IS NOT NULL AND "posted_at" IS NOT NULL)),
    CONSTRAINT "pharmacy_opening_imports_undone_chk"
      CHECK (("status" = 'UNDONE') = ("undone_by" IS NOT NULL AND "undone_at" IS NOT NULL)),
    -- only a clean file (no error row) can ever be posted
    CONSTRAINT "pharmacy_opening_imports_clean_chk" CHECK ("status" = 'PREVIEW' OR "error_rows" = 0)
);

CREATE UNIQUE INDEX "pharmacy_opening_imports_tenant_id_id_key" ON "pharmacy_opening_imports"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_opening_imports_posted_key"
  ON "pharmacy_opening_imports"("tenant_id", "branch_id", "period") WHERE "status" = 'POSTED';
CREATE INDEX "pharmacy_opening_imports_branch_idx"
  ON "pharmacy_opening_imports"("tenant_id", "branch_id", "created_at" DESC);

CREATE TABLE "pharmacy_opening_import_rows" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "import_id" TEXT NOT NULL,
    "row_number" INTEGER NOT NULL,
    -- the cells as the file had them (text), so the errors-only file can show what was typed
    "raw" JSONB NOT NULL,
    "medicine_code" TEXT,
    "medicine_id" TEXT,
    "batch_number" TEXT,
    "expiry_date" DATE,
    "entered_unit" TEXT,
    "entered_quantity" INTEGER,
    "entered_price_paise" INTEGER,
    "mrp_per_pack_paise" INTEGER,
    "error_code" TEXT,
    "error_field" TEXT,
    CONSTRAINT "pharmacy_opening_import_rows_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_opening_import_rows_row_chk" CHECK ("row_number" >= 2),
    CONSTRAINT "pharmacy_opening_import_rows_unit_chk"
      CHECK ("entered_unit" IS NULL OR "entered_unit" IN ('BOX', 'PACK', 'UNIT')),
    CONSTRAINT "pharmacy_opening_import_rows_error_chk" CHECK (("error_code" IS NULL) = ("error_field" IS NULL)),
    -- a row without an error is complete
    CONSTRAINT "pharmacy_opening_import_rows_ok_chk" CHECK (
      "error_code" IS NOT NULL
      OR ("medicine_id" IS NOT NULL AND "batch_number" IS NOT NULL AND "expiry_date" IS NOT NULL
          AND "entered_unit" IS NOT NULL AND "entered_quantity" >= 1 AND "entered_price_paise" >= 0
          AND "mrp_per_pack_paise" >= 1)
    )
);

CREATE UNIQUE INDEX "pharmacy_opening_import_rows_tenant_id_id_key" ON "pharmacy_opening_import_rows"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_opening_import_rows_row_key"
  ON "pharmacy_opening_import_rows"("tenant_id", "import_id", "row_number");

ALTER TABLE "pharmacy_opening_imports" ADD CONSTRAINT "pharmacy_opening_imports_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pharmacy_opening_imports" ADD CONSTRAINT "pharmacy_opening_imports_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_opening_import_rows" ADD CONSTRAINT "pharmacy_opening_import_rows_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pharmacy_opening_import_rows" ADD CONSTRAINT "pharmacy_opening_import_rows_import_fkey"
  FOREIGN KEY ("tenant_id", "import_id") REFERENCES "pharmacy_opening_imports"("tenant_id", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- The only status moves: PREVIEW -> POSTED and POSTED -> UNDONE. Nothing else about a row may change.
CREATE FUNCTION pharmacy_opening_imports_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT ((OLD.status = 'PREVIEW' AND NEW.status = 'POSTED') OR (OLD.status = 'POSTED' AND NEW.status = 'UNDONE')) THEN
    RAISE EXCEPTION 'pharmacy_opening_imports: status cannot move from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.branch_id <> OLD.branch_id
     OR NEW.file_sha256 <> OLD.file_sha256 OR NEW.total_rows <> OLD.total_rows OR NEW.error_rows <> OLD.error_rows
     OR NEW.total_paise <> OLD.total_paise OR NEW.created_by <> OLD.created_by THEN
    RAISE EXCEPTION 'pharmacy_opening_imports: only the status columns can change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pharmacy_opening_imports_bu BEFORE UPDATE ON "pharmacy_opening_imports"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_opening_imports_guard();

ALTER TABLE "pharmacy_opening_imports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_opening_imports" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_opening_import_rows" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_opening_import_rows" FORCE ROW LEVEL SECURITY;

CREATE POLICY pharmacy_opening_imports_app_all ON pharmacy_opening_imports
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_opening_import_rows_app_all ON pharmacy_opening_import_rows
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT ON TABLE pharmacy_opening_imports, pharmacy_opening_import_rows TO hospigo_app;
GRANT UPDATE ("status", "period", "posted_by", "posted_at", "undone_by", "undone_at")
  ON TABLE pharmacy_opening_imports TO hospigo_app;
GRANT ALL ON TABLE pharmacy_opening_imports, pharmacy_opening_import_rows TO hospigo_owner;
