# Remaining stock screens: write-off, disposal, supplier returns, stock audit (base: `feature/pharmacy-p6-doctor-stock-check`)

**Title:** `feat(pharmacy): P4(b) stock write-off, expired disposal, supplier returns and stock audit (API, screens, Postman)`

**Base:** `feature/pharmacy-p6-doctor-stock-check` (stacked: merge the doctor stock check PR first, then change this PR's base to `develop`).

## What this is

A new **Stock changes** tab in the Pharmacy page, for four jobs that all move stock through the stock engine and tell the branch administrators (a notice):

1. **Write off** units of one batch with a written reason (damaged, lost).
2. **Dispose of expired stock** (an expired batch only; all that is left or a part).
3. **Supplier return**: batches going back to a supplier with a reason each and an optional credit note number. Kept apart from a write-off, and never edited afterwards.
4. **Stock audit**: start an audit (a count sheet of every batch with stock), type the counts, then an administrator approves (only the differences are posted, as corrections) or cancels. One open audit per branch.

The single-batch correction that already existed (Stock, batch, correct the quantity) now also writes a notice.

## Shared files (flagged)

| File                                                                        | Change                                                   | Why it is minimal                      |
| --------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------- |
| `apps/api/prisma/schema.prisma` and two new migrations                      | four new tables (see Deploy)                             | Nothing existing is altered            |
| `apps/api/src/app.module.ts`                                                | registers the new module                                 | One line                               |
| `apps/api/src/modules/pharmacy-stock/pharmacy-stock-api.service.ts`, module | `adjust` writes a notice (needs `PharmacyNoticesModule`) | Same transaction, nothing else changes |
| `apps/api/src/database/rls.tenant-hq.security.spec.ts`                      | sample rows for the four new tables                      | Required for every new table           |
| `apps/web/src/components/pharmacy/transfers-screen.tsx`                     | shows only transfer notices                              | Other kinds would show as blank alerts |
| `apps/web/src/app/app/pharmacy/page.tsx`, `config/staff-copy/pharmacy.ts`   | the new tab and its copy                                 | Additive                               |
| Permission catalog, roles, OPD, print templates, numbering                  | **none**                                                 | Uses the three existing codes          |

## How to try it

1. Apply the two migrations to your dev database (`npm run prisma:migrate -w @hospigo/api`). Sign in as the PharmacyAdmin (it holds `pharmacy.stock.writeoff`, `.adjust` and `.audit`).
2. Pharmacy, **Stock changes**, "Write-off and expired stock": pick a batch, **Write off**, type units and a reason: the batch quantity drops and a notice appears at the top. Without a reason the form refuses.
3. Switch the list to **Expired**: **Dispose** takes the rest off the shelf. A batch that has not expired has no Dispose button.
4. "Supplier returns", **New supplier return**: choose a supplier, add a batch, units and a reason, save. The stock drops, the return appears in the list and its details open.
5. "Stock audit", **Start an audit**: type counts for a few lines, **Save counts**. Sign in as a Pharmacist (no audit tick): no Approve button. As the admin: **Approve and post differences**: only the lines whose count differs change the stock (see Stock, batch history: reason "Stock audit").
6. Start a second audit while one is open: refused with a plain sentence.

## Self-review

| Failure                                                                  | What stops it                                                                                                                                                                                                     | Test                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Another branch's or hospital's batch touched                             | Every lookup filters the token's tenant and branch; a foreign id is 404 (or 400 BATCH_NOT_FOUND in a return); forced RLS on all four tables                                                                       | Endpoint spec (east branch and hospital B calls); DB spec; isolation spec                                                                                                                                                                                     |
| Missing permission                                                       | `writeoff`, `adjust`, `audit` per route; 401 with no token, 403 for nobody and a stock reader; the counter may not approve                                                                                        | Endpoint spec "who may call" (all 11 routes)                                                                                                                                                                                                                  |
| Replayed request                                                         | Idempotency key per request; same key and body answers the first result, same key and another body is 409; a repeated disposal works although the batch is empty                                                  | Endpoint specs (write-off, disposal, return); a bug found and fixed by the disposal replay test                                                                                                                                                               |
| Two requests at once                                                     | Two approvals post the differences once; two audit starts leave one OPEN audit (unique index); a count cannot enter after an approval (share-locked parent)                                                       | Endpoint specs "two approvals", "two people starting"; DB spec                                                                                                                                                                                                |
| Stock below zero                                                         | The engine refuses (INSUFFICIENT_STOCK); a supplier return or an audit approval with one bad line posts nothing                                                                                                   | Endpoint specs "all or nothing", "posts nothing when a difference cannot be applied"                                                                                                                                                                          |
| A sale taken off twice (audit H1: 20, sell 5, count 15, stock became 10) | A count stores the batch quantity at the moment it is typed; approval posts `counted - that quantity`; a batch that moved after its count blocks the approval until a recount; checked again under the batch lock | Endpoint specs "a sale made BEFORE the count is typed is not taken off twice", "a sale AFTER the count blocks that line until it is counted again", "posts nothing for any line while one line is moved"; web spec "marks a batch that moved after its count" |
| Expired stock written off as a loss / fresh disposed                     | Disposal only for an expired batch (409 NOT_EXPIRED)                                                                                                                                                              | Endpoint spec                                                                                                                                                                                                                                                 |
| Editing or deleting the record afterwards                                | Returns: update trigger for everyone, no DELETE grant; audits: status path trigger, finished audits and their lines never change; column-level UPDATE grants only                                                 | DB spec (owner and app login)                                                                                                                                                                                                                                 |
| Personal or free text in the audit log                                   | Audit rows hold kind, units and counts; the reason text is not copied                                                                                                                                             | Endpoint spec (write-off audit row)                                                                                                                                                                                                                           |
| Bad input                                                                | Strict body shapes (unknown fields refused), whole numbers, reasons required and capped, 1 to 50 return lines, 500 count lines                                                                                    | Rules spec (5), endpoint specs                                                                                                                                                                                                                                |
| Notices of the new kinds showing blank in Transfers                      | The Transfers tab filters to its own kind; the Stock changes tab shows the five new kinds                                                                                                                         | Web screen spec                                                                                                                                                                                                                                               |

**Not covered by tests:** a real browser session; an audit of thousands of batches in the screen (the API limit is 2000 batches, the sheet renders one row each); Playwright (not added); running the Postman collection against a live stack (it checks permissions, shapes and 4xx answers only; the full flows are proved in the endpoint spec).

**Verdict: safe to approve, with two review-gate notes** (audit fixes H1, M3, M4 and L5 are in the last commits; migration `20261204155000_pharmacy_audit_count_snapshot` adds the stored quantity). It moves stock and adds four tenant tables: please read the two migrations (triggers and grants) and the approval flow in `pharmacy-stock-actions.service.ts`. After merging, apply the migrations.

## Files changed

| Area    | Files                                                                                                                                                                                                                           |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API     | new module `pharmacy-stock-actions/` (config, rules, service, controller, module), `pharmacy-stock-api.service.ts` and `.module.ts` (notice on adjust), `app.module.ts`, `schema.prisma`, two migrations                        |
| Web     | `stock-changes-screen.tsx`, `stock-returns-panel.tsx`, `stock-audit-panel.tsx`, `actions-client.ts`, `actions-types.ts`, `actions-errors.ts`, nine route handlers under `api/staff/pharmacy/stock/`, copy `pharmacy-actions.ts` |
| Tests   | API endpoint spec (23), DB spec (10), rules spec (5), isolation sample rows; web screen spec (10), route spec (3), errors spec (3)                                                                                              |
| Postman | `postman/collections/hospigo-pharmacy-stock-changes.postman_collection.json` (no password, token or key)                                                                                                                        |
| Docs    | decisions, tracker, CURRENT STATE, CHANGELOG, API reference, pharmacy README                                                                                                                                                    |

## Module checklist

- [x] Zero hardcoding (copy file, config; no hospital name)
- [x] Every new table has `tenant_id`, forced RLS, explicit GRANT lines, no DELETE grant, and RLS, privilege and trigger tests
- [x] Token never in the browser; JSON 401 and 403 from the route handlers; same-origin and JSON checks on every write
- [x] Pharmacy imports nothing from Radiology, `imports`, `print-templates` or `numbering`
- [x] Nothing writes to OPD tables
- [x] Money untouched (quantities only); audit stores counts and words only
- [x] Phone, tablet and wide: tables stack on a phone; forms use the existing cluster layout

## Tests (before to after)

API 1703 to 1747 tests (127 to 130 suites). Web 2260 to 2279 tests (207 to 210 suites).

## Deploy

Two migrations: `20261204140000_pharmacy_supplier_returns` and `20261204150000_pharmacy_stock_audits`. Run `npm run prisma:migrate -w @hospigo/api` on each database (or `npm run dev:reset` for the dev one). No seed, no `roles:upgrade`.

## Not done

Print or PDF of the audit sheet; approving an audit partly; a reason list; Playwright.

## Audit fixes added to this PR

- **H1** count snapshot (`count_system_quantity`), recount, refusal while moved, repeat check under the batch lock. **M3** wording corrected (two permissions, not two people). **M4** audit for a selection (name, form, letters), 2000-batch cap with a message that points to the selection, list returns summaries only. **L5** exact assertions in the adjust-notice and web route specs, DB test for the audit-lines cross-hospital foreign key.
- Tests: see the counts below (they include these fixes).
