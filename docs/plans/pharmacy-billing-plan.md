# Pharmacy billing and the rest: plan (Parts 8 to 19)

Status: **APPROVED 8 Dec 2026 with the changes in section 8. Building.** Written 8 Dec 2026 on `develop` at `ca94463` (clean, equal to `origin/develop`, no unpushed migrations).
Sukshema (visit of 7 Dec) is only a reference: every hospital-specific thing below is a setting.

## 0. What already exists (so we do not redo it)

- Stock engine (`pharmacy-stock/engine`): `issue` (earliest expiry first, idempotent), `issueFromBatch` (pharmacist picks a batch), `restore` (back to the same batch), `writeOff`, `adjust`, `onHand`. Movements are append-only and trigger-checked. **Sales and returns will go through this engine; no new stock code.**
- Batches keep `mrp_per_pack_paise` and `cost_per_pack_paise`; stock is in the smallest unit; `units_per_pack`, `packs_per_box`, `can_be_sold_loose` exist on the medicine.
- Medicine already has `schedule` (enum NONE, H, H1, **NARCOTIC**), `hsn_code`, `reorder_level`, `manufacturer`. No GST rate, no expiry window yet.
- `pharmacy_settings` (one row per hospital): expiring-soon days, Rx valid days, PO settings. Permission codes `pharmacy.sales.write`, `dispense.write`, `customers.read`, `returns.approve`, `reports.read`, `settings.write` exist but nothing uses the sales ones yet. Pharmacist and Pharmacy Admin role templates exist; Super Admin and Admin get every Pharmacy code automatically.
- Prescription inbox (`pharmacy_rx_line_states`), PO number counters (`pharmacy_po_counters`, FY format), import batch engine with MEDICINES and SUPPLIERS uploads and the opening stock import, Pharmacy rate limit guard (upload 10/min, export 20/min, write 120/min, Redis), Playwright set in `e2e/` (not in CI; runs on `hospigo_test` stack).
- The OPD money tables (`bills`, `payments`, `ledger_entries`) are tied to an OPD visit (`visit_id` required, `bill_type` CONSULTATION or INVESTIGATION) and to the hospital-wide `BILL/RECEIPT/REFUND` counters. **Pharmacy needs its own money tables** (decision D1 below). This also gives "pharmacy money separate from hospital money" for free.

## 1. Decisions I made that you should check (D) and doubts (Q)

| #   | What                                                                                                                                                                                                                                                                                     | Why                                                                                                                                                                                         |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Pharmacy gets its **own** sale, payment and ledger tables (`pharmacy_sales`, `_sale_lines`, `_sale_payments`, `_ledger_entries`), same pattern as OPD (append-only, ledger written only by triggers), not a reuse of `bills`.                                                            | `bills` needs an OPD visit and shares counters and reports with the hospital. A separate business must have separate numbers, ledger and reports. Reusing it would mix the money.           |
| D2  | Your text says "Schedule H1/X". The enum today has `NARCOTIC`, not `X`. I plan **no migration**: the code `NARCOTIC` is shown as "X" in the copy file, and the register report covers H1 + NARCOTIC.                                                                                     | Avoids a migration on an enum already pushed. **Q1: confirm "X" = NARCOTIC, or do you want a real new value?**                                                                              |
| D3  | GST rate is stored **per medicine** (current rate) and **copied onto each sale line** (rate, HSN, amounts). Changing the rate never changes an old bill. A rate change is audited (field names only). No effective-dated rate table in this release.                                     | The README said "GST effective-dated". A snapshot on the line gives the same protection for bills with much less. **Q2: is a snapshot enough, or does the manager need dated rate tables?** |
| D4  | Pharmacy bill/credit-note/receipt numbers: own counter table per business profile (like `pharmacy_po_counters`), format string with `{FY}` and `{SEQ:n}` from settings, optional prefix per branch. Not the OPD `NumberSeriesKind`.                                                      | Separate series per legal entity; gap-free by locking the counter row in the same transaction as the sale.                                                                                  |
| D5  | Hospital staff (reception, doctor, nurse) never see pharmacy sales because every pharmacy sale/report route needs a `pharmacy.*` code they do not hold, and OPD reports read only OPD tables. A test proves both.                                                                        | Deny by default, API enforced.                                                                                                                                                              |
| D6  | A Pharmacist sees only: their own counter screen, the bill just made, and the customer purchase history (`customers.read`). Sales lists, totals, profit and reports need new `pharmacy.sales.read` (Admin templates only).                                                               | Your "pharmacist sees only what is needed to bill".                                                                                                                                         |
| D7  | Discount, offers, returns, price change, credit, cash closing, H1 register each get **their own permission code** (list in section 3). Super Admin / Admin get all automatically; Pharmacy Admin template gets them; Pharmacist template gets only the ones a counter needs (see table). | Review gate "permissions".                                                                                                                                                                  |
| D8  | Dot-matrix bill = a plain-text page (monospace, fixed number of characters per line from a setting, default 80) printed from the browser. Raw printing helper is a later option, not built.                                                                                              | As you asked.                                                                                                                                                                               |
| D9  | Prescription-linked sale marks the Rx line as dispensed through the existing `pharmacy_rx_line_states`; the sale line stores `prescription_item_id`.                                                                                                                                     | Reuses the inbox.                                                                                                                                                                           |
| Q3  | **Price change at counter "existing rule"**: I could not find the written rule in the repo (only the PDF plan, which I cannot search). I will read the PDF at build time; if it says something different from "allowed with a reason, audited", I stop and ask.                          |
| Q4  | GST on discounted price (Part 13): default **on the price after discount** (the legal rule for a discount known at billing) as a setting `gst_on_discounted_price` (default true). Manager to confirm.                                                                                   |
| Q5  | Rounding rule applies to the **bill total only** (round-off shown as its own line, kept in paise, never hidden inside a line).                                                                                                                                                           |
| Q6  | Does the pharmacy sell to patients of **other hospitals/branches' branch**? Plan: a sale belongs to one branch (the counter's branch), stock comes only from that branch. Money stays in the selling branch (same as the project rule).                                                  |

Where I change or doubt your rules: D2 (X vs NARCOTIC), D3 (snapshot instead of dated rates), Q3 (rule not found), Q4 (GST after discount). Nothing weakens RLS or the "money is never edited" rule. Part 19 says "Pharmacy upload rate limit": it **already exists** (10/min per person); I only add the clear 429 message in the web, a per-hospital override, and tests.

## 2. Order, branches, migrations

Stacked from `develop`, one local branch per part, never pushed. Each part's migration is created in that part and edited in place while unpushed.

| Part | Branch                                   | Migration (new)                                   | Depends on |
| ---- | ---------------------------------------- | ------------------------------------------------- | ---------- |
| 8    | `feature/pharmacy-p8-business-profile`   | `..._pharmacy_business_profile`                   | develop    |
| 9    | `feature/pharmacy-p9-medicine-settings`  | `..._pharmacy_medicine_settings`                  | 8          |
| 10   | `feature/pharmacy-p10-counter-sale`      | `..._pharmacy_sales`                              | 9          |
| 11   | `feature/pharmacy-p11-bill-print`        | none (templates, settings columns in P8)          | 10         |
| 12   | `feature/pharmacy-p12-credit-dues`       | `..._pharmacy_customers_credit`                   | 10         |
| 13   | `feature/pharmacy-p13-discounts-offers`  | `..._pharmacy_offers`                             | 10         |
| 14   | `feature/pharmacy-p14-returns`           | `..._pharmacy_returns`                            | 10         |
| 15   | `feature/pharmacy-p15-cash-closing`      | `..._pharmacy_cash_closing`                       | 10         |
| 16   | `feature/pharmacy-p16-department-supply` | `..._pharmacy_department_supply`                  | 10         |
| 17   | `feature/pharmacy-p17-old-data-import`   | none (maybe a column on import types)             | 9          |
| 18   | `feature/pharmacy-p18-reports-home`      | none (read-only SQL views/queries; maybe indexes) | 10 to 16   |
| 19   | `feature/pharmacy-p19-hardening`         | none                                              | all        |

11 to 17 are each stacked on the previous branch in this order (a straight line, simplest to merge), even where the dependency is only on 10.

Every new tenant table: `tenant_id`, RLS `ENABLE` + `FORCE`, composite FKs `(tenant_id, id)`, grants to the app role without UPDATE/DELETE on money tables, idempotency key where a POST creates money, audit entry for each sensitive action (field names only). Master data (profile, customer, offer, counter) is deactivated, never deleted.

## 3. New permission codes (all in `seeds/modules/pharmacy.ts`; one place)

| Code                         | Meaning                                           | Pharmacist template | Pharmacy Admin template |
| ---------------------------- | ------------------------------------------------- | :-----------------: | :---------------------: |
| `pharmacy.sales.read`        | See pharmacy sales lists and totals               |         no          |           yes           |
| `pharmacy.sales.pricechange` | Change a price at the counter (with reason)       |         no          |           yes           |
| `pharmacy.sales.discount`    | Give an ad-hoc discount (with reason)             |         no          |           yes           |
| `pharmacy.offers.apply`      | Apply an automatic offer or coupon at the counter |         yes         |           yes           |
| `pharmacy.offers.manage`     | Create, edit, switch off offers                   |         no          |           yes           |
| `pharmacy.credit.sell`       | Sell on credit to an allowed customer             |         no          |           yes           |
| `pharmacy.credit.settle`     | Take a dues payment                               |         yes         |           yes           |
| `pharmacy.customers.write`   | Add or edit customers, mark IPD, set credit limit |         no          |           yes           |
| `pharmacy.returns.create`    | Make a customer return and credit note            |         no          |           yes           |
| `pharmacy.shift.use`         | Open and close own shift                          |         yes         |           yes           |
| `pharmacy.shift.review`      | See every shift and differences                   |         no          |           yes           |
| `pharmacy.register.read`     | H1/X register report                              |         no          |           yes           |
| `pharmacy.department.supply` | Record an OT/Emergency restock sale               |         no          |           yes           |

Existing codes kept: `returns.approve` (approve the return), `reports.read`, `settings.write`, `masters.write` (medicine settings). Existing roles that already exist in a hospital do not change automatically; templates only help new roles (current behaviour). Super Admin/Admin get new codes automatically as today.

## 4. The parts

### Part 8: Pharmacy business profile

- **Tables:** `pharmacy_business_profiles` (`tenant_id`, nullable `branch_id` (null = hospital default), legal name, address lines, city/state/PIN, phone, email, GSTIN, `bill_number_format`, `credit_note_number_format`, `receipt_number_format`, `footer_text`, `active`; unique per `(tenant, branch)`), `pharmacy_drug_licences` (profile, licence type label, number, valid-from/to optional, active), `pharmacy_number_counters` (profile id, kind BILL/CREDIT_NOTE/RECEIPT, period_year, last_number; counter row locked in the sale transaction). The branch profile, when present, overrides the hospital default as a whole (not field by field: simpler and printable).
- **Settings (`pharmacy_settings` new columns):** `rounding_mode` (NONE/NEAREST/DOWN), `gst_on_discounted_price`, `fy_start_month` follows the hospital's existing number-series setting, `print_paper_default`, `text_chars_per_line`, `credit_limit_default_paise` (nullable), `return_max_days` (nullable), `upload_rate_...` (Part 19). All limits and formats come from settings, none hardcoded.
- **API:** `GET/PUT /pharmacy/profile` (`?branchId`), `POST/PATCH /pharmacy/profile/licences`, number-format preview `POST /pharmacy/profile/number-preview`. Needs `pharmacy.settings.write` (read: `pharmacy.settings.write` or `pharmacy.sales.read`; the pharmacist only gets the header through the bill print).
- **Screens:** Pharmacy > Settings > Business profile (hospital default + per-branch override).
- **Tests:** RLS isolation, branch override, number format with FY roll-over, counter has no gaps under two simultaneous sales (later in P10), permission denial for reception/doctor.
- **Risks:** FY/sequence logic wrong at 1 April. Reuse the PO number helper (`pharmacy-po-number.ts`) rather than writing a new one.

### Part 9: Medicine settings and alert lists

- **Migration:** `medicines` add `gst_rate_bp` (basis points, integer, default 0, check 0..28000... capped by a setting-free sanity check 0 to 10000), `expiry_stop_months` (nullable = use the hospital default, default in `pharmacy_settings.default_expiry_stop_months` = 3). `schedule`, `hsn_code`, `reorder_level` already exist. Per-branch reorder level is **not** added (hospital-wide, as today).
- **API:** extend `/pharmacy/medicines` PATCH, plus bulk PATCH of GST/HSN for a selection (`pharmacy.masters.write`); `GET /pharmacy/alerts/low-stock`, `GET /pharmacy/alerts/near-expiry` (paginated, branch scoped; use `expiringSoonDays`). The Excel medicine upload gets the columns GST %, expiry stop months (old files still work).
- **Engine rule:** sale picks only batches whose expiry is later than today + stop window (computed in IST). Medicine without a GST rate cannot be sold until set? **Q7: default for missing GST = 0% with a warning on the screen, or refuse the sale? I propose refuse (a missing GST on a bill is a filing error).**
- **Screens:** Medicines tab gets GST/HSN/schedule/stop window/reorder columns and an edit form; two alert lists on the Pharmacy home.
- **Tests:** rate range, audit of rate change, expiry window boundary, alert paging, upload compatibility.

### Part 10: Counter sale

- **Tables:** `pharmacy_customers` (small now, completed in P12: id, name, phone, `customer_type` WALK_IN/OPD_PATIENT/STAFF/IPD, `patient_id` nullable, `staff_user_id` nullable, `ipd_ref` text nullable, `credit_allowed`, `credit_limit_paise`, `active`; walk-in is a row created on the fly or a shared anonymous row per sale with name/phone typed), `pharmacy_sales` (branch, counter id nullable until P15, sale number, `sale_kind` SALE/DEPARTMENT_SUPPLY, customer id, patient id, prescription id, doctor id or free doctor name, subtotal-excl-GST, GST total, discount total, round-off, total, `status` COMPLETED/CANCELLED? (**no cancel: corrections are returns**), billed_by, idempotency key, created_at), `pharmacy_sale_lines` (medicine snapshot name/mfr/HSN/schedule, batch id + batch number + expiry snapshot, `unit_level` LOOSE/STRIP/BOX, `quantity` as entered, `quantity_base` smallest units, MRP per base unit as a **fraction-safe** pair `mrp_per_pack_paise` + `units_per_pack` (loose price derived, never stored rounded), `rate_excl_paise`, `gst_rate_bp`, `gst_paise`, `amount_paise`, `original_mrp...` and `price_change_reason` when changed, `prescription_item_id`), `pharmacy_sale_payments` (mode id from existing `payment_modes`, amount, reference no (required when the mode says so), received by), `pharmacy_ledger_entries` (CHARGE, PAYMENT, REFUND, CHARGE_REVERSAL, DUE_SETTLEMENT; written only by trigger; `paid_paise` and status on the sale maintained by trigger like OPD), `pharmacy_schedule_register` (sale line id, patient name/age/address/phone, prescriber name + registration no, Rx date; required for H1 and NARCOTIC lines, enforced by a constraint-like check in the service and a DB check).
- **Money rule:** line amount (incl GST) = round(unit price × qty) in paise; rate excl = amount × 10000 / (10000 + gst_bp) with the GST part as the remainder so rate + GST = amount exactly; totals are sums; round-off is its own field. Split payment must equal total (or less for a credit-allowed customer in P12).
- **API:** `POST /pharmacy/sales/quote` (price a basket, no write: batch suggestions by earliest expiry outside the stop window, rate/GST/amount, warnings), `POST /pharmacy/sales` (idempotent: write sale + lines + stock issue + payments + register rows in one transaction; the batch can be forced per line), `GET /pharmacy/sales/:id`, `GET /pharmacy/sales` (paginated, needs `sales.read`), `GET /pharmacy/customers/:id/purchases` (needs `customers.read`), `GET /pharmacy/medicines/search?q=` for the counter (fast, indexed, stock-aware).
- **Screens:** Pharmacy > Counter (search box, basket grid, unit dropdown, batch override, payment split panel, F-key friendly, totals bar), "Bill this prescription" button in the inbox, customer purchase history panel.
- **Tests:** loose/strip/box maths with prime tablets-per-strip, GST split exact, rounding modes, two sellers of the last strip (one refused), expired and in-window batch refused, batch override, price change needs permission and reason, replay returns the same bill, H1 without prescriber refused, RLS and branch isolation, reception denied, Postman collection.
- **Risks (review gate: money):** off-by-one paise; double stock issue on retry (idempotency key reused for the stock movement); price override abuse. Adversarial pass required.

### Part 11: Bill print

- Uses the existing print template system (new template kind PHARMACY_BILL, plus a built-in layout so it works with no designer setup): **A4**, **A5**, **plain text** (monospace `<pre>`, N chars per line from settings, columns truncated by fixed widths, aligned in a test).
- Content as listed in your brief: header from the business profile (name, address, every licence number, GSTIN, bill no, date, time, patient, doctor), columns Qty, Particulars, Mfr, Batch, Exp, Rate, GST%, Amount; footer GST amount, total, round-off, billed by, footer text. Credit note and dues receipt use the same engine.
- **API:** `GET /pharmacy/sales/:id/print-data?layout=A4|A5|TEXT` (permission: whoever made it or `sales.read`); reprint stamps "DUPLICATE" and logs a view entry (like the Rx view log).
- **Tests:** column alignment for text layout, long medicine names wrap, 40 lines paginate, totals printed equal stored totals, no hospital name hardcoded.

### Part 12: Credit and dues

- **Migration:** adds to `pharmacy_customers` (created in P10): done already; here `pharmacy_dues` view/queries and `pharmacy_due_receipts` (receipt number from the profile counter, mode, amount, customer, sale allocations in `pharmacy_due_receipt_allocations`). The ledger gets DUE_SETTLEMENT rows (trigger-written).
- **Rules:** credit sale allowed only if customer type STAFF (linked to an active staff user) or IPD (marked by admin with `ipd_ref`; **design:** `ipd_ref` text now, a nullable `admission_id` column added when the IPD module exists, no FK today). OPD patients and walk-ins always pay in full: API refuses part/credit, not only the UI. Part payment only for credit-allowed customers; optional credit limit per customer or the hospital default; refused when `outstanding + new due > limit`.
- **API:** `/pharmacy/customers` CRUD (`customers.write`), `/pharmacy/dues` (list by customer, ageing), `POST /pharmacy/dues/settle` (idempotent, FIFO allocation to oldest bills, split payment allowed), receipt print.
- **Screens:** Customers tab, Dues tab, settle dialog, "customer on credit" option in counter.
- **Tests:** OPD/walk-in refused, limit boundary, settlement allocation to the paisa, concurrent settle, a staff member who is deactivated cannot take new credit, tenant isolation.
- **Q8:** Who pays staff credit: recovered by salary deduction outside Hospigo? Plan: record only the due; export of dues by staff for payroll (an Excel download). Confirm.

### Part 13: Discounts and offers

- **Tables:** `pharmacy_offers` (name, `kind` PERCENT/AMOUNT, value, valid_from/valid_to timestamptz, `applies_to` ALL/ITEMS/CATEGORIES, `mode` AUTO/COUPON, `coupon_code` unique per tenant when set, `max_uses`, `max_per_customer`, `min_bill_paise`, `active`), `pharmacy_offer_targets` (offer, medicine id or category text), `pharmacy_offer_redemptions` (append-only: offer, sale, customer, discount paise). Sale line stores `discount_paise`, `offer_id`, `discount_reason`.
- **Rules:** ad-hoc discount needs `sales.discount` and a reason (no fixed %); best single offer per line (no stacking by default; a setting `allow_offer_stacking` false); amount offers are spread over eligible lines proportionally with the remainder on the largest line so the sum is exact; GST per `gst_on_discounted_price`; pharmacy bills only (no OPD effect); a bill never goes below zero. Redemption is recorded in the same transaction and limits are checked under a row lock.
- **API:** `/pharmacy/offers` CRUD + deactivate, `POST /pharmacy/sales/quote` returns applied offers and ad-hoc discount previews.
- **Tests:** date boundary in IST, limit races, spreading to the paisa, GST on/off, coupon wrong or expired, permission cases, offer deactivated mid-basket.

### Part 14: Returns and refunds

- **Tables:** `pharmacy_returns` (credit note number from profile counter, original sale id, reason, reason code, `refund_mode_id`, total, created_by, approved_by when approval is needed, idempotency), `pharmacy_return_lines` (original sale line id, quantity base, `disposition` RESTOCK or DAMAGED, amounts copied proportionally from the original line **including its GST and its discount share** so returns never exceed what was paid). Ledger REFUND/CHARGE_REVERSAL rows by trigger; check that cumulative returned quantity per sale line never exceeds sold quantity (DB trigger plus lock).
- **Rules:** return only against an original bill; partial and loose allowed; reason required; `returns.create` to make it and (setting `return_needs_approval`, default off) `returns.approve` to approve; stock back to the **same batch** through `engine.restore` (RESTOCK) or a WRITE_OFF movement (DAMAGED); refund by mode (cash/UPI/card/credit to customer dues); no day limit unless `return_max_days` is set; credit-sale returns reduce the customer's due first.
- **API:** `POST /pharmacy/sales/:id/returns`, `GET /pharmacy/returns`, `GET /pharmacy/returns/:id/print-data`.
- **Tests:** over-return refused, two simultaneous returns, loose return from a strip sale, expired-batch return goes to restock or not (**Q9: should returned stock from an already-expired batch be forced to write-off? Plan: yes, automatically DAMAGED/expired**), max-days setting, refund by mode with reference, GST part of credit note.

### Part 15: Cash closing

- **Tables:** `pharmacy_counters` (branch, name, active), `pharmacy_shifts` (counter, user, opened_at, opening float, closed_at, status OPEN/CLOSED, one OPEN shift per counter and one per user via partial unique indexes), `pharmacy_shift_counts` (shift, payment mode, expected paise, counted paise, `difference_paise`), `difference_reason` on the shift (required when any difference). Sales and dues receipts carry `shift_id` (required when a setting `require_open_shift` is on; default off so a small pharmacy is not blocked).
- Expected per mode is computed from the ledger rows of that shift (cash sales + dues receipts − cash refunds + float). Closing writes counts once; a closed shift is never edited (corrections by an admin note entry, appended).
- **API:** `POST /pharmacy/shifts/open`, `POST /pharmacy/shifts/:id/close`, `GET /pharmacy/shifts` (own, or all with `shift.review`).
- **Tests:** two open shifts refused, expected maths with returns and dues, difference needs reason, other counter's money excluded, concurrent close.

### Part 16: OT/Emergency restock sale

- Reuses `pharmacy_sales` with `sale_kind = DEPARTMENT_SUPPLY` and `department_name` (required free text now, a list in a setting `departments` later; **a later Stores link is only a nullable `stores_issue_ref` text, so Stores can move stock without a rewrite**). The patient pays; the bill prints "Given to hospital department <name>" instead of the patient line; the item list still shows patient. Stock leaves the batch as for any sale; `reference_type = 'DEPARTMENT_SUPPLY'` on the movement so Stores can later read them. It shows as its own row in reports (not mixed into walk-in).
- Needs `pharmacy.department.supply`. **Tests:** department required, print label, reports separate, same stock rules, returns allowed with the same rules.
- **Q10:** is the patient charged at MRP or at a different price for such items? Plan: same pricing as a normal sale.

### Part 17: Old data import

- The engine, MEDICINES and SUPPLIERS uploads and the opening-stock import **already exist**. New here: (a) **downloadable sample templates** (xlsx) for medicines (with GST, HSN, schedule, pack structure), suppliers and opening stock, each with a "how to fill" sheet and one example row; (b) column header aliases common in old software exports (case/space tolerant, a mapping shown in the preview); (c) clearer exceptions list with row number and reason, downloadable; (d) a message "PDF and Word are not supported, convert to Excel first" at the upload and a server refusal by file type; (e) file size and row limits from settings.
- **API:** `GET /pharmacy/imports/templates/:kind`. Permissions as today (`masters.write`, `stock.import`).
- **Tests:** templates round-trip through the real importer, aliases, wrong file type, oversize.

### Part 18: Reports, home dashboard, settings screen

- All reports need `pharmacy.reports.read` (admin), are branch-filtered, date-ranged (IST), **paginated server side** with totals computed in SQL, and exportable to Excel (export rate limit applies): daily sales, by payment mode, **GST summary by rate** (taxable value, CGST/SGST split at half each, IGST not modelled: **Q11: intra-state only, confirm**), returns, dues (ageing), discounts and offers, price changes, cash closing, stock value (at cost and at MRP), near-expiry, low stock, **H1/X register** (needs `register.read`).
- **Home dashboard:** real numbers only (today's sales, payment mode split, dues, low stock count, near-expiry count, open shifts), parallel fetches, skeletons, no mock tiles. Pharmacist sees only the counter shortcuts and his own shift.
- **Full settings screen:** Business profile, numbering, rounding, GST-on-discount, expiry stop default, credit limit, return days, shift rule, print layout, text width, footer text, alerts, in one tidy page with help block.
- **Tests:** totals equal the sum of the ledger, boundary dates, pagination, a 50,000-row seed stays fast (target under 500 ms with the indexes added in the earlier parts), permission matrix.

### Part 19: Hardening

- Clear 429 message and countdown from `Retry-After` in the web (all Pharmacy forms and uploads), per-hospital limit override in settings (still capped by the env value), rate class for the new sale/return/settle routes.
- Playwright (`e2e/pharmacy-*.spec.ts`, run on the isolated `hospigo_test` stack): import upload, inbox, Rx print, transfers, POs, stock changes, doctor stock hint, and for the new parts: profile, medicine settings, counter sale with split payment, bill print layouts, credit and dues, discount/offer, return, cash close, department supply, reports. Plus screen-size checks at 1920, 1366x768, 390.
- Independent adversarial audit (a fresh subagent that did not write the code, given the code, not my conclusions), findings fixed, results written in a decisions file. Postman collection per money part in `postman/collections/`, added to the all-in-one collection.

## 5. Cross-cutting

- **UI text:** one new copy file per part under `apps/web/src/config/staff-copy/` (`pharmacy-sales.ts`, `pharmacy-billing-settings.ts`, `pharmacy-reports.ts`, ...), wired by `index.ts`. Sizes only in `globals.css`; theme tokens only; the scan tests stay green.
- **Dev data:** realistic Indian names; only `npm run dev:reset` builds `hospigo`. Seeds add a pharmacy business profile, GST rates, customers, an offer, a shift for the fixtures DB only. No "Demo/Test" words in what a person sees.
- **Docs per part:** `docs/plans/pr-pharmacy-<part>.md` (Title line + "## What this is"), decisions file `docs/decisions/decisions-pharmacy-billing.md`, `docs/reference/api-pharmacy.md`, tracker, handoff CURRENT STATE, CHANGELOG, README of the module.
- **Quality per part:** lint, `format:check`, API and web tests, build, a self-review pass at the review gates (money, permissions, tenant isolation, migrations), Postman collection. Test counts reported before and after.
- **Commits:** local, one or a few per part, no AI attribution lines (your rule wins over the tool default), never pushed, no PRs.

## 6. Questions for the manager and for you (also in the final report)

1. (Q1) "X" = existing `NARCOTIC` value, or add a new `X` value?
2. (Q2) GST rate snapshot on the bill line enough, or dated rate tables?
3. (Q3) The "existing" counter price-change rule: I will read the PDF plan; if it conflicts I stop and ask.
4. (Q4) GST computed after discount: confirm.
5. (Q5) Round-off at bill level only: confirm.
6. (Q7) Medicine with no GST rate: refuse the sale (my proposal) or sell at 0%?
7. (Q8) Staff credit recovery: only a dues list for payroll, no payroll link: confirm.
8. (Q9) Return from an expired batch goes to write-off automatically: confirm.
9. (Q10) Department supply at normal MRP: confirm.
10. (Q11) Intra-state GST only (CGST+SGST halves): confirm.
11. Is one pharmacy business profile per branch enough, or can two legal entities share one branch? (Plan: one per branch.)
12. Should the shift be mandatory before selling (`require_open_shift`)? (Plan: setting, default off.)

## 7. What I will NOT do

Raw/direct printer helper; Stores module; IPD module; online/WhatsApp bills; barcode scanners (the counter search box accepts a typed or scanned code as text only); insurance/TPA billing; editing or deleting any posted money; any change to OPD billing or reports; PDF/Word import; refactor of the old module imports.

## 8. Approved changes (Rakshith, 8 Dec 2026): these override anything above

1. **Price change at the counter (Q3):** the Pharmacist may change the selling price; only a reason is recorded, no approval. `pharmacy.sales.pricechange` goes to the Pharmacist template. Record original price, new price, reason, user; shown in the price-changes report.
2. **Pharmacist template also gets** `pharmacy.credit.sell` (only customers an admin marked credit-allowed) and `pharmacy.returns.create`. Return approval stays a setting (`return_needs_approval`, default off) with `returns.approve` for admins. `pharmacy.sales.discount` and `pharmacy.customers.write` stay admin-only.
3. **GST (Q7):** `medicines.gst_rate_bp` is NULLABLE with no default. NULL = not set = sale refused with a clear message; 0 = a real 0% set on purpose. Existing medicines start as NULL. A "medicines missing GST" list on the Pharmacy home, a bulk GST edit, and a GST column in the medicine import.
4. **Q1:** keep `NARCOTIC`, no migration; displayed as "X / Narcotic".
5. **Q2** snapshot on bill lines is enough. **Q4** GST after discount as a setting, default on (manager to confirm). **Q5** round-off on bill total only. **Q9** expired-batch returns go to write-off automatically. **Q10** normal MRP. **Q11** intra-state only. **Q8** staff dues with Excel export only. One business profile per branch. `require_open_shift` setting default off.

Template table in section 3 is updated by this: Pharmacist template gets `sales.pricechange`, `credit.sell`, `returns.create` in addition to the "yes" rows.
