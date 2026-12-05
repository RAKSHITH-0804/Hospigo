-- Pharmacy P2a(a): how many days a prescription stays open in the pharmacy inbox (default 3, an admin setting).
-- One column on the existing pharmacy_settings row (no row = the default). Range 1 to 30. The grants and the
-- forced row level security of pharmacy_settings are unchanged.

ALTER TABLE "pharmacy_settings"
  ADD COLUMN "prescription_valid_days" INTEGER NOT NULL DEFAULT 3,
  ADD CONSTRAINT "pharmacy_settings_prescription_valid_days_chk" CHECK ("prescription_valid_days" BETWEEN 1 AND 30);
