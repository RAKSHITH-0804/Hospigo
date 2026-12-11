Title: Pharmacy P11: bill print data (A4, A5, plain text)

## What this is

Everything a bill print needs in one answer: header with pharmacy name, address, licences and GSTIN, bill number, date, time, patient, doctor; columns Qty, Particulars, Mfr, Batch, Exp, Rate, GST %, Amount; GST, total, round-off, billed by, footer text. A plain-text monospace layout (width from settings) is rendered on the server for dot-matrix continuous paper printed from the browser. A second print says DUPLICATE and every print is logged.

## What changes

- No migration. `GET /pharmacy/sales/:id/print-data?layout=A4|A5|TEXT`.
- Pure text renderer with aligned columns and wrapping; tested at 60, 80, 96 and 132 characters.
- Not built: a raw-print helper (later option, as agreed).

## Who may do it

The person who made the bill, or anyone with `sales.read`.

## How it was tested

API spec `pharmacy-bill-print.endpoints.spec.ts`, renderer spec.

## Rules kept

- Money is integer paise; posted money is never edited or deleted (a mistake is a reversal entry).
- Every new tenant table has forced row level security; nothing is deleted, only switched off.
- No hospital name, size or colour is hardcoded; the words live in settings.
- Built as a local branch, not pushed. Merge in order P8 to P19.
