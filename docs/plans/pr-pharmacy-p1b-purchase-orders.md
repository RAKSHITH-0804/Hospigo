# Purchase orders (base: `feature/pharmacy-p1c-branch-transfers`)

**Title:** `feat(pharmacy): P1b purchase orders (create, send, approval setting, receive against an order, supplier price history)`

**Base:** `feature/pharmacy-p1c-branch-transfers` (stacked: merge the transfers PR first, then change this PR's base to `develop`).

## What this is

A **Purchase orders** tab for people who may receive stock. **New purchase order**: choose a supplier, add medicines (boxes, packs or units) with an optional expected price, or press **Add all low-stock medicines** to fill the form from the low-stock list (type the quantities yourself). The order gets a number from the hospital's format (default `PO/2026-27/00001`) and is a **Draft** you can change. **Send** it (to approval first if the hospital turned that setting on; it is off by default), print it from the browser, and **Receive a delivery** against it: a delivery can come in parts and in several batches per medicine; it is booked through the normal goods receipt, linked to the order lines, and can never be more than was ordered. A partly delivered order can be closed. Each medicine's **price history** shows what each supplier charged.

## How to try it (after `npm run prisma:migrate -w @hospigo/api` and `npm run dev:reset`)

1. Sign in as the PharmacyAdmin, Pharmacy, tab **Purchase orders**, **New purchase order**: pick a supplier, press **Add all low-stock medicines**, type quantities (some in boxes), Save. The order opens as a Draft with its number.
2. **Print the order** (new tab, press Print). Back in the window press **Send the order**.
3. **Receive a delivery**: type the invoice number, and for one medicine a batch, expiry `12/2031`, a quantity smaller than ordered, the price and the MRP. Save: the order is **Partly received**, the Stock tab has the stock. Receive the rest (type a quantity larger than what is left to see it refused), then the order is **Received**.
4. Open the order's medicine **Price history**: the receipts from step 3 are listed.
5. As the PharmacyAdmin turn on **An order must be approved before it is sent** (bottom of the tab), make an order and press **Send for approval**; a person without the settings permission only sees "waits for an approver"; the admin presses **Approve and send**. Change the **Order number format** to `ORD-{SEQ:4}/{FY}` and make another order. Turn approval off again.

## Self-review

| Failure                                             | What stops it                                                                                                                                          | Test                                                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Another branch or hospital sees or changes an order | Forced RLS on all 4 tables; every query filters the tenant and the token's branch; a miss is 404                                                       | DB spec (RLS, unset tenant, cross-tenant insert); endpoint spec "an order belongs to its branch" |
| More received than ordered (also free units)        | Checked per order line in the service, and again by a database trigger that locks the order line first                                                 | Endpoint specs "refuses more than was ordered", "two deliveries at the same moment"; DB spec     |
| A delivery taken twice (retry, double click)        | The goods receipt idempotency key; the same key answers `replay: true` and links nothing twice; the same invoice number twice is refused               | Endpoint spec "safe to repeat"                                                                   |
| Two deliveries at once for the last units           | The order row is locked `FOR UPDATE`; one is taken, one gets 409                                                                                       | Endpoint spec                                                                                    |
| An order number used twice                          | One counter row per hospital and year, bumped by one upsert; unique number per hospital; five creations at once give five numbers                      | Endpoint spec, DB spec                                                                           |
| A sent order edited or reopened                     | The status path and "only a draft is edited" are enforced by the service and a trigger; a finished order never changes; no DELETE grant                | DB spec; endpoint spec "database rules"                                                          |
| Cancelling after goods came in                      | 409 GOODS_RECEIVED in the service; the trigger refuses it too; the order can be closed instead                                                         | Endpoint spec, DB spec                                                                           |
| Approval bypassed                                   | With the setting on, Send only reaches PENDING_APPROVAL; approve and reject need `pharmacy.settings.write`; the buyer gets 403                         | Endpoint spec "approval is off by default; with it on ..."                                       |
| A bad number format                                 | One checker (exactly one `{SEQ}`, allowed characters, length) in the API and a database CHECK                                                          | Number format spec (valid and refused formats), endpoint spec, DB spec                           |
| Costs shown to the wrong person                     | Every route and the price history need `pharmacy.stock.receive` (the Pharmacist, stock reader, receptionist get 403)                                   | Endpoint spec "who may call"                                                                     |
| Wrong medicine, supplier or line on a delivery      | The order line must belong to the order; the medicine comes from the line; the supplier is the order's; the receipt line must be for the same medicine | Endpoint spec "needs an open order, the order's own lines ..."; DB spec                          |
| Bad input                                           | Body shape, units, quantities, dates, duplicate medicine, inactive supplier or medicine, too large, wildcard search                                    | Endpoint spec "refuses what cannot be ordered"                                                   |
| Names or values in the audit                        | Audit holds counts and words only                                                                                                                      | Endpoint spec "audit"                                                                            |

**Not covered by tests:** an order with 200 lines; a real print on paper; emailing; Playwright (not added).

**Verdict: safe to approve.** It touches money (expected prices, delivery prices) and stock: please read the migration (triggers, grants) and `pharmacy-purchase-orders.service.ts` (`receive`) before merging. Manager question Q10 stays open; the defaults are no approval and `PO/{FY}/{SEQ}`.

## Files changed

| Area      | Files                                                                                                                                                                                                                |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration | `20261204130000_pharmacy_purchase_orders` (4 tables, 3 guard triggers, 2 settings columns, forced RLS, GRANT lines, no DELETE); `schema.prisma` (CODEOWNER area; prisma format realigned the Hospital relation list) |
| API       | `modules/pharmacy-purchase-orders/` (config, rules, service, controllers, module); `pharmacy-po-number.ts`; the settings route also reads and writes the two order settings; `app.module.ts`                         |
| Web       | `purchase-orders-screen.tsx`, `po-client.ts`, `po-types.ts`, `po-errors.ts`, copy `pharmacy-orders.ts`, 4 route handlers, the print page, back rule, Pharmacy page tab                                               |
| Tests     | API endpoint spec (23), DB spec (11), number format spec, isolation spec (4 more tables), safety-net allowlist; web screen spec (10), errors (3), routes (5), print page (3), page spec (+1)                         |
| Postman   | `postman/collections/hospigo-pharmacy-purchase-orders.postman_collection.json` (no password, token or key)                                                                                                           |
| Docs      | decisions, tracker, CURRENT STATE, CHANGELOG, API reference, pharmacy README                                                                                                                                         |

## Module checklist

- [x] Zero hardcoding (copy file, config files, a settings column for the number format and approval)
- [x] Forced RLS and explicit GRANT lines on all four tables; no DELETE; guard triggers
- [x] Money in integer paise; stock only through the engine's goods receipt; never edited receipts
- [x] Audit stores counts and words only
- [x] Token never in the browser; JSON 401 and 403 from route handlers; no server actions
- [x] Pharmacy imports nothing from Radiology, `imports`, `print-templates` or `numbering`
- [x] Nothing writes to OPD tables
- [x] Phone, tablet and wide: stacked table cards, modal forms

## Tests (before to after)

API 1637 to 1694 tests (123 to 126 suites). Web 2226 to 2249 tests (200 to 204 suites).

## Deploy

`npm run prisma:migrate -w @hospigo/api` (one new migration). No `roles:upgrade`: no new permission code. Existing hospitals keep approval off and the default number format (no settings row needed).

## Not done

Emailing the order; a print template for the order; a `pharmacy_supplier_prices` table (a query is used); Playwright.
