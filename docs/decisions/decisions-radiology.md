# Decisions: Radiology (16 Dec 2026)

Plan: `docs/modules/radiology/plan.md`. Local commits on three stacked branches, nothing pushed. This file grows with each branch.

## PR1 (`feature/radiology-r0-r2`): R0 scaffold, R1 catalogue, R2 orders

### Decided while building (not in the plan, or different from it)

- **Admin permissions.** Pharmacy does not exclude any of its codes from Super Admin or Admin, so they already receive every Pharmacy code. Radiology does the same, and only `radiology.report.replace` is added to both exclusion lists. The existing roles spec lists were updated deliberately.
- **A fourth starting set, `RADIOLOGY_COUNTER`** (dashboard, orders, bills), so a reception person can be made a Radiology counter in one click. Billing still needs the OPD collect permission until R3 decides otherwise.
- **The modality check stays in the API.** `charge_items_modality_chk` only demands a modality text of 1 to 40 characters, so the three new kinds (Mammography, DEXA, Fluoroscopy) needed no database change. The single list is `RADIOLOGY_MODALITY_CODES` in `radiology.config.ts`; `masters-admin` reads it from there.
- **No separate scan search for doctors.** The doctor's Tests box already searches the tests list; it now asks for `withCategory=true` and marks a scan with "Scan · X-ray". A second box would have clobbered the doctor's tests because the save replaces the whole set.
- **Minimal touches of other modules** (regression test: `opd-investigations.regression.endpoints.spec.ts`):
  - `investigations.service.ts`: a `TestScope` (`ALL`, `LAB_ONLY`, `RADIOLOGY_ONLY`). Default `ALL` is what OPD did before. When Radiology is on for the branch the OPD pending list and the OPD bill use `LAB_ONLY`, so the lab desk never bills a scan; Radiology uses `RADIOLOGY_ONLY`. A hospital that never switched Radiology on behaves exactly as before.
  - The test search and the visit's tests list take an optional `withCategory=true`; without it the answers are key for key the same as before.
  - `imports`: one new list type `RADIOLOGY_SCANS`, opened by `radiology.import` only (not by `opd.masters.write`).
  - `indigo`: two routes (`GET` and `PUT /indigo/hospitals/:id/radiology/modalities`) in their own controller and service; permission `hq.modules`, hospital must hold the Radiology module, audited.
  - `staff.config.ts`, `app.module.ts`, `system-roles.ts`: one-line registrations.
- **Indigo's switch** writes through the hospital's own database door (the HQ database role has no grant on Radiology tables), like the starter masters.
- **Prices.** A scan's price is set through the existing OPD price history (`PricesService.changeChargeItemPriceInTx`): a new price is a new version, an unchanged price makes none, bills keep the price they were made at.
- **Contrast and film counts** change in ONE conditional `updateMany` (the database row lock queues two corrections; a change that would go below zero changes nothing), then a move row is appended. No raw SQL (the safety-net scan forbids it).
- **Low stock** means: active, a level above 0, and count at or under the level. A level of 0 never alerts.
- **Sidebar.** Radiology has its own page `/app/radiology` and its own sidebar mode; the "Lab and radiology" placeholder (`/app/lab`, module LAB) is unchanged. A person who holds only Pharmacy and Radiology permissions no longer sees the shared IPD and Lab placeholders.
- **Settings.** A new group Radiology: Scans and prices, Contrast and film, Upload scan list. A person with a Radiology set-up permission reaches them without `hospital.settings.read` (like the Pharmacy Admin).
- **Dev data (`npm run dev:reset`).** Nandavana gets four invented Radiology people (a radiologist, a technician, a counter and an admin), the kinds X-ray, USG, CT and MRI, five scans with prices (the chest and knee X-rays and the abdomen ultrasound of the tests list are moved to Radiology), and four contrast and film items per branch. No order, bill or report is invented. The real-hospital starter script creates nothing for Radiology.

### Self-review (permissions, RLS, migrations, money)

Attacked and covered by tests: no token (401), no Radiology permission (403), module off for the branch even with every code (403), another hospital's scan or item (404), another branch's stock, a technician and a counter person writing the catalogue (403), the HQ routes with a hospital token (401), an admin uploading a lab list (403), unknown or hostile input (unknown field, bad code, markup in a name, negative or decimal price), the same code in another letter case, two corrections at the same moment (five at once, balances chain), a count below zero, an adjustment without a reason (also directly in the database), UPDATE, DELETE and TRUNCATE on the move history (refused by triggers), RLS from the application door (nothing visible without a tenant), audit rows holding ids and numbers only.

Not covered here (later steps): refund after a scan is done, consent before the scan, report file rules, report views, WhatsApp.

### What this branch does not do

Billing a scan (R3), the work list (R4), reports (R5), sharing (R6), totals (R7). Until R3 lands, a scan ordered in a hospital that has Radiology on waits on the Radiology list and cannot be billed anywhere (the lab desk skips it by design).
