-- Phase 3 groundwork, run 2, part 2: a category (LAB or RADIOLOGY) and a modality on every charge item,
-- so Radiology can tell its tests from lab tests. One concern: two new columns on charge_items.
--
--   * Every existing row becomes LAB (the column default). Nothing is guessed from names.
--   * modality is plain text; the allowed words (X-ray, USG, CT, MRI, other) are checked by the API from
--     its own list, not here. The database only keeps the two columns in step:
--       RADIOLOGY needs a modality, LAB has none, and only a test (kind INVESTIGATION) may be RADIOLOGY.
--   * Bills, bill lines and investigation orders keep their own snapshots and are not touched.
--   * No trigger or policy changes: charge_items keeps its forced RLS and its policy.
--
-- Grants: charge_items already has TABLE-level SELECT, INSERT, UPDATE for hospigo_app (and ALL for
-- hospigo_owner), so the new columns are covered by them. They are repeated below so this migration states
-- the access it relies on. hospigo_hq, hospigo_patient and hospigo_security get nothing (unchanged).

CREATE TYPE "charge_item_category" AS ENUM ('LAB', 'RADIOLOGY');

ALTER TABLE "charge_items"
  ADD COLUMN "category" "charge_item_category" NOT NULL DEFAULT 'LAB',
  ADD COLUMN "modality" TEXT;

ALTER TABLE "charge_items" ADD CONSTRAINT "charge_items_modality_chk"
  CHECK (
    ("category" = 'RADIOLOGY' AND "modality" IS NOT NULL AND char_length("modality") BETWEEN 1 AND 40)
    OR ("category" = 'LAB' AND "modality" IS NULL)
  );

ALTER TABLE "charge_items" ADD CONSTRAINT "charge_items_radiology_is_test_chk"
  CHECK ("category" = 'LAB' OR "kind" = 'INVESTIGATION');

CREATE INDEX "charge_items_category_idx" ON "charge_items"("tenant_id", "category");

GRANT SELECT, INSERT, UPDATE ON TABLE charge_items TO hospigo_app;
GRANT ALL ON TABLE charge_items TO hospigo_owner;
