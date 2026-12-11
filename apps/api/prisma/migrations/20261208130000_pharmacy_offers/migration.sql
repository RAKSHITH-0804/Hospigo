-- Pharmacy Part 13: offers (pharmacy bills only). An ad-hoc discount needs no table: it is on the sale line with its reason.
--
-- pharmacy_offers: a named offer, a percentage (basis points) or an amount (paise), valid between two moments, for
--   all items or chosen medicines or chosen forms (categories), applied automatically or by a coupon code, with optional
--   limits (total uses, uses per customer, minimum bill). Switched off, never deleted.
-- pharmacy_offer_targets: the medicines or forms an offer is limited to.
-- pharmacy_offer_redemptions: one row per bill an offer was used on (append-only); the limits count these.
-- pharmacy_sale_lines.offer_id gets its foreign key here.
-- pharmacy_settings.allow_offer_stacking: may an ad-hoc discount be given on a line that already has an offer (off by default).
--
-- Grants: hospigo_app gets SELECT and INSERT, and UPDATE of the named columns of an offer; never DELETE.

ALTER TABLE "pharmacy_settings" ADD COLUMN "allow_offer_stacking" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "pharmacy_offers" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "valid_from" TIMESTAMPTZ(3) NOT NULL,
    "valid_to" TIMESTAMPTZ(3) NOT NULL,
    "applies_to" TEXT NOT NULL DEFAULT 'ALL',
    "mode" TEXT NOT NULL DEFAULT 'AUTO',
    "coupon_code" TEXT,
    "max_uses" INTEGER,
    "max_per_customer" INTEGER,
    "min_bill_paise" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_offers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_offers_name_chk" CHECK (char_length(btrim("name")) BETWEEN 1 AND 80),
    CONSTRAINT "pharmacy_offers_kind_chk" CHECK ("kind" IN ('PERCENT', 'AMOUNT')),
    CONSTRAINT "pharmacy_offers_value_chk" CHECK (
      ("kind" = 'PERCENT' AND "value" BETWEEN 1 AND 10000) OR ("kind" = 'AMOUNT' AND "value" BETWEEN 1 AND 100000000)),
    CONSTRAINT "pharmacy_offers_dates_chk" CHECK ("valid_to" > "valid_from"),
    CONSTRAINT "pharmacy_offers_applies_chk" CHECK ("applies_to" IN ('ALL', 'ITEMS', 'CATEGORIES')),
    CONSTRAINT "pharmacy_offers_mode_chk" CHECK ("mode" IN ('AUTO', 'COUPON')),
    CONSTRAINT "pharmacy_offers_coupon_chk" CHECK (
      ("mode" = 'COUPON') = ("coupon_code" IS NOT NULL) AND ("coupon_code" IS NULL OR "coupon_code" ~ '^[A-Z0-9_-]{3,30}$')),
    CONSTRAINT "pharmacy_offers_limits_chk" CHECK (
      ("max_uses" IS NULL OR "max_uses" >= 1) AND ("max_per_customer" IS NULL OR "max_per_customer" >= 1)
      AND ("min_bill_paise" IS NULL OR "min_bill_paise" >= 0))
);
CREATE UNIQUE INDEX "pharmacy_offers_tenant_id_id_key" ON "pharmacy_offers"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_offers_coupon_key" ON "pharmacy_offers"("tenant_id", "coupon_code") WHERE "coupon_code" IS NOT NULL;
CREATE INDEX "pharmacy_offers_active_idx" ON "pharmacy_offers"("tenant_id", "valid_from", "valid_to") WHERE "active";

CREATE TABLE "pharmacy_offer_targets" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "offer_id" TEXT NOT NULL,
    "medicine_id" TEXT,
    "category" TEXT,
    CONSTRAINT "pharmacy_offer_targets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_offer_targets_one_chk" CHECK (
      ("medicine_id" IS NOT NULL AND "category" IS NULL) OR ("medicine_id" IS NULL AND "category" IS NOT NULL AND char_length(btrim("category")) BETWEEN 1 AND 40))
);
CREATE UNIQUE INDEX "pharmacy_offer_targets_tenant_id_id_key" ON "pharmacy_offer_targets"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_offer_targets_medicine_key" ON "pharmacy_offer_targets"("tenant_id", "offer_id", "medicine_id") WHERE "medicine_id" IS NOT NULL;
CREATE UNIQUE INDEX "pharmacy_offer_targets_category_key" ON "pharmacy_offer_targets"("tenant_id", "offer_id", lower("category")) WHERE "category" IS NOT NULL;

CREATE TABLE "pharmacy_offer_redemptions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "offer_id" TEXT NOT NULL,
    "sale_id" TEXT NOT NULL,
    "customer_id" TEXT,
    "discount_paise" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_offer_redemptions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_offer_redemptions_amount_chk" CHECK ("discount_paise" > 0)
);
CREATE UNIQUE INDEX "pharmacy_offer_redemptions_tenant_id_id_key" ON "pharmacy_offer_redemptions"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_offer_redemptions_sale_key" ON "pharmacy_offer_redemptions"("tenant_id", "sale_id");
CREATE INDEX "pharmacy_offer_redemptions_offer_idx" ON "pharmacy_offer_redemptions"("tenant_id", "offer_id", "customer_id");

ALTER TABLE "pharmacy_offers"
  ADD CONSTRAINT "pharmacy_offers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_offers_created_by_fkey" FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_offer_targets"
  ADD CONSTRAINT "pharmacy_offer_targets_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_offer_targets_offer_fkey" FOREIGN KEY ("tenant_id", "offer_id") REFERENCES "pharmacy_offers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_offer_targets_medicine_fkey" FOREIGN KEY ("tenant_id", "medicine_id") REFERENCES "medicines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_offer_redemptions"
  ADD CONSTRAINT "pharmacy_offer_redemptions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_offer_redemptions_offer_fkey" FOREIGN KEY ("tenant_id", "offer_id") REFERENCES "pharmacy_offers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_offer_redemptions_sale_fkey" FOREIGN KEY ("tenant_id", "sale_id") REFERENCES "pharmacy_sales"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_offer_redemptions_customer_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "pharmacy_customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_sale_lines"
  ADD CONSTRAINT "pharmacy_sale_lines_offer_fkey" FOREIGN KEY ("tenant_id", "offer_id") REFERENCES "pharmacy_offers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_offers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_offers" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_offer_targets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_offer_targets" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_offer_redemptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_offer_redemptions" FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_offers_app_all ON pharmacy_offers FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_offer_targets_app_all ON pharmacy_offer_targets FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_offer_redemptions_app_all ON pharmacy_offer_redemptions FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT ON TABLE pharmacy_offers, pharmacy_offer_targets, pharmacy_offer_redemptions TO hospigo_app;
GRANT UPDATE ("name", "kind", "value", "valid_from", "valid_to", "applies_to", "mode", "coupon_code", "max_uses",
              "max_per_customer", "min_bill_paise", "active") ON TABLE pharmacy_offers TO hospigo_app;
-- targets are replaced while an offer has no redemptions: the app may delete them (nothing else is ever deleted)
GRANT DELETE ON TABLE pharmacy_offer_targets TO hospigo_app;
GRANT ALL ON TABLE pharmacy_offers, pharmacy_offer_targets, pharmacy_offer_redemptions TO hospigo_owner;

CREATE TRIGGER pharmacy_offers_refuse_delete BEFORE DELETE ON pharmacy_offers FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_offers_refuse_truncate BEFORE TRUNCATE ON pharmacy_offers FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();
CREATE TRIGGER pharmacy_offer_redemptions_refuse_update BEFORE UPDATE ON pharmacy_offer_redemptions FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_offer_redemptions_refuse_delete BEFORE DELETE ON pharmacy_offer_redemptions FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_offer_redemptions_refuse_truncate BEFORE TRUNCATE ON pharmacy_offer_redemptions FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();
