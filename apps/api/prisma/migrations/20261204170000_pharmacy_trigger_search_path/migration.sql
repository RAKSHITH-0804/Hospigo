-- Pharmacy review fix (item 4): pin search_path on every Pharmacy trigger function that did not have it.
--
-- These guards run as the caller (SECURITY INVOKER), so the risk is small, but an unpinned function resolves names
-- through the caller's search_path. ALTER FUNCTION pins it to pg_catalog, public (the same setting the SECURITY DEFINER
-- functions already carry). The bodies are NOT redefined: nothing about what a guard allows or refuses changes.
-- A catalog test (pharmacy-function-safety-db.spec.ts) fails when any Pharmacy trigger function has no pinned path.
-- The four small pure functions (entry factor, financial year, is expired, scale paise) read no table and are left alone.

ALTER FUNCTION pharmacy_notices_guard() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_opening_import_rows_guard() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_opening_imports_guard() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_opening_imports_refuse_delete() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_po_receipt_lines_guard() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_purchase_order_lines_guard() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_purchase_orders_guard() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_receipt_check() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_receipt_rows_before_insert() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_refuse_mutation() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_refuse_row_change() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_refuse_truncate() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_rx_line_states_guard() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_stock_audit_lines_guard() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_stock_audits_guard() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_stock_batches_before_insert() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_stock_batches_before_update() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_supplier_returns_immutable() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_transfer_lines_guard() SET search_path = pg_catalog, public;
ALTER FUNCTION pharmacy_transfers_guard() SET search_path = pg_catalog, public;
