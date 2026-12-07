# Pharmacy module

The approved plan is [Hospigo_Pharmacy_Module_Plan_Revised.pdf](Hospigo_Pharmacy_Module_Plan_Revised.pdf) (approved 3 Dec 2026). It replaces any earlier Pharmacy plan or answer where they differ.

## Phases (plan, section 11)

| Phase      | Content                                                                                                                                                                                                              | Needs the manager? | Status                                         |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ---------------------------------------------- |
| P1         | Stock foundation in 5 PRs: **P1-0 scaffold with roles and access**, P1-1 medicine master (per hospital, composition field), P1-2 suppliers, P1-3 generic stock records and engine, P1-4 receive stock and stock list | No                 | **Current: P1-2 built** (P1-0 and P1-1 merged) |
| P1b        | Purchase orders and receiving against an order; supplier price history                                                                                                                                               | No                 | Next after P1                                  |
| P1c        | Stock transfer between branches with In Transit; opening stock import                                                                                                                                                | No                 | Later                                          |
| P2a        | Prescription inbox (with view log) and prescription printing                                                                                                                                                         | No                 | Later                                          |
| Billing PR | Bills without a visit, customer link, GST fields (effective-dated), discount, invoice series, payment modes with reference numbers                                                                                   | Yes                | Waits for the manager                          |
| P2b        | Dispense with stock, receipt and dosage labels                                                                                                                                                                       | After billing PR   | Later                                          |
| P3         | Counter sale, customers, purchase history, counters and cash close                                                                                                                                                   | After billing PR   | Later                                          |
| P4         | Returns with disposition, adjustment and stock audit screens, supplier returns, reports, alerts, dead stock, reorder suggestions, snapshots                                                                          | After P3           | Later                                          |
| P5         | Pharmacy bill and GST invoice print                                                                                                                                                                                  | After billing PR   | Later                                          |
| P6         | Stock check for the doctor: quantity available while prescribing (expired not counted, doctor's own branch); permission tick box, small read-only link from OPD to Pharmacy, only if Pharmacy is on                  | After main work    | Later                                          |

P1, P1b, P1c and P2a can start while the manager answers.

## What P1-0 gave us

- 15 permission codes (`pharmacy.*`), in `apps/api/prisma/seeds/modules/pharmacy.ts` only.
- Two starting sets, Pharmacist and PharmacyAdmin, as ticked-box role templates (`apps/api/src/modules/pharmacy-stock/pharmacy-roles.ts`). No code checks a role name.
- An empty `pharmacy-stock` API module with one guarded route, `GET /pharmacy/health` (module switch plus `pharmacy.stock.read`).
- An empty Pharmacy home at `/app/pharmacy` (module switch plus any Pharmacy permission), and a sign-in landing page (`/app/landing`) that sends Pharmacy-only staff there.
- Pharmacy shows in the sidebar only for people holding a Pharmacy permission.

## What P1-1 gave us (medicine master)

- `medicines` gained strength, unit, pack size, manufacturer, schedule (a label), HSN code and reorder level (migration `20261203100000_pharmacy_medicine_master`); existing rows got the defaults, OPD is unchanged.
- The branch subset: table `pharmacy_branch_medicines`, no row = on in every branch, a row with `enabled = false` hides the medicine in that branch.
- API `/pharmacy/medicines` (list, one, add, change, branch switch, export) in the `pharmacy-stock` module; reference: `docs/reference/api-pharmacy.md`.
- Excel upload of medicines with the seven new optional columns (an old file still works; a blank cell leaves an existing medicine as it is) and a Pharmacy upload page; the shared upload accepts `opd.masters.write` OR `pharmacy.masters.write`.
- A Medicines tab on the Pharmacy page. Decisions: `docs/decisions/decisions-p1-1.md`.

## What P1-2 gave us (suppliers)

- Table `pharmacy_suppliers` (migration `20261203110000_pharmacy_suppliers`): code unique per hospital and typed by the user, name, contact person, phone, email, address, GSTIN and drug licence (free text, no format check), active. Never deleted, only switched off.
- API `/pharmacy/suppliers` (list, one, add, change, export); reference: `docs/reference/api-pharmacy.md`.
- Excel upload (type `SUPPLIERS`, only with `pharmacy.masters.write`) and download; a Suppliers tab next to Medicines. Decisions: `docs/decisions/decisions-p1-2.md`.

## What P1-1b gave us (pack structure)

- A medicine has three levels: unit, pack (`units_per_pack`, named by `pack_unit`) and an optional box (`packs_per_box`), plus a `can_be_sold_loose` flag (migration `20261203120000_pharmacy_medicine_pack_structure`). Stock is always kept in the smallest unit.
- The pack structure cannot change once a medicine has stock (the lock is wired in P1-3).

## Rules for every later Pharmacy step

- Quantity in the smallest unit; `medicines.pack_size`; receive accepts packs or units and converts on the server; cost and MRP per pack in paise, unit price derived and never stored rounded.
- Supplier lives on the goods receipt and the movement, not on the batch.
- Movement types from the start: PURCHASE, SALE, RETURN, ADJUSTMENT, EXPIRED, WRITE_OFF, SUPPLIER_RETURN, TRANSFER_OUT, TRANSFER_IN.
- Batch quantity is trigger-maintained with a reconcile view; never negative; movements are append-only.
- The medicine master is one list per hospital; each branch can switch medicines off for itself (opt-out rows). Lab tests have no such subset today, so the pattern is new in P1-1.
- HSN code is an optional text field in P1; GST rates come with the billing PR.
- Pharmacy code never imports Radiology code (lint enforces it for `pharmacy-*` folders).

## What P1c(b) gave us (opening stock import)

- Tables `pharmacy_opening_imports` and `pharmacy_opening_import_rows` (migration `20261204090000_pharmacy_opening_import`); routes `/pharmacy/stock/opening-imports`; the **Opening stock** tab. One posted import per branch and financial year; undo as a whole while the stock has not moved. Decisions: `docs/decisions/decisions-p1c-opening-import.md`.

## What P2a(a) gave us (prescription inbox)

- Module `pharmacy-prescriptions`, tables `pharmacy_rx_line_states` and `pharmacy_rx_view_log`, routes `/pharmacy/prescriptions`, the **Prescriptions** tab; validity days as a pharmacy setting. Decisions: `docs/decisions/decisions-p2a-prescription-inbox.md`.

## What P2a(b) gave us (prescription printing)

- `print-data` route, the pharmacy print page on the existing PRESCRIPTION template, print holders can find and open prescriptions. Decisions: `docs/decisions/decisions-p2a-prescription-print.md`.

## What P1c(a) gave us (branch transfers)

- Tables `pharmacy_transfers`, `pharmacy_transfer_lines`, `pharmacy_notices`; routes `/pharmacy/transfers` and `/pharmacy/notices`; the **Transfers** tab. In Transit until the receiving branch confirms; a shortfall is flagged to both branches. Decisions: `docs/decisions/decisions-p1c-branch-transfers.md`.

## What P1b gave us (purchase orders)

- Tables `pharmacy_purchase_orders`, `pharmacy_purchase_order_lines`, `pharmacy_po_receipt_lines`, `pharmacy_po_counters`; routes `/pharmacy/purchase-orders` and the supplier price history; the **Purchase orders** tab. Approval before sending is a setting (off), the number format is a setting. Decisions: `docs/decisions/decisions-p1b-purchase-orders.md`.

## What P6 gave us (doctor stock check)

- Permission `pharmacy.stock.check`, route `/pharmacy/stock/availability`, and a read-only stock line in the OPD prescription box (only when Pharmacy is on). Decisions: `docs/decisions/decisions-p6-doctor-stock-check.md`.

## What P4(b) gave us (remaining stock screens)

- A Stock changes tab: write-off, expired disposal, supplier returns and the stock audit, through the stock engine, each telling the branch. Tables `pharmacy_supplier_returns(+_lines)` and `pharmacy_stock_audits(+_lines)`. Decisions: `docs/decisions/decisions-p4b-stock-screens.md`.

## What Parts 8 to 19 gave us (billing, 8 Dec 2026, API only; stacked local branches P8 to P19)

- **P8** business profile per branch (legal name, address, GSTIN, drug licences, number formats), billing settings (rounding, GST on discount, paper, text width). **P9** GST rate (nullable) and expiry stop window per medicine, bulk GST, missing-GST, low-stock and near-expiry lists, GST in the medicine import.
- **P10** counter sale: quote, sale (idempotent), batches by earliest expiry, split payment, price change with a reason, H1/X register, prescription sales, the pharmacy ledger (own tables, triggers only). **P11** bill print data (A4, A5, plain text). **P12** customers, credit for staff and IPD only, dues, settlement receipts, dues export. **P13** offers and ad-hoc discounts. **P14** returns, credit notes, refunds. **P15** counters, shifts, cash closing. **P16** department supply summary. **P17** old data import (templates with a help sheet, more heading names, PDF/Word refused clearly). **P18** reports and the home summary. **P19** 429 message, smoke test, Postman collection.
- Decisions, what is not built (the web screens) and the open manager questions: `docs/decisions/decisions-pharmacy-billing.md`. Routes: `docs/reference/api-pharmacy.md`.
