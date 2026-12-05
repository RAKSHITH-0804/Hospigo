# Decisions, Pharmacy P1-4b (stock screens)

Branch `feature/pharmacy-p1-4b-stock-screens`, stacked on `feature/pharmacy-p1-4a-stock-api`. Fourth of four PRs. No migration, no API change: screens, web route handlers, copy, tests and showcase stock.

## What was built

A **Stock** tab on the Pharmacy page (needs `pharmacy.stock.read`), with three views:

| View         | Shows                                                                                                                            | Who can do what                                                                                                                                    |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| On the shelf | One row per medicine: stock as boxes, packs and units, expiring soon, expired, earliest expiry, status (In stock, Low, Out, Off) | Filters: All, Low stock, Expiring soon, Expired, Out of stock                                                                                      |
| Batches      | Batch, expiry with days left, quantity, MRP, cost (only for people who may receive), status; Open shows the history              | `pharmacy.stock.adjust` also sees the "Correct this batch" form (direction, quantity in single units, written reason)                              |
| Receipts     | Invoice, supplier, date, items, total; Open shows the lines                                                                      | `pharmacy.stock.receive` sees the **Receive goods** button; `pharmacy.settings.write` sees the "Days before expiry" field at the bottom of the tab |

Receive goods is a modal: supplier search, invoice number, received date, then one item per medicine and batch (batch number, expiry, received as box/pack/unit, quantity, free quantity, price per entered unit, MRP per pack). The totals under the items come from the API preview (the same arithmetic as the save), with the warnings shown in words. One idempotency key per open form.

## Decisions in plain words

1. **The web repeats no arithmetic.** Quantities are shown from the API's `breakdown` (757 tablets at 15 per strip and 10 strips per box reads "5 boxes · 7 tablets"); line totals, stock added and warnings come from the preview. The only web arithmetic is turning typed rupees into paise (`parseRupeesToPaise`) and checking that numbers are whole before a request is made.
2. **Rupees typed, paise sent.** Price and MRP are typed as rupees ("1000", "150.50"); a price of 0 is allowed (free goods), an MRP of 0 is not (decision 3).
3. **Everything the person sees is in `staff-copy/pharmacy-stock.ts`** (wired into `pharmacy.ts` as `copy.pharmacy.stock`). API reason codes map to sentences there; an unknown code gets a calm fallback, never upstream text. A refusal about a line says "Item 3: ..." and the number is the form row (blank rows are not sent, so the number is mapped back).
4. **Cost is hidden by the API, not by the web.** The Batches view only draws the cost column when `canSeeCost` is true and the row has a cost. **Role change (Rakshith, 5 Dec 2026):** the Pharmacist template now holds `pharmacy.stock.adjust` and NOT `pharmacy.stock.receive`; the PharmacyAdmin holds both. Cost prices are now tied to `pharmacy.stock.receive` only (`PHARMACY_COST_PERMISSIONS`), so a Pharmacist who corrects batches sees no cost. This replaces decision 4 ("receive or adjust"). The Receipts view needs `receive` in the API, so the web shows it only to people who hold it. Roles are templates: existing hospitals keep the roles they already made; `roles:upgrade` is not needed (it only adds codes to the Super Admin and Admin roles, and no code was added).
5. **Keys.** The Receive form creates one key when it opens and keeps it for retries, so a double click or a network retry cannot add stock twice (the API answers `replay: true`). The batch correction form takes a new key after each success.
6. **Server first paint.** The Stock tab's first overview page is fetched on the server in the page (like the other tabs); later views load when opened.
7. **Showcase stock (dev data).** `npm run dev:reset` now also receives goods for Nandavana, through the real route as the PharmacyAdmin: 8 supplier invoices from the 5 suppliers, every medicine in one batch, a few low, a few expiring soon, some free quantity. Sagarika has no Pharmacy, so no stock. Names and numbers are realistic (no Demo/Test words). A second run skips (receipts exist) and every request has a fixed key.
8. **A test caught a trap:** the showcase spec boots the whole app, which reads `DATABASE_URL`; it must call `prepareTestEnv()` first or it would talk to the dev database. It does now.
9. **Existing tests changed on purpose:** the tests that used `pharmacy.stock.read` to mean "a Pharmacy person with no tab" now use `pharmacy.prescriptions.print`, because `stock.read` now gives a tab. The Suppliers e2e test expects three tabs (Medicines, Suppliers, Stock).

## Not done (as agreed)

Selling and billing, GST, discounts and offers, purchase orders, transfer screens, opening-stock import, audit screens, notifications, GRN numbers, receipt print, write-off and supplier-return screens.

## Follow-ups noticed

- On a phone the shelf cards still show a bare dash for empty cells (a screen reader now hears "Column: none"); a card layout with visible labels would be nicer.
- The receive form is a modal; with many items a full page might be easier. Decide after Rakshith has used it.
- The browser date picker uses the browser's day for "Received on"; the API still refuses a date in the future in the hospital's day.
- Fixed in the follow-up commit: the Nandavana PharmacyAdmin is `PA002` (the code counts the position in the Pharmacy people list: Lakshmi Prabhu is `PH001`, Mahesh Shetty `PA002`); `dev-accounts.md` now says so. The browser-test PharmacyAdmin `PA001` (`seed-browser-people.ts`) is a different person in the test database.
