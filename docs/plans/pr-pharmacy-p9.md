Title: Pharmacy P9: GST and expiry window per medicine, bulk GST, alert lists

## What this is

A medicine now has a GST rate (`gst_rate_bp`, nullable: NULL = not set and the counter refuses the sale, 0 = a real 0% rate) and an optional expiry stop window in months (default 3 from settings). Admin can set GST for many medicines at once. The Excel import accepts `GST %` and `Expiry stop months` (new columns at the end, so old files still work).

## What changes

- Migration `20261208100000_pharmacy_medicine_settings` (no default on `gst_rate_bp`, so every existing medicine starts as NULL).
- API: bulk GST `PATCH /pharmacy/medicines-gst/bulk`; lists `GET /pharmacy/alerts/missing-gst`, `/low-stock`, `/near-expiry`.
- Pure expiry-window helper (calendar months, 31 Aug + 1 month = 30 Sep).

## Who may do it

Bulk GST needs `masters.write`; missing-GST list needs `masters.read`; stock alerts need `stock.read`.

## How it was tested

API specs `pharmacy-medicine-billing.endpoints.spec.ts` and the import spec (GST column, blank cell leaves the rate alone, bad values become exceptions).

## Rules kept

- Money is integer paise; posted money is never edited or deleted (a mistake is a reversal entry).
- Every new tenant table has forced row level security; nothing is deleted, only switched off.
- No hospital name, size or colour is hardcoded; the words live in settings.
- Built as a local branch, not pushed. Merge in order P8 to P19.
