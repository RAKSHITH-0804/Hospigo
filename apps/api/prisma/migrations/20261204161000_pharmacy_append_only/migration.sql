-- Pharmacy hardening (independent audit finding L4): three records that were append-only only because the application
-- login has no UPDATE or DELETE grant. The owner login could still edit them. They are now refused in the database for
-- everybody, the owner included (the same idea as audit_logs and the supplier returns).
--
-- pharmacy_rx_view_log      who opened or printed a prescription: never updated, never deleted, never truncated.
-- pharmacy_po_receipt_lines the link between a goods receipt line and an order line: the same.
-- pharmacy_opening_import_rows  the rows of an opening import: they may only be touched while the import is still a
--                           PREVIEW (nothing is posted yet); once it is POSTED or UNDONE they are fixed. Never truncated.
--
-- A posted or undone import itself can no longer be deleted either (a PREVIEW import still can, with its rows).
-- No grant changes (the application login still has no UPDATE or DELETE on these tables).

CREATE FUNCTION pharmacy_refuse_row_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%: a record that was written is never changed or deleted', TG_TABLE_NAME
    USING ERRCODE = 'check_violation';
END $$;

-- the truncate refusal is pharmacy_refuse_truncate(), created with the stock rules (20261203140000)

CREATE TRIGGER pharmacy_rx_view_log_refuse_change BEFORE UPDATE OR DELETE ON "pharmacy_rx_view_log"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_rx_view_log_refuse_truncate BEFORE TRUNCATE ON "pharmacy_rx_view_log"
  FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();

CREATE TRIGGER pharmacy_po_receipt_lines_refuse_change BEFORE UPDATE OR DELETE ON "pharmacy_po_receipt_lines"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_po_receipt_lines_refuse_truncate BEFORE TRUNCATE ON "pharmacy_po_receipt_lines"
  FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();

CREATE FUNCTION pharmacy_opening_import_rows_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status TEXT;
BEGIN
  SELECT status INTO parent_status FROM pharmacy_opening_imports
   WHERE tenant_id = OLD.tenant_id AND id = OLD.import_id FOR SHARE;
  -- a NULL parent is the cascade of an import that was deleted (only a PREVIEW import can be, see below)
  IF parent_status IS NOT NULL AND parent_status <> 'PREVIEW' THEN
    RAISE EXCEPTION 'pharmacy_opening_import_rows: the rows of a posted import are never changed or deleted'
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pharmacy_opening_import_rows_guard BEFORE UPDATE OR DELETE ON "pharmacy_opening_import_rows"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_opening_import_rows_guard();
CREATE TRIGGER pharmacy_opening_import_rows_refuse_truncate BEFORE TRUNCATE ON "pharmacy_opening_import_rows"
  FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();

-- An import that was posted (or undone) is never deleted, so its rows cannot disappear with it either.
CREATE FUNCTION pharmacy_opening_imports_refuse_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'PREVIEW' THEN
    RAISE EXCEPTION 'pharmacy_opening_imports: a posted import is never deleted' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER pharmacy_opening_imports_refuse_delete BEFORE DELETE ON "pharmacy_opening_imports"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_opening_imports_refuse_delete();
