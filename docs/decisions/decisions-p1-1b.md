# Decisions, Pharmacy P1-1b (medicine pack structure)

Branch `feature/pharmacy-p1-1b-pack-structure`, from `develop` at `d806b1c`. First of four stacked PRs (P1-1b, P1-3, P1-4a, P1-4b). One migration: `20261203120000_pharmacy_medicine_pack_structure`.

## What changed

1. `pack_size` is renamed `units_per_pack` (database, API, Excel, web, tests, Postman). The value of every existing row is kept. An old Excel file with the heading **Pack size** still works (the heading is an alias).
2. New columns: `packs_per_box` (optional box level, from 1), `pack_unit` (the name of the pack, a code from a list the API owns and returns as `packUnits`; the words are in the web copy), `can_be_sold_loose` (a flag only: selling arrives in a later phase).
3. **Rule for the loose flag of existing medicines (stated as asked):** a medicine whose pack holds more than one unit (`units_per_pack > 1`) becomes `can_be_sold_loose = true`; a single-unit pack (bottle, tube, inhaler) becomes `false`. The same rule is the default for a medicine added later or uploaded from Excel when the flag is not given. The database keeps the two in step: a pack of one unit can never be sold loose; changing a medicine to one unit per pack switches the flag off by itself.
4. API: `POST` and `PUT /pharmacy/medicines` take the new fields; the list answer carries `packUnits`. Excel import and export carry three new columns (Packs per box, Pack unit, Sold loose, last in the file); a blank cell leaves an existing medicine as it is.
5. Web: the medicine form has Pack name, Packs per box and Can be sold loose (it follows the units per pack until you touch it); the list shows for example "Strip of 15 · Box of 10 packs · sold loose".
6. **The lock after stock is a hook here:** `PharmacyMedicinesService.hasStockBatches` returns false until the stock tables exist (PR 2, P1-3), which replaces its body with a lookup in `pharmacy_stock_batches` and adds a database trigger. The structure fields are `unit`, `unitsPerPack` and `packsPerBox`; the pack name and the loose flag stay editable. The Excel upload must refuse the same change per row (wired in PR 2).

## Tests

API: `pharmacy-medicines.pack.endpoints.spec.ts` (new, 9), database spec (pack structure, checks and grants), imports spec (old heading alias, box and loose columns, bad values, loose rule), existing specs renamed. Web: medicine screen pack tests. Postman folder "8 Pack structure". Browser spec updated (three levels).

## Not done

No stock, no receipt, no selling (PR 2 onward).
