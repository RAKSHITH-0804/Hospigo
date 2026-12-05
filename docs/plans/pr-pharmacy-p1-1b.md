# PR 1 of 4: medicine pack structure (base: `develop`)

**Title:** `feat(pharmacy): P1-1b medicine pack structure (unit, pack, box, loose flag)`

## What this is

First of four stacked PRs (P1-1b, P1-3, P1-4a, P1-4b). A medicine now has three levels: the unit (tablet, ml), the pack (`units_per_pack`, named by `pack_unit`) and an optional box (`packs_per_box`), plus a `can_be_sold_loose` flag (a flag only: selling comes later). Stock is always kept in the smallest unit.

## What changed

- Migration `20261203120000_pharmacy_medicine_pack_structure`: `pack_size` is renamed `units_per_pack` (values kept); new `packs_per_box` (optional, from 1), `pack_unit` (a code from an API list), `can_be_sold_loose`; two CHECKs; grants restated.
- **Rule for existing rows (loose flag):** a medicine whose pack holds more than one unit is sold loose, a single-unit pack is not. The same rule is the default for a new medicine or an Excel row that does not say. A pack of one unit can never be sold loose.
- API `POST` and `PUT /pharmacy/medicines` take the new fields; the list answer carries `packUnits`.
- Excel: three optional columns last (Packs per box, Pack unit, Sold loose); an old file with the heading "Pack size" still works; a blank cell leaves an existing medicine as it is.
- Web: pack name, packs per box and "can be sold loose" in the medicine form; the list shows "Strip of 15 · Box of 10 packs · sold loose".
- **Hook, not yet a lock:** `PharmacyMedicinesService.hasStockBatches` (always false until the stock tables exist) is where PR 2 wires the lock "pack structure cannot change once the medicine has stock".

## Deploy

`npm run prisma:migrate -w @hospigo/api`. No new env keys, no new permission code.

## Tests (before to after)

API 1346 to 1361 tests (109 to 110 suites); web 2126 to 2130; Postman medicines 54 requests, 92 assertions, 0 failed; browser medicines and landing specs 12 passed. Lint and format clean.

## Not done

No stock, no receipts, no selling (PRs 2 to 4).
