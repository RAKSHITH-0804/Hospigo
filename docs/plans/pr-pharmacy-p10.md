Title: Pharmacy P10: counter sale, quote and the pharmacy ledger

## What this is

The counter. A quote prices a basket (loose, strip, box; earliest expiry suggested; MRP includes GST and the bill shows rate, GST % and amount). A sale writes the bill, lines, stock movements, payments and register entries in one transaction and is idempotent. Pharmacy money has its own tables and ledger, apart from the hospital bills.

## What changes

- Migration `20261208110000_pharmacy_sales`: customers, sales, sale lines, payments, ledger (written only by triggers), Schedule H1/X register. Forced RLS, append-only triggers, deferred check that a sale equals its lines and that every H1/X line has its register row.
- Stock engine: new `sellFromBatch` (a named batch, expiry stop window) next to the existing issue/restore.
- API: `POST /pharmacy/sales/quote`, `POST /pharmacy/sales`, `GET /pharmacy/sales`, `GET /pharmacy/sales/:id`, `GET /pharmacy/counter/medicines`, `GET /pharmacy/counter/payment-modes`, `GET /pharmacy/customers/:id/purchases`.
- A price change is allowed to the Pharmacist with a reason only (no approval), never above the printed MRP; original price, new price, reason and user are kept.
- A prescription sale takes patient, doctor and date from the prescription and marks the lines given.

## Who may do it

Selling needs `sales.write` (walk-in) or `dispense.write` (prescription); a pharmacist opens only the bills they made; lists and totals need `sales.read` (admin).

## How it was tested

API spec `pharmacy-sales.endpoints.spec.ts` (22 tests: arithmetic, batches, stop window, races, replay, credit, H1/X, prescription, append-only), pure pricing spec, database spec.

## Rules kept

- Money is integer paise; posted money is never edited or deleted (a mistake is a reversal entry).
- Every new tenant table has forced row level security; nothing is deleted, only switched off.
- No hospital name, size or colour is hardcoded; the words live in settings.
- Built as a local branch, not pushed. Merge in order P8 to P19.
