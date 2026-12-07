Title: Pharmacy P12: customers, credit and dues

## What this is

Credit only for hospital staff and IPD patients an admin marked credit-allowed (OPD patients and walk-ins always pay in full, enforced in the API and the database). Part payment only for them. Dues list with ageing, settlement receipts (oldest bill first, split payment), optional credit limit (per customer, or a hospital default), Excel export of dues for payroll.

## What changes

- Migration `20261208120000_pharmacy_credit_dues`: `pharmacy_due_receipts`, `due_receipt_id` on payments, default credit limit setting.
- API: `/pharmacy/customers` (list, add, change), `/pharmacy/dues` (list, one customer, settle, receipt, export).
- IPD is a text reference today (`ipd_ref`); an admission link can be added when the IPD module exists.

## Who may do it

`customers.write` (admin), `customers.read` (pharmacist), `credit.sell`, `credit.settle`; dues export needs `sales.read`.

## How it was tested

API spec `pharmacy-credit.endpoints.spec.ts` (settlement to the paisa, replay, concurrent settlement, limits, staff who left).

## Rules kept

- Money is integer paise; posted money is never edited or deleted (a mistake is a reversal entry).
- Every new tenant table has forced row level security; nothing is deleted, only switched off.
- No hospital name, size or colour is hardcoded; the words live in settings.
- Built as a local branch, not pushed. Merge in order P8 to P19.
