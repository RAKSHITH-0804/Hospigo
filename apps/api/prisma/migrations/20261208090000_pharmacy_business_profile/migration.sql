-- Pharmacy P8: the pharmacy business profile (the legal identity printed on pharmacy bills) and the billing settings.
--
-- pharmacy_business_profiles: one per branch; a row with branch_id NULL is the hospital default. A branch profile
--   replaces the default as a whole. Switched off, never deleted. Bill, credit note and receipt number formats (FY and
--   SEQ tokens, same rules as the purchase order number).
-- pharmacy_drug_licences: one or more licence numbers of a profile. Switched off, never deleted.
-- pharmacy_number_counters: the last number per profile, kind and financial year (a sale locks the row in its own
--   transaction, so numbers have no gaps).
-- pharmacy_settings gets: rounding_mode, gst_on_discounted_price, print_paper_default, text_chars_per_line.
--
-- Grants: hospigo_app gets SELECT and INSERT and UPDATE of the named columns only; never DELETE. hospigo_owner gets ALL.
-- Forced row level security on tenant_id.

ALTER TABLE "pharmacy_settings"
  ADD COLUMN "rounding_mode" TEXT NOT NULL DEFAULT 'NONE',
  ADD COLUMN "gst_on_discounted_price" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "print_paper_default" TEXT NOT NULL DEFAULT 'A5',
  ADD COLUMN "text_chars_per_line" INTEGER NOT NULL DEFAULT 80,
  ADD CONSTRAINT "pharmacy_settings_rounding_chk" CHECK ("rounding_mode" IN ('NONE', 'NEAREST', 'DOWN')),
  ADD CONSTRAINT "pharmacy_settings_paper_chk" CHECK ("print_paper_default" IN ('A4', 'A5', 'TEXT')),
  ADD CONSTRAINT "pharmacy_settings_chars_chk" CHECK ("text_chars_per_line" BETWEEN 40 AND 200);

CREATE TABLE "pharmacy_business_profiles" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT,
    "legal_name" TEXT NOT NULL,
    "address_line1" TEXT NOT NULL,
    "address_line2" TEXT,
    "city" TEXT,
    "state" TEXT,
    "pincode" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "gstin" TEXT,
    "bill_number_format" TEXT NOT NULL DEFAULT 'PB/{FY}/{SEQ}',
    "credit_note_number_format" TEXT NOT NULL DEFAULT 'CN/{FY}/{SEQ}',
    "receipt_number_format" TEXT NOT NULL DEFAULT 'PR/{FY}/{SEQ}',
    "footer_text" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_business_profiles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_business_profiles_name_chk" CHECK (char_length("legal_name") BETWEEN 1 AND 120),
    CONSTRAINT "pharmacy_business_profiles_addr_chk" CHECK (char_length("address_line1") BETWEEN 1 AND 160),
    CONSTRAINT "pharmacy_business_profiles_gstin_chk" CHECK ("gstin" IS NULL OR char_length("gstin") BETWEEN 5 AND 20),
    CONSTRAINT "pharmacy_business_profiles_footer_chk" CHECK ("footer_text" IS NULL OR char_length("footer_text") <= 300),
    CONSTRAINT "pharmacy_business_profiles_formats_chk" CHECK (
      char_length("bill_number_format") BETWEEN 5 AND 40 AND "bill_number_format" ~ '\{SEQ(:[1-8])?\}'
      AND char_length("credit_note_number_format") BETWEEN 5 AND 40 AND "credit_note_number_format" ~ '\{SEQ(:[1-8])?\}'
      AND char_length("receipt_number_format") BETWEEN 5 AND 40 AND "receipt_number_format" ~ '\{SEQ(:[1-8])?\}')
);
CREATE UNIQUE INDEX "pharmacy_business_profiles_tenant_id_id_key" ON "pharmacy_business_profiles"("tenant_id", "id");
-- one profile per branch, and one hospital default
CREATE UNIQUE INDEX "pharmacy_business_profiles_branch_key"
  ON "pharmacy_business_profiles"("tenant_id", "branch_id") WHERE "branch_id" IS NOT NULL;
CREATE UNIQUE INDEX "pharmacy_business_profiles_default_key"
  ON "pharmacy_business_profiles"("tenant_id") WHERE "branch_id" IS NULL;

CREATE TABLE "pharmacy_drug_licences" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "valid_from" DATE,
    "valid_to" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_drug_licences_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_drug_licences_label_chk" CHECK (char_length("label") BETWEEN 1 AND 40),
    CONSTRAINT "pharmacy_drug_licences_number_chk" CHECK (char_length("number") BETWEEN 1 AND 60),
    CONSTRAINT "pharmacy_drug_licences_dates_chk" CHECK ("valid_from" IS NULL OR "valid_to" IS NULL OR "valid_to" >= "valid_from")
);
CREATE UNIQUE INDEX "pharmacy_drug_licences_tenant_id_id_key" ON "pharmacy_drug_licences"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_drug_licences_number_key" ON "pharmacy_drug_licences"("tenant_id", "profile_id", "number");

CREATE TABLE "pharmacy_number_counters" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "financial_year" INTEGER NOT NULL,
    "last_number" INTEGER NOT NULL,
    CONSTRAINT "pharmacy_number_counters_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_number_counters_kind_chk" CHECK ("kind" IN ('BILL', 'CREDIT_NOTE', 'RECEIPT')),
    CONSTRAINT "pharmacy_number_counters_number_chk" CHECK ("last_number" >= 1)
);
CREATE UNIQUE INDEX "pharmacy_number_counters_tenant_id_id_key" ON "pharmacy_number_counters"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_number_counters_key"
  ON "pharmacy_number_counters"("tenant_id", "profile_id", "kind", "financial_year");

ALTER TABLE "pharmacy_business_profiles"
  ADD CONSTRAINT "pharmacy_business_profiles_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_business_profiles_branch_fkey"
    FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_drug_licences"
  ADD CONSTRAINT "pharmacy_drug_licences_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_drug_licences_profile_fkey"
    FOREIGN KEY ("tenant_id", "profile_id") REFERENCES "pharmacy_business_profiles"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_number_counters"
  ADD CONSTRAINT "pharmacy_number_counters_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_number_counters_profile_fkey"
    FOREIGN KEY ("tenant_id", "profile_id") REFERENCES "pharmacy_business_profiles"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_business_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_business_profiles" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_drug_licences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_drug_licences" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_number_counters" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_number_counters" FORCE ROW LEVEL SECURITY;

CREATE POLICY pharmacy_business_profiles_app_all ON pharmacy_business_profiles
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_drug_licences_app_all ON pharmacy_drug_licences
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_number_counters_app_all ON pharmacy_number_counters
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT ON TABLE pharmacy_business_profiles, pharmacy_drug_licences, pharmacy_number_counters TO hospigo_app;
GRANT UPDATE ("legal_name", "address_line1", "address_line2", "city", "state", "pincode", "phone", "email", "gstin",
              "bill_number_format", "credit_note_number_format", "receipt_number_format", "footer_text", "active", "updated_at")
  ON TABLE pharmacy_business_profiles TO hospigo_app;
GRANT UPDATE ("label", "number", "valid_from", "valid_to", "active") ON TABLE pharmacy_drug_licences TO hospigo_app;
GRANT UPDATE ("last_number") ON TABLE pharmacy_number_counters TO hospigo_app;
GRANT ALL ON TABLE pharmacy_business_profiles, pharmacy_drug_licences, pharmacy_number_counters TO hospigo_owner;
