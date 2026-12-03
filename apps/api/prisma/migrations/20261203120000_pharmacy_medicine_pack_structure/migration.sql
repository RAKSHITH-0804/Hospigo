-- Pharmacy P1-1b: the pack structure of a medicine (unit, pack, box).
-- One concern: medicines gain the box level and the loose-selling flag, and pack_size is renamed.
--
--   * pack_size becomes units_per_pack (units in one pack: tablets in a strip, ml in a bottle ...).
--     The value of every existing row is kept; its check is renamed with it.
--   * packs_per_box is optional (a medicine without a box level leaves it empty).
--   * pack_unit is the name of the pack (STRIP, BOTTLE ...), a code from the API list; the words are in
--     the web copy. Optional.
--   * can_be_sold_loose says that one unit may be sold out of a pack (selling arrives in a later phase;
--     this is only the flag). RULE FOR EXISTING ROWS: a medicine whose pack holds more than one unit
--     (units_per_pack > 1) is sold loose, a single-unit pack is not. The check keeps the two in step.
--
-- Grants: medicines already has TABLE-level SELECT, INSERT, UPDATE for hospigo_app (and ALL for
-- hospigo_owner), so the new columns are covered; they are restated below. hospigo_hq, hospigo_patient
-- and hospigo_security get nothing (unchanged).

ALTER TABLE "medicines" RENAME COLUMN "pack_size" TO "units_per_pack";
ALTER TABLE "medicines" RENAME CONSTRAINT "medicines_pack_size_chk" TO "medicines_units_per_pack_chk";

ALTER TABLE "medicines"
  ADD COLUMN "packs_per_box" INTEGER,
  ADD COLUMN "pack_unit" TEXT,
  ADD COLUMN "can_be_sold_loose" BOOLEAN NOT NULL DEFAULT false;

UPDATE "medicines" SET "can_be_sold_loose" = ("units_per_pack" > 1);

ALTER TABLE "medicines" ADD CONSTRAINT "medicines_packs_per_box_chk"
  CHECK ("packs_per_box" IS NULL OR "packs_per_box" >= 1);
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_loose_needs_many_units_chk"
  CHECK (NOT "can_be_sold_loose" OR "units_per_pack" > 1);

GRANT SELECT, INSERT, UPDATE ON TABLE medicines TO hospigo_app;
GRANT ALL ON TABLE medicines TO hospigo_owner;
