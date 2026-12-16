-- Radiology R1: the scan catalogue extras and the contrast and film counts.
-- One concern: four new tables for Radiology (a scan itself stays a charge item with category RADIOLOGY, so its
-- price history, bills and numbers are the OPD ones).
--
--   * radiology_hospital_modalities: which kinds of scan (X-ray, USG, CT, ...) Indigo has switched on for a
--     hospital. The hospital admin adds scans only inside the kinds that are on. Written by Indigo (HQ)
--     through the hospital's own database door, like the starter masters.
--   * radiology_scan_profiles: what Radiology adds to a scan (contrast possible, a preparation note). One row per scan.
--   * radiology_consumables: contrast and film items of a branch with ONE count each (no batches, no expiry) and a
--     low-stock level. A count never goes below zero.
--   * radiology_consumable_moves: every change of a count, append only (UPDATE, DELETE and TRUNCATE are refused).
--     An adjustment needs a written reason (a database check).
--
-- Grants: SELECT, INSERT, UPDATE to hospigo_app on the three master tables, SELECT and INSERT only on the moves
-- (never DELETE anywhere), ALL to hospigo_owner. hospigo_hq, hospigo_patient and hospigo_security get nothing.
-- Forced RLS on tenant_id on every table.

CREATE FUNCTION radiology_refuse_row_change() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  RAISE EXCEPTION 'radiology: rows of % are append only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE FUNCTION radiology_refuse_truncate() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  RAISE EXCEPTION 'radiology: % cannot be emptied', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$;

-- ---------------------------------------------------------------------------------------- modalities
CREATE TABLE "radiology_hospital_modalities" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "modality" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "changed_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "radiology_hospital_modalities_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "radiology_hospital_modalities_modality_chk" CHECK (char_length("modality") BETWEEN 1 AND 40)
);
CREATE UNIQUE INDEX "radiology_hospital_modalities_tenant_id_id_key" ON "radiology_hospital_modalities"("tenant_id", "id");
CREATE UNIQUE INDEX "radiology_hospital_modalities_tenant_id_modality_key" ON "radiology_hospital_modalities"("tenant_id", "modality");
CREATE INDEX "radiology_hospital_modalities_tenant_id_idx" ON "radiology_hospital_modalities"("tenant_id");
ALTER TABLE "radiology_hospital_modalities" ADD CONSTRAINT "radiology_hospital_modalities_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ------------------------------------------------------------------------------------------ profiles
CREATE TABLE "radiology_scan_profiles" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "charge_item_id" TEXT NOT NULL,
    "contrast_possible" BOOLEAN NOT NULL DEFAULT false,
    "preparation_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "radiology_scan_profiles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "radiology_scan_profiles_note_chk" CHECK ("preparation_note" IS NULL OR char_length("preparation_note") <= 300)
);
CREATE UNIQUE INDEX "radiology_scan_profiles_tenant_id_id_key" ON "radiology_scan_profiles"("tenant_id", "id");
CREATE UNIQUE INDEX "radiology_scan_profiles_tenant_id_charge_item_id_key" ON "radiology_scan_profiles"("tenant_id", "charge_item_id");
CREATE INDEX "radiology_scan_profiles_tenant_id_idx" ON "radiology_scan_profiles"("tenant_id");
ALTER TABLE "radiology_scan_profiles" ADD CONSTRAINT "radiology_scan_profiles_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "radiology_scan_profiles" ADD CONSTRAINT "radiology_scan_profiles_charge_item_fkey"
  FOREIGN KEY ("tenant_id", "charge_item_id") REFERENCES "charge_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- --------------------------------------------------------------------------------------- consumables
CREATE TABLE "radiology_consumables" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "on_hand" INTEGER NOT NULL DEFAULT 0,
    "low_stock_level" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "radiology_consumables_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "radiology_consumables_kind_chk" CHECK ("kind" IN ('CONTRAST', 'FILM', 'OTHER')),
    CONSTRAINT "radiology_consumables_on_hand_chk" CHECK ("on_hand" >= 0),
    CONSTRAINT "radiology_consumables_low_chk" CHECK ("low_stock_level" >= 0)
);
CREATE UNIQUE INDEX "radiology_consumables_tenant_id_id_key" ON "radiology_consumables"("tenant_id", "id");
CREATE UNIQUE INDEX "radiology_consumables_tenant_id_id_branch_id_key" ON "radiology_consumables"("tenant_id", "id", "branch_id");
CREATE UNIQUE INDEX "radiology_consumables_tenant_branch_code_key" ON "radiology_consumables"("tenant_id", "branch_id", "code");
CREATE INDEX "radiology_consumables_branch_active_idx" ON "radiology_consumables"("tenant_id", "branch_id", "active");
ALTER TABLE "radiology_consumables" ADD CONSTRAINT "radiology_consumables_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "radiology_consumables" ADD CONSTRAINT "radiology_consumables_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- --------------------------------------------------------------------------------- consumable moves
CREATE TABLE "radiology_consumable_moves" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "consumable_id" TEXT NOT NULL,
    "move_type" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "balance_after" INTEGER NOT NULL,
    "reason" TEXT,
    "study_id" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "radiology_consumable_moves_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "radiology_consumable_moves_type_chk" CHECK ("move_type" IN ('OPENING', 'RECEIPT', 'USAGE', 'ADJUSTMENT')),
    CONSTRAINT "radiology_consumable_moves_delta_chk" CHECK ("delta" <> 0),
    CONSTRAINT "radiology_consumable_moves_balance_chk" CHECK ("balance_after" >= 0),
    -- the sign follows the type: usage takes away, opening and receipt add, an adjustment may do either
    CONSTRAINT "radiology_consumable_moves_sign_chk" CHECK (
      ("move_type" = 'USAGE' AND "delta" < 0) OR ("move_type" IN ('OPENING', 'RECEIPT') AND "delta" > 0) OR "move_type" = 'ADJUSTMENT'
    ),
    -- an adjustment is never silent: it carries a written reason
    CONSTRAINT "radiology_consumable_moves_reason_chk" CHECK (
      "move_type" <> 'ADJUSTMENT' OR ("reason" IS NOT NULL AND char_length(btrim("reason")) BETWEEN 3 AND 300)
    )
);
CREATE UNIQUE INDEX "radiology_consumable_moves_tenant_id_id_key" ON "radiology_consumable_moves"("tenant_id", "id");
CREATE INDEX "radiology_consumable_moves_item_idx" ON "radiology_consumable_moves"("tenant_id", "consumable_id", "created_at");
ALTER TABLE "radiology_consumable_moves" ADD CONSTRAINT "radiology_consumable_moves_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "radiology_consumable_moves" ADD CONSTRAINT "radiology_consumable_moves_consumable_fkey"
  FOREIGN KEY ("tenant_id", "consumable_id", "branch_id") REFERENCES "radiology_consumables"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_consumable_moves" ADD CONSTRAINT "radiology_consumable_moves_creator_fkey"
  FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER radiology_consumable_moves_refuse_update BEFORE UPDATE ON radiology_consumable_moves FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER radiology_consumable_moves_refuse_delete BEFORE DELETE ON radiology_consumable_moves FOR EACH ROW EXECUTE FUNCTION radiology_refuse_row_change();
CREATE TRIGGER radiology_consumable_moves_refuse_truncate BEFORE TRUNCATE ON radiology_consumable_moves FOR EACH STATEMENT EXECUTE FUNCTION radiology_refuse_truncate();

-- ------------------------------------------------------------------------------- RLS and grants
ALTER TABLE "radiology_hospital_modalities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "radiology_hospital_modalities" FORCE ROW LEVEL SECURITY;
ALTER TABLE "radiology_scan_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "radiology_scan_profiles" FORCE ROW LEVEL SECURITY;
ALTER TABLE "radiology_consumables" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "radiology_consumables" FORCE ROW LEVEL SECURITY;
ALTER TABLE "radiology_consumable_moves" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "radiology_consumable_moves" FORCE ROW LEVEL SECURITY;

CREATE POLICY radiology_hospital_modalities_app_all ON radiology_hospital_modalities
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY radiology_scan_profiles_app_all ON radiology_scan_profiles
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY radiology_consumables_app_all ON radiology_consumables
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY radiology_consumable_moves_app_all ON radiology_consumable_moves
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE ON TABLE radiology_hospital_modalities TO hospigo_app;
GRANT SELECT, INSERT, UPDATE ON TABLE radiology_scan_profiles TO hospigo_app;
GRANT SELECT, INSERT, UPDATE ON TABLE radiology_consumables TO hospigo_app;
GRANT SELECT, INSERT ON TABLE radiology_consumable_moves TO hospigo_app;
GRANT ALL ON TABLE radiology_hospital_modalities TO hospigo_owner;
GRANT ALL ON TABLE radiology_scan_profiles TO hospigo_owner;
GRANT ALL ON TABLE radiology_consumables TO hospigo_owner;
GRANT ALL ON TABLE radiology_consumable_moves TO hospigo_owner;
