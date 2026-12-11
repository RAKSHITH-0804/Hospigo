Title: Pharmacy P16: OT / Emergency restock sale

## What this is

A patient pays for items the hospital already used. The bill says "Given to hospital department <name>" instead of to the patient. Record only: the stock movement carries the reference `DEPARTMENT_SUPPLY` so a future Stores module can move stock from it. A summary per department and medicine is available.

## What changes

- No new table (the sale kind, department name and permission are part of P10).
- API: `kind` filter on the bill list, `GET /pharmacy/sales/department-summary`.

## Who may do it

`department.supply` (admin); summary needs `sales.read`.

## How it was tested

API spec `pharmacy-department.endpoints.spec.ts`.

## Rules kept

- Money is integer paise; posted money is never edited or deleted (a mistake is a reversal entry).
- Every new tenant table has forced row level security; nothing is deleted, only switched off.
- No hospital name, size or colour is hardcoded; the words live in settings.
- Built as a local branch, not pushed. Merge in order P8 to P19.
