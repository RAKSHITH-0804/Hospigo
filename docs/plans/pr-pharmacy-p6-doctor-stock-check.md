# Doctor stock check (base: `feature/pharmacy-p1b-purchase-orders`)

**Title:** `feat(pharmacy): P6 doctor stock check (quantity available in the own branch while prescribing, new tick pharmacy.stock.check)`

**Base:** `feature/pharmacy-p1b-purchase-orders` (stacked: merge the purchase orders PR first, then change this PR's base to `develop`).

## What this is

While a doctor prescribes, a picked medicine shows one calm line under its name: **In stock here: 3 strips** or **Not in stock here** (or "Switched off in this branch"). It counts only the doctor's own branch and not expired stock, and shows the quantity only (no batch, expiry or price). It appears only when the Pharmacy is on for the branch **and** the doctor's role has the new tick box **pharmacy.stock.check** (Administration, Roles). The tick alone gives no Pharmacy page and no other stock screen.

## Shared files (OPD, flagged)

| File                                                    | Change                                                                                                 | Why it is minimal                             |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| `apps/web/src/components/opd/prescription-editor.tsx`   | one optional prop `stockCheck` and one line that renders `<StockHint>` under a listed, picked medicine | Off by default; no existing behaviour changes |
| `apps/web/src/components/opd/consult-screen.tsx`        | one optional prop `canCheckStock` passed to the editor (only while the note can be edited)             | Off by default                                |
| `apps/web/src/app/app/opd/visits/[id]/consult/page.tsx` | computes `canCheckStock` from the permission and the enabled modules                                   | Read-only                                     |
| API OPD files (`opd-visits`, `opd-clinical`)            | **none**                                                                                               | The new route lives in the pharmacy module    |
| `schema.prisma`, migrations                             | **none**                                                                                               | No new table                                  |

Hardcoded counts: the two tests that counted the Pharmacy catalog (15) now say 16 on purpose. The Postman access collection has no such count.

## How to try it

1. After merging: `npm run prisma:seed -w @hospigo/api` (adds the new code to your dev database) and `npm run roles:upgrade -w @hospigo/api` (gives existing PharmacyAdmin roles the tick).
2. Administration, Roles: tick **See the quantity available in this branch while prescribing** on the Doctor role (or a copy of it).
3. Sign in as that doctor, start a consultation, pick a medicine in the prescription box: the line "In stock here: ..." appears. Pick a medicine with no stock: "Not in stock here". Switch the medicine off for the branch (Pharmacy, Medicines): "Switched off in this branch".
4. Sign in as a doctor without the tick, or in a branch where Pharmacy is off: no line, and the prescription box behaves exactly as before.
5. The doctor does not get a Pharmacy item in the sidebar from this tick alone.

## Self-review

| Failure                                           | What stops it                                                                                                                                   | Test                                                                      |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Another branch's stock counted or shown           | The query filters the token's tenant and branch; a doctor in the east branch sees the east number                                               | Endpoint spec "counts only this branch"                                   |
| Another hospital's medicine or stock              | Tenant filter and forced RLS; ids of another hospital are left out of the answer                                                                | Endpoint spec "another hospital's medicine is not shown"                  |
| Expired stock sold to the doctor's mind           | Only batches with an expiry on or after the hospital day count; the expiry day itself still counts                                              | Endpoint spec "does not count expired stock" (with the clock moved)       |
| Costs, prices or batches leaking to doctors       | The answer holds the quantity and the pack structure only; a test searches the JSON for batch, expiry, cost, price and supplier                 | Endpoint spec "gives the quantity ... and nothing else"                   |
| The tick opening more than it should              | The route needs the check OR the stock-read tick; the check alone gets 403 on overview, batches, settings and medicines; nav and page ignore it | Endpoint spec "the check tick alone opens no other stock route"; nav spec |
| Missing permission or Pharmacy off                | 401 without a token, 403 without a tick, 403 when the module is off for the branch even with the tick                                           | Endpoint specs                                                            |
| Bad input                                         | 1 to 20 ids, odd characters refused, duplicates counted once                                                                                    | Endpoint spec "refuses no ids, too many ids and odd characters"           |
| The hint blocking prescribing                     | The hint is a read-only line; a failure shows a calm line; a hint for another medicine is ignored when the medicine changes                     | Hint spec; editor spec                                                    |
| The hint appearing when it should not             | Off by default; on only for listed, picked medicines in the editable box, only when the consult page says so (tick AND module)                  | Editor spec, consult page spec (4 combinations)                           |
| Existing PharmacyAdmin roles without the new tick | `roles:upgrade` gives them the tick; new roles get it by themselves                                                                             | Roles spec (admin set is the whole catalog); access endpoint spec         |

**Not covered by tests:** a real doctor session in the browser; a very long prescription (20 medicines at once is the API limit, the box asks one medicine at a time); Playwright (not added).

**Verdict: safe to approve.** It touches the shared OPD prescription box (web only, off by default) and adds a permission code: after merging run `npm run prisma:seed` and `npm run roles:upgrade`.

## Files changed

| Area    | Files                                                                                                                                                                  |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API     | `pharmacy-stock-api.*` (route, service, config), `pharmacy-roles.ts`, `prisma/seeds/modules/pharmacy.ts` (the code), two catalog tests (15 to 16)                      |
| Web     | `stock-hint.tsx`, `availability-client.ts`, one route handler, copy (`pharmacy.availability`), the three OPD files above, `config/modules` (the tick opens no section) |
| Tests   | API endpoint spec (9); web hint spec (4), editor spec (3), route spec (2), nav spec (+1), consult page spec (+1)                                                       |
| Postman | `postman/collections/hospigo-pharmacy-stock-check.postman_collection.json` (no password, token or key)                                                                 |
| Docs    | decisions, tracker, CURRENT STATE, CHANGELOG, API reference, pharmacy README                                                                                           |

## Module checklist

- [x] Zero hardcoding (copy file, config; no hospital name)
- [x] No new table, so no new RLS or GRANT; the route reads tenant- and branch-filtered rows under forced RLS
- [x] Token never in the browser; JSON 401 and 403 from the route handler
- [x] Pharmacy imports nothing from Radiology, `imports`, `print-templates` or `numbering`
- [x] Nothing writes to OPD tables; no OPD API file changed
- [x] Phone, tablet and wide: one text line in the existing prescription row

## Tests (before to after)

API 1694 to 1703 tests (126 to 127 suites). Web 2249 to 2260 tests (204 to 207 suites).

## Deploy

No migration. `npm run prisma:seed -w @hospigo/api` and `npm run roles:upgrade -w @hospigo/api` on each database after merging.

## Not done

The Doctor starting set does not hold the tick yet; the hint in the amend panel; the nearest branch that has the stock; Playwright.
