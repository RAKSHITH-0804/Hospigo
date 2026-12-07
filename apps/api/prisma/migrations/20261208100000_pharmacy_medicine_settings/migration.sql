-- Pharmacy Part 9: the billing facts of a medicine.
--
-- medicines.gst_rate_bp: the GST rate in basis points (1200 = 12%). NULL means "not set": the counter refuses to sell
--   the medicine until an admin sets it. 0 is a real 0% rate set on purpose. No default, so every medicine that exists
--   today starts as NULL.
-- medicines.expiry_stop_months: months before expiry when a batch can no longer be sold; NULL = the hospital default.
-- pharmacy_settings.default_expiry_stop_months: that hospital default (3 months).
-- (Schedule, HSN code and reorder level already exist on the medicine.)

ALTER TABLE "medicines"
  ADD COLUMN "gst_rate_bp" INTEGER,
  ADD COLUMN "expiry_stop_months" INTEGER,
  ADD CONSTRAINT "medicines_gst_rate_bp_chk" CHECK ("gst_rate_bp" IS NULL OR "gst_rate_bp" BETWEEN 0 AND 10000),
  ADD CONSTRAINT "medicines_expiry_stop_months_chk" CHECK ("expiry_stop_months" IS NULL OR "expiry_stop_months" BETWEEN 0 AND 60);

ALTER TABLE "pharmacy_settings"
  ADD COLUMN "default_expiry_stop_months" INTEGER NOT NULL DEFAULT 3,
  ADD CONSTRAINT "pharmacy_settings_expiry_stop_chk" CHECK ("default_expiry_stop_months" BETWEEN 0 AND 60);

-- the "medicines missing GST" list and the low stock list read these
CREATE INDEX "medicines_missing_gst_idx" ON "medicines"("tenant_id") WHERE "gst_rate_bp" IS NULL AND "active";
