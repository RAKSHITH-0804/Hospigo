Title: Pharmacy P18: admin reports and the Pharmacy home summary

## What this is

Paginated admin reports: daily sales (with returns and net), by payment mode, GST summary by rate for filing (bills less credit notes, CGST and SGST halves, Excel download), returns, discounts, price changes, stock value, and the Schedule H1/X register. A home summary with real numbers only, each block only for people who may see it. Reports for near-expiry, low stock, dues and cash closing are the lists of P9, P12 and P15.

## What changes

- No migration. Reports are SQL over the existing tables; totals are computed in the database over the whole range.
- API: `/pharmacy/reports/*`, `/pharmacy/home-summary`.

## Who may do it

`reports.read` (admin) for the reports; `register.read` for the register; the home summary needs any one of the pharmacy read rights.

## How it was tested

API spec `pharmacy-reports.endpoints.spec.ts` (totals reconcile with the bills and the ledger).

## Rules kept

- Money is integer paise; posted money is never edited or deleted (a mistake is a reversal entry).
- Every new tenant table has forced row level security; nothing is deleted, only switched off.
- No hospital name, size or colour is hardcoded; the words live in settings.
- Built as a local branch, not pushed. Merge in order P8 to P19.
