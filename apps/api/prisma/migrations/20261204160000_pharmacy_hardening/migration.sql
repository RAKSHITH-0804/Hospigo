-- Pharmacy hardening (independent audit findings M1, M2, L2). Three guards that the first versions left loose. The
-- earlier migrations are already pushed, so every change here is new (nothing is edited in place).
--
-- M1: composite foreign keys (the same pattern as every other table) for the people and the medicine of an opening
--     import: created_by, posted_by and undone_by point at users of the SAME hospital, medicine_id on a row at a medicine
--     of the same hospital. ON DELETE RESTRICT, ON UPDATE CASCADE.
-- M2: the status guard of pharmacy_opening_imports now also protects the columns the application login may update:
--     file_name never changes; period and posted_by and posted_at are set only on the move PREVIEW -> POSTED;
--     undone_by and undone_at only on the move POSTED -> UNDONE (and nothing on the other move).
-- L2: a transfer line changes only while its transfer is IN_TRANSIT (the comment of the first version said so, the
--     trigger only checked that the received quantity was empty). The parent row is share-locked while the line changes.
--
-- No grant changes. No new table.

-- M1 ---------------------------------------------------------------------------------------------------------------
ALTER TABLE "pharmacy_opening_imports"
  ADD CONSTRAINT "pharmacy_opening_imports_created_by_fkey"
    FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_opening_imports_posted_by_fkey"
    FOREIGN KEY ("tenant_id", "posted_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_opening_imports_undone_by_fkey"
    FOREIGN KEY ("tenant_id", "undone_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_opening_import_rows"
  ADD CONSTRAINT "pharmacy_opening_import_rows_medicine_fkey"
    FOREIGN KEY ("tenant_id", "medicine_id") REFERENCES "medicines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- M2 ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pharmacy_opening_imports_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT ((OLD.status = 'PREVIEW' AND NEW.status = 'POSTED') OR (OLD.status = 'POSTED' AND NEW.status = 'UNDONE')) THEN
    RAISE EXCEPTION 'pharmacy_opening_imports: status cannot move from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.branch_id <> OLD.branch_id
     OR NEW.file_name <> OLD.file_name OR NEW.file_sha256 <> OLD.file_sha256 OR NEW.total_rows <> OLD.total_rows
     OR NEW.error_rows <> OLD.error_rows OR NEW.total_paise <> OLD.total_paise OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'pharmacy_opening_imports: only the status columns can change' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'PREVIEW' THEN
    -- posting: the period and who and when are set now; nothing about an undo yet
    IF NEW.undone_by IS NOT NULL OR NEW.undone_at IS NOT NULL THEN
      RAISE EXCEPTION 'pharmacy_opening_imports: undone_by and undone_at are set only when the import is undone'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    -- undoing: who posted it, when, and for which year stay exactly as they were
    IF NEW.period IS DISTINCT FROM OLD.period OR NEW.posted_by IS DISTINCT FROM OLD.posted_by
       OR NEW.posted_at IS DISTINCT FROM OLD.posted_at THEN
      RAISE EXCEPTION 'pharmacy_opening_imports: period, posted_by and posted_at are set only when the import is posted'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- L2 ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pharmacy_transfer_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status TEXT;
BEGIN
  SELECT status INTO parent_status FROM pharmacy_transfers
   WHERE tenant_id = NEW.tenant_id AND id = NEW.transfer_id FOR SHARE;
  IF parent_status IS DISTINCT FROM 'IN_TRANSIT' THEN
    RAISE EXCEPTION 'pharmacy_transfer_lines: a line changes only while its transfer is in transit' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.quantity_received IS NOT NULL THEN
    RAISE EXCEPTION 'pharmacy_transfer_lines: the received quantity is set once' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.transfer_id <> OLD.transfer_id
     OR NEW.line_no <> OLD.line_no OR NEW.medicine_id <> OLD.medicine_id OR NEW.source_batch_id <> OLD.source_batch_id
     OR NEW.batch_number <> OLD.batch_number OR NEW.expiry_date <> OLD.expiry_date
     OR NEW.units_per_pack <> OLD.units_per_pack OR NEW.cost_per_pack_paise <> OLD.cost_per_pack_paise
     OR NEW.mrp_per_pack_paise <> OLD.mrp_per_pack_paise OR NEW.quantity_sent <> OLD.quantity_sent THEN
    RAISE EXCEPTION 'pharmacy_transfer_lines: only the received quantity can change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
