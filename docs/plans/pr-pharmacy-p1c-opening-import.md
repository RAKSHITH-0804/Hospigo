# Opening stock import (base: `develop`)

**Title:** `feat(pharmacy): P1c(b) opening stock import (Excel preview with row errors, approve through the stock engine, undo as a whole)`

**Base:** `develop`. First PR of the overnight run; the next PR (prescription inbox) is stacked on this branch. The CI speed-up PR (`ci/faster-ci`) is separate and not stacked.

## What this is

On the Pharmacy page a new **Opening stock** tab (for people who may receive stock). Download the Excel template, fill one row per medicine and batch, upload it. The preview shows every row problem in words and a download with only the problem rows. A clean file can be approved (needs `pharmacy.stock.adjust`): the stock is posted through the StockEngine as PURCHASE movements with the reference `OPENING_IMPORT`. It can be posted once per branch and financial year, and undone as a whole (ADJUSTMENT reversals) while none of its stock has moved.

## How to try it (after `npm run prisma:migrate -w @hospigo/api` and `npm run dev:reset`)

1. Sign in as the PharmacyAdmin (`docs/guides/dev-accounts.md`), Pharmacy, tab **Opening stock**. Press **Download the Excel template**.
2. Fill two rows with real medicine codes from the Medicines tab (batch number, expiry like `12/2030`, quantity, unit empty = PACK, cost per unit, MRP per pack). Add one row with a made-up code and one with an expiry in the past. Upload: you see the two problems in words, no Approve button, and a link to download only those rows.
3. Remove the two bad rows, upload again: "Every row is fine". Press **Approve and post the stock**. Open the Stock tab: the batches are there.
4. Back on Opening stock: the import is **Posted**. Upload another clean file: it says this year is already posted. Open the first import and press **Undo this import**: the stock is gone, and the year is free again.
5. Post again, sell or correct one of the batches on the Stock tab (Correct this batch, minus 1), then try Undo: refused in words, nothing changes.
6. Sign in as the Pharmacist: no Opening stock tab (the Pharmacist has adjust, not receive).

## Self-review

| Failure                                           | What stops it                                                                                                                       | Test                                                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Wrong hospital reads or posts an import           | Forced RLS on both tables; every query also filters the token's tenant and branch; another hospital gets 404                        | DB spec (RLS, unset tenant, cross-tenant insert); endpoint spec "other hospitals"     |
| Wrong branch of the same hospital                 | The import row is looked up by tenant AND the token's branch; list shows only this branch                                           | Endpoint spec "another branch of the same hospital"                                   |
| Approve twice, or two approves at once            | Row locked `FOR UPDATE`; a posted import returns itself; idempotency keys per chunk; one posted import per branch and year (unique) | Endpoint specs "second approve", "two approves at the same moment" (1 receipt)        |
| Posted twice for one year                         | Partial unique index on (tenant, branch, period) where POSTED; checked before posting                                               | DB spec; endpoint spec (`ALREADY_POSTED_FOR_PERIOD`)                                  |
| Undo after the stock moved                        | Each batch is reduced by exactly what the import added; any shortfall refuses the whole undo in one transaction                     | Endpoint spec "refuses the undo as a whole" (nothing reduced)                         |
| Undo twice                                        | Second undo returns the undone import; no second reversal (keys `undo-<import>-<movement>`)                                         | Endpoint spec                                                                         |
| Missing permission                                | Prepare routes need `pharmacy.stock.receive`; approve and undo need `pharmacy.stock.adjust`; module switch on                       | Endpoint spec "who may call" (401, 403, Pharmacist split)                             |
| Bad input and Excel tricks                        | Zip inspection before reading; 2 MB, 2000 rows; formulas and error cells refused; text such as `=1+1` stays text in the errors file | Rules spec (31 cases); endpoint specs (not xlsx, missing columns, empty, errors file) |
| Expired stock loaded                              | Row refused: "Expired: remove from the sheet and dispose of it" (hospital day, the expiry date itself is still sellable)            | Rules spec; endpoint spec                                                             |
| Medicine switched off between preview and approve | The engine refuses at posting; the whole transaction rolls back, nothing is posted                                                  | Endpoint spec "switched off after the preview"                                        |
| Status changed by hand                            | Trigger allows only PREVIEW to POSTED to UNDONE; the application login can update only the status columns; no delete                | DB spec                                                                               |
| Cost or stock shown to the wrong person           | The tab needs receive; approve and undo buttons need adjust (the API checks again)                                                  | Page spec, panel spec                                                                 |

**Not covered by tests:** a 2000-row file (time and memory); Excel files made by other programs than Excel and ExcelJS; a Playwright run (not added, see "Not done").

**Verdict: safe to approve.** It touches stock and money, so please read the migration and `opening-stock.service.ts` (approve and undo) before merging.

## Files changed

| Area          | Files                                                                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration     | `20261204090000_pharmacy_opening_import` (2 tables, trigger, forced RLS, GRANT lines, no DELETE); `schema.prisma` (CODEOWNER area)                                  |
| API (imports) | `opening-stock.config.ts`, `.rules.ts`, `.sheet.ts`, `.service.ts`, `.controller.ts`; `imports.module.ts`; `xlsx-file.ts` (two helpers exported)                    |
| API (engine)  | `stock-engine.service.ts`: optional `reference` on `receiveGoods` and `adjust` (backward compatible)                                                                |
| Web           | opening-stock panel, copy file `pharmacy-opening.ts`, 6 route handlers, client and types, Pharmacy page tab, `postFileOnce` made generic in `lib/imports/client.ts` |
| Tests         | endpoint spec (12), rules spec (31), DB spec (8), RLS isolation spec (sample rows), panel spec (8), route spec (6), page spec (+1)                                  |
| Postman       | `postman/collections/hospigo-pharmacy-opening-import.postman_collection.json` (no password, token or key)                                                           |
| Docs          | decisions, tracker, CURRENT STATE, CHANGELOG, API reference, pharmacy README                                                                                        |

## Module checklist

- [x] Zero hardcoding (copy file, config files, no hospital name)
- [x] Forced RLS and explicit GRANT lines on both tables; no DELETE for the application login
- [x] Money in integer paise; stock only through the engine; append-only movements (undo is a reversal)
- [x] Audit stores counts only
- [x] Token never in the browser; web routes return JSON 401 and 403, no redirects, no server actions
- [x] `pharmacy-*` imports nothing from `imports`; the import lives in the imports module
- [x] Nothing writes to OPD tables
- [x] Phone, tablet and wide: stacked table cards on phones, no fixed sizes added

## Tests (before to after)

API 1519 to 1570 tests (117 to 118 suites). Web 2167 to 2182 tests (190 to 193 suites). New API tests: 59 (endpoint 12, rules 31, DB 8, plus the isolation spec now covers two more tables). New web tests: 15.

## Deploy

`npm run prisma:migrate -w @hospigo/api` for your dev database (one new migration), then `npm run dev:reset` if you want realistic data. Also in this branch's CHANGELOG entry: the CI speed-up (`ci/faster-ci`, separate PR).

## Not done

Playwright browser test for the new tab; paging of the past-imports list; per-row "ready" rows in the preview; a "replace existing batch" mode.
