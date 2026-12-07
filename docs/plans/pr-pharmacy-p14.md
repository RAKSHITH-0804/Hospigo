Title: Pharmacy P14: returns, credit notes and refunds

## What this is

Return against the original bill (partial, loose allowed), reason required, own permission, credit note number, refund by mode, stock back to the same batch, damaged or expired stock straight on to write-off. No day limit unless a setting says so. A return writes a CHARGE_REVERSAL and, if money goes back, a REFUND ledger row, by trigger.

## What changes

- Migration `20261208140000_pharmacy_returns`: returns, return lines, return refunds with triggers (never more than sold, never more than overpaid, return equals its parts).
- API: `POST /pharmacy/sales/:id/returns`, `GET /pharmacy/returns`, `/returns/:id`, `/returns/:id/print-data`, `/sales/:id/returns`.
- Settings `return_max_days` (default none) and `return_needs_approval` (default off: when on, only a holder of `returns.approve` completes a return).

## Who may do it

`returns.create` (Pharmacist and admin), `returns.approve` (admin), `sales.read` to list.

## How it was tested

API spec `pharmacy-returns.endpoints.spec.ts` (credit bills, expiry, races, replay, day limit, approval).

## Rules kept

- Money is integer paise; posted money is never edited or deleted (a mistake is a reversal entry).
- Every new tenant table has forced row level security; nothing is deleted, only switched off.
- No hospital name, size or colour is hardcoded; the words live in settings.
- Built as a local branch, not pushed. Merge in order P8 to P19.
