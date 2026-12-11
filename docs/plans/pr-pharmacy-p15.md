Title: Pharmacy P15: counters, shifts and cash closing

## What this is

Per counter and user: open a shift with a float, take money inside it, close it with the counted amount per payment mode against what the system expected; a difference needs a reason. One open shift per counter and per user. An admin sees every shift. Optional setting to sell only inside an open shift.

## What changes

- Migration `20261208150000_pharmacy_cash_closing`: counters, shifts, shift counts; `shift_id` on sales, payments, refunds; a shared-lock trigger so a close never misses an in-flight payment.
- API: `/pharmacy/counters`, `/pharmacy/shifts` (open, current, list, one, close).
- The counted amounts are what was collected in the shift by mode; the float is recorded apart (decision recorded).

## Who may do it

`shift.use`, `shift.review` (admin).

## How it was tested

API spec `pharmacy-shifts.endpoints.spec.ts`.

## Rules kept

- Money is integer paise; posted money is never edited or deleted (a mistake is a reversal entry).
- Every new tenant table has forced row level security; nothing is deleted, only switched off.
- No hospital name, size or colour is hardcoded; the words live in settings.
- Built as a local branch, not pushed. Merge in order P8 to P19.
