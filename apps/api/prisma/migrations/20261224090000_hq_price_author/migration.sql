-- Prices and doctor fees written by an Indigo (HQ) upload carry the real HQ person as author, never a hospital user.
-- created_by becomes optional on charge_item_prices and doctor_fees; created_by_hq_user_id and created_by_hq_name
-- (a snapshot of the name, because the hospital's own login cannot read HQ people) are added. Exactly one kind of
-- author is set. Existing rows keep their hospital author and satisfy the check. No role, grant or policy changes:
-- both tables keep their table-level privileges and their append-only triggers.

ALTER TABLE "charge_item_prices"
  ALTER COLUMN "created_by" DROP NOT NULL,
  ADD COLUMN "created_by_hq_user_id" TEXT,
  ADD COLUMN "created_by_hq_name" TEXT;

ALTER TABLE "charge_item_prices"
  ADD CONSTRAINT "charge_item_prices_one_author_chk"
  CHECK (("created_by" IS NOT NULL) <> ("created_by_hq_user_id" IS NOT NULL)),
  ADD CONSTRAINT "charge_item_prices_hq_name_chk"
  CHECK (("created_by_hq_user_id" IS NULL) = ("created_by_hq_name" IS NULL));

ALTER TABLE "doctor_fees"
  ALTER COLUMN "created_by" DROP NOT NULL,
  ADD COLUMN "created_by_hq_user_id" TEXT,
  ADD COLUMN "created_by_hq_name" TEXT;

ALTER TABLE "doctor_fees"
  ADD CONSTRAINT "doctor_fees_one_author_chk"
  CHECK (("created_by" IS NOT NULL) <> ("created_by_hq_user_id" IS NOT NULL)),
  ADD CONSTRAINT "doctor_fees_hq_name_chk"
  CHECK (("created_by_hq_user_id" IS NULL) = ("created_by_hq_name" IS NULL));
