# Decisions: Pharmacy billing (Parts 8 to 19, built 8 Dec 2026)

Plan: `docs/plans/pharmacy-billing-plan.md` (approved 8 Dec 2026 with Rakshith's changes in its section 8). Branches, stacked from `develop` at `ca94463`, committed locally, **not pushed**: `feature/pharmacy-p8-business-profile` then `feature/pharmacy-p9-medicine-settings` then `feature/pharmacy-p10-counter-sale` then `feature/pharmacy-p11-bill-print` then `feature/pharmacy-p12-credit-dues` then `feature/pharmacy-p13-discounts-offers` then `feature/pharmacy-p14-returns` then `feature/pharmacy-p15-cash-closing` then `feature/pharmacy-p16-department-supply` then `feature/pharmacy-p17-old-data-import` then `feature/pharmacy-p18-reports-home` then `feature/pharmacy-p19-hardening`. PR texts: `docs/plans/pr-pharmacy-p8.md` to `pr-pharmacy-p19.md`.

## Tests at the end of the run (tip `feature/pharmacy-p19-hardening`)

- API: 1895 tests in 146 suites; 1894 pass. The one that can fail is `pharmacy-prescriptions.endpoints.spec.ts` "open prescriptions beyond the first 1000 ... " **only when the whole suite runs at once** (it seeds 1000 rows and runs about 26 seconds; alone it passes 28 of 28). It failed the same way before most of this work and is not caused by it.
- Web: 2286 tests in 211 suites, all pass. Lint, format check (only the untracked `.overnight-state.md` is unformatted, not ours), `tsc` and the API build are clean.
- Browser (isolated stack): `e2e/pharmacy-tabs-smoke.spec.ts` 14 tests (every tab at phone, tablet and wide) plus `pharmacy-landing.spec.ts` 3, all pass (the first landing test failed once on a cold stack and passed on the rerun).
- Postman against the isolated stack: 48 requests, 77 checks, 0 failed.
- Manual checklist: `docs/guides/manual-test-pharmacy-billing.md`.

## Inbox query plan and index (8 Dec 2026, after the screens were approved)

The "1000-prescription" test was failing in the full suite because the inbox list answered 500 on a busy machine (the 5 second transaction limit). Instead of only a longer test timeout, the query was measured on 20 000 and 40 000 copied prescriptions (`EXPLAIN ANALYZE`, rolled back afterwards):

- The **page query** (newest first, 25 rows) read every consultation of the hospital: 120 to 140 ms. New migration `20261208160000_pharmacy_inbox_index` adds `consultations_inbox_idx (tenant_id, branch_id, completed_at DESC, id DESC) WHERE status = 'COMPLETED'`: the page now takes 0.4 to 2 ms at any size.
- The **open filter** was an EXISTS over a LEFT JOIN; written as EXISTS ... NOT EXISTS (a line with no terminal mark) it gives the same answer and counts 2.5 to 3 times faster (719 to 295 ms and 590 to 210 ms at 20 000 rows).
- The **total** is still a count over the lookback window (a scan, 0.2 s at 20 000 rows). A branch has a few hundred prescriptions a day and a 3 day window, so this stays small; if a branch ever grows far beyond that, the next step is a cached count, not a longer timeout.
- The test also analyzes its bulk data and states the status code when the list fails.

## History note

The guard specs (pinned trigger functions, raw SQL allowlist, test kit outside the production build) found three problems after the parts were built. They were fixed **inside the commits of the parts they belong to** (the chain was replayed once with the fixes), so every branch carries its own fix and each PR is green on its own. The branch names and order did not change.

## Rakshith's decisions (8 Dec 2026)

1. Price change at the counter: the Pharmacist may do it, only a reason is recorded, no approval (`pharmacy.sales.pricechange` in the Pharmacist set).
2. The Pharmacist set also has `credit.sell` and `returns.create`; discounts (`sales.discount`) and `customers.write` stay admin-only. Return approval is a setting, default off.
3. GST rate on a medicine is nullable with no default: NULL = not set = sale refused; 0 = a real 0%.
4. "X" is the existing `NARCOTIC` value, shown as "X / Narcotic"; no migration.
5. GST on the price after discount (setting, default on, manager to confirm); round-off on the bill total only; expired-batch returns go to write-off by themselves; department supply at normal MRP; intra-state GST only; staff dues with Excel export only; one business profile per branch; `require_open_shift` default off.

## What I decided that was not in the task

- **Own money tables** for the pharmacy (sales, lines, payments, ledger), not the OPD `bills` (they need an OPD visit). The ledger is written only by triggers; paid, refunded, reversed and status are recalculated from it.
- **Price above MRP is refused** (`PRICE_ABOVE_MRP`): the counter can lower a price, never raise it, because selling above the printed MRP is not allowed.
- **Rate on the bill** is the price of ONE unit without GST (Sukshema: qty 5, rate 9.52, GST 5%, amount 50.00); Amount is the line total with GST. The line's taxable value is also in the print data (`taxablePaise`).
- **Loose price** is the pack MRP divided by units per pack, rounded once per line (never per tablet).
- **One offer per bill** (the coupon shown, else the best automatic offer); an ad-hoc discount on top only if the stacking setting is on. Offer categories are the medicine's `form`.
- **Credit** for staff checks that the staff user is still active; limit = the customer's own, else the hospital default.
- **Dues payment** is an ordinary payment row pointing at a dues receipt (no separate ledger type).
- **Return approval setting** is implemented as: when on, only a holder of `returns.approve` can complete a return (no pending state).
- **Cash closing**: the counted amount per mode is what was collected in the shift (the float is recorded apart, not counted in).
- **Permission codes** (13 new) were all defined in P8, so the catalog is edited in one place; the roles spec now expects 30 Pharmacy codes.
- An old `.xls` now answers `OLD_OFFICE_NOT_SUPPORTED` instead of `NOT_XLSX` (one existing test updated).
- The commit of P8 was made once with the git hooks switched off by mistake; every later commit ran them. Lint and format were run by hand before and are green.

## Not done (and why)

- **Web screens for Parts 8 to 18.** The run built and proved the API, the database rules and the tests for every part. The staff screens (counter, bill print page, customers and dues, offers, returns, shifts, reports, home, settings) are **not built**; the first thing the next chat should do is build them on top of these routes (copy file per module, route handlers, fast first render). Only the 429 message reached the web (P19).
- Playwright for the new parts (there is no screen to click). The smoke test covers every earlier tab.
- Per-hospital override of the rate limits: dropped by Rakshith (8 Dec); they stay environment settings.
- A raw-print helper for dot-matrix (a later option, as agreed). A real Schedule X value.
- Reports for near-expiry, low stock, dues and cash closing are the lists of P9, P12 and P15, not separate report routes.

## Manager questions still open

1. GST on the discounted price (default on): confirm.
2. Is a snapshot of the GST rate on each bill line enough, or are dated rate tables needed?
3. (Answered by Rakshith, 8 Dec: Rate = price of one unit without GST.)
4. (Answered by Rakshith, 8 Dec: stock returned inside the stop window goes back to the shelf, as today.)
5. Department supply at normal MRP: confirm. Staff credit recovery by payroll outside Hospigo: confirm.

## Follow-ups noticed

- The sale's `created_at` is the database time, not the injected clock; reports use the hospital zone. Fine in production, noted for tests.
- `pharmacy.reports.read` exists for the reports; `sales.read` was added for bill lists. A role with only one of them sees only that part.
- IPD customers: add an admission link (nullable column) when the IPD module exists.

## Names of the test fixtures and browser-test data (9 Dec, Rakshith)

The standing rule "no Demo, Mock, Test, Seed, Sample, North, South or random codes in anything a person sees" now also holds for `hospigo_test` and for what the browser tests create (it was "a separate job" in `decisions-dev-seed-cleanup.md`).

- **Fixture hospitals**: Lakeshore Hospital (code `LAKESHORE`, access codes `lakeshore-main`, `lakeshore-east`, emails `@lakeshore.example.org`) and Greenfield Hospital (`GREENFIELD`, `greenfield-main`, `greenfield-west`, `@greenfield.example.org`). They replace `DEMO_NORTH` and `DEMO_SOUTH`.
- **People** are real Indian names with `firstname.lastname@<hospital>.example.org` emails (`apps/api/prisma/seeds/fixture-catalog.ts`): for example Priya Sharma (Pharmacy Admin), Arjun Reddy (Pharmacist), Sunita Deshpande (doctor). The OPD price list holds 80 real investigation names and the medicine master 300 real medicines with a maker in brackets. The UHID prefix is `LKSH`.
- **Browser tests** take their names from `e2e/realistic.ts` (Indian names, real drug names, supplier names, lot numbers), never "E2E ...".
- **Scan test**: `apps/api/src/database/fixture-names.spec.ts` fails if a banned word is in any fixture display name, email or in the browser-test name pools.
- Postman collections keep their own descriptive request names; only the logins and the hospital and doctor names inside them were renamed. Older decisions files and the changelog still use the old names (they describe what was true then).
- Found on the way: a click on a Pharmacy home tile only changed `?tab=` and did not switch the tab; fixed in `pharmacy-home.tsx`.
- The sidebar shows "IPD wards" to a Pharmacy Admin because the IPD module entry has no permission prefix yet (like Lab and Billing, it shows whenever the module is on for the branch); Lakeshore has IPD on.

## The web screens, W1 to W11 (9 Dec 2026)

Branches (stacked, local, not pushed): `feature/pharmacy-web-w1-home-foundation`, `w2-settings`, `w3-medicine-gst`, `w4-counter`, `w5-bills-print`, `w6-customers-dues`, `w7-offers`, `w8-returns`, `w9-shifts-department`, `w10-reports`, `w11-hardening`. Manual test: `docs/guides/manual-test-pharmacy-billing-screens.md`.

- **IPD wards, Lab and Billing menu items need permission prefixes when those modules are built.** Today the sidebar shows an entry only when the module is on for the branch AND the person holds a permission of the module's prefix; IPD, Lab and Billing have no prefix configured, so they show to everyone while the module is on (a Pharmacy Admin sees "IPD wards"). When Stores, IPD, Lab and Billing get real screens, each module gets its permission prefix in `apps/web/src/config/modules/` so its menu item hides from people who have none of its permissions. Not changed now (decided by Rakshith).
- **Rate = price of ONE unit without GST** on the counter, the bill view and the print. The quote and the bill view now carry `unitRatePaise` (the same divide the print uses); the screen does no tax arithmetic.
- **Dates** are DD/MM/YYYY from one helper (`formatDate`, `formatDateAndTime` in `lib/format-datetime.ts`). An offer's two days are turned into the start and end of the hospital day by `hospitalDayBoundary`.
- **Department supply**: the PATIENT pays, the medicines go to the department. Counter text, bill print ("Paid by patient, given to hospital department <name>") and the bills list say so.
- **New API pieces for the screens** (small): `GET /pharmacy/sales/mine` (D4) and `medicineId` on the lines of the prescription detail (so "Bill this" knows the catalogue medicine). No migration was added by the screens.
- **Register of Schedule H1 and X**: the counter asks for patient name, address, doctor, registration number and prescription date (the API requires all five); with a prescription of the inbox only the address is asked.
- **Return refund**: the screen sends the return without refunds first; the API answers with the exact refund (REFUND_MISMATCH carries `refundPaise`), then the modes are asked for exactly that amount. A bill that is not fully paid says a return lowers the due first.
- **Print pages** (bill A4/A5/text, credit note, dues receipt) show the business profile header, never the hospital name. A second print of a bill says DUPLICATE (the API decides). `?auto=1` opens the print window by itself (the counter's Print link uses it).
- **Fixed on the way**: a Pharmacy home tile only changed `?tab=` and did not switch the tab (`pharmacy-home.tsx` now follows the address).

### Deviations from the approved screens plan

- One tab bar with group labels (Sell, Stock, Lists, Money, Admin) instead of two rows.
- Browser tests make their data through the web's own route handlers (`e2e/pharmacy-billing-setup.ts`) instead of the seed script of D8.
- (Both items of the earlier list, the change-batch menu and the staff search, were built afterwards: see "Fixes after the first manual-test round" below.)

### Follow-ups noticed and not done

- Reports: the register and the discounts report have no Excel export (only the GST summary has).
- Raw printer helper and camera barcode scanning (out of scope, as planned).

### Independent adversarial review of the web screens (fresh agent, 9 Dec 2026)

A separate agent read the web code (route allow-list, permissions shown vs enforced, double submit, stale state, token and storage, money, hardcoding). Nothing serious in the allow-list (deny by default, anchored, ID pattern, fixed query keys, fixed download names), the token and storage (no browser storage, token only in the cookie), the money display and the quote races. Findings and what was done:

1. "New sale" after a prescription bill kept the old prescription: **fixed** (the screen's prescription ends with the sale; test added).
2. Dues settle and returns read the payment modes from a route that only sellers could use: **fixed** (the API route now also allows `credit.settle`, `returns.create` and `shift.use`; test added with two new test people).
3. The Pharmacy page asked its tabs one after another: **fixed** (every permitted first page is started at once).
4. After a quote error the old quote could be shown against new lines: **fixed**.
5. A retry after a lost answer with an edited basket gets a new key (a possible second bill): **fixed afterwards** (see "Fixes after the first manual-test round").
6. The settle dialog could be closed while its request ran: **fixed** (closing is ignored while the payment is on its way).
7. Create and close actions (customer, offer, shift) guard double clicks with state only: **not changed** (the API refuses duplicates: unique coupon, one open shift, unique counter name). Follow-up: a ref guard like the counter's.
8. "Bill this" starts every line at quantity 1 and looks a medicine up by name: **fixed afterwards** (see "Fixes after the first manual-test round").

## Fixes after the first manual-test round (9 Dec 2026, Rakshith)

Done on the matching branches of the stack (W4 and W6) and replayed up to W11; nothing pushed.

1. **No double bill after a lost answer.** When "Make the bill" gets no answer at all (network loss) or a server error (5xx), the bill may exist. The counter then keeps the SAME idempotency key, locks the whole basket (search, lines, customer box, payments, Clear) and the button becomes "Check again". Check again sends the identical request with the same key: the API answers the bill that was made (`replay: true`, "This bill was already made") or makes it once. Only a clear refusal (400, 403, 404, 409, 429) unlocks the basket; an edited basket then gets a new key. Closing the page while locked shows the browser's leave warning. **Deviation from the wording of the request:** the retry does not first look in `sales/mine`. The same-key request IS the check and is atomic in the database (unique key, same-body hash); a separate look-up first would add a race and needs the key to be shown by the list. Browser test: the API makes the bill, the answer is dropped, Check again, one bill in My bills.
2. **"Bill this" by medicine id and prescribed quantity.** The counter loads the prescription's medicines in one call by id (`GET /pharmacy/counter/medicines?ids=...`, no name search). The prescription stores dose, frequency and duration as free text (no pack count), so the API now works the units out (`prescribedUnits` on each prescription detail line = dose x times a day x days) only when all three can be read with certainty (`1 tablet`, `1-0-1`, `Twice a day`, `TDS`, `5 days`, `2 weeks`, `1 month`). The counter sells that as loose units when the medicine can be sold loose, else as whole strips rounded up. When the prescription cannot be read (`5 ml`, `Before food`, `SOS`, `till review`) the line starts at one and the banner names it ("set the quantity"). The pharmacist can change every unit and quantity.
3. **Change batch on each basket line.** `GET /pharmacy/counter/medicines/:id/batches` (counter rights) lists the batches with stock that are not expired and outside the medicine's expiry stop window, earliest expiry first, with batch number, expiry and units. The menu sends the chosen `batchId` (the existing API override, which checks again). "Automatic" means earliest expiry. Lines with a chosen batch are not merged with other lines of the same medicine.
4. **Staff customers without the staff-list right.** `GET /pharmacy/customers/staff-search?q=` (needs `pharmacy.customers.write`) returns id, name and staff code only (never email or phone), active people with access to the caller's branch, hidden Indigo users left out, at most 10, from two letters. The customers screen uses it instead of `/api/staff/people`. The OPD patient search in the same form still uses the patient list (needs the patient-read right); not changed.
5. Not changed: the lock is in memory; reloading the page while a bill is unknown loses the key (the leave warning is the guard, and My bills shows whether the bill exists).
