# Pharmacy review fixes (base: `feature/pharmacy-hardening`)

**Title:** `fix(pharmacy): review fixes (inbox without a cut-off, pharmacy.stock.import, rate limits, pinned trigger paths, small fixes, plan deviations recorded)`

**Base:** `feature/pharmacy-hardening` (nothing of the Pharmacy stack is in `develop` yet: merge the stack in order, then change this PR's base to `develop`). **Review-gate change** (a permission, a migration, rate limits). The CI part is a separate commit on `ci/faster-ci` (not in this branch).

## What changed (one commit per item)

| #   | Item        | What                                                                                                                                                                                               |
| --- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Inbox cap   | The inbox filters (status, open only, search) and pages in SQL; `total` is real; the 1000-candidate cut-off is gone.                                                                               |
| 2   | Permission  | New code `pharmacy.stock.import` gates opening import **approve and undo only**. Held by the PharmacyAdmin template, not the Pharmacist. Upload, preview, list stay on `stock.receive`.            |
| 3   | Rate limits | Upload, export and write routes of the Pharmacy are limited per person per minute (same Redis counter as the login, 429 + `Retry-After`, limits in `PHARMACY_RATE_LIMITS`).                        |
| 4   | SQL         | Migration `20261204170000_pharmacy_trigger_search_path`: `ALTER FUNCTION ... SET search_path = pg_catalog, public` on the 20 Pharmacy trigger functions; a catalog test fails on any unpinned one. |
| 5   | Small fixes | Notices use the injected clock; no N+1 in supplier returns; settings save waits; unused exports removed; sentences for every API error code; `saveCounts` race test.                               |
| 6   | CI          | `cancel-in-progress` only for pull requests (commit on `ci/faster-ci`).                                                                                                                            |
| 7   | Docs        | `decisions-plan-deviations.md` (the deliberate differences from the plan PDF), decisions-p1-4a item 9, tracker, one CURRENT STATE paragraph, CHANGELOG, API reference.                             |

## Deploy

- One migration: `20261204170000_pharmacy_trigger_search_path` (no table, grant or RLS change). `npm run prisma:migrate -w @hospigo/api`, or `npm run dev:reset`.
- **`npm run prisma:seed` adds the code `pharmacy.stock.import` to a database, and `npm run roles:upgrade` is NEEDED so existing PharmacyAdmin roles get the tick** (without it nobody but SuperAdmin and Admin can approve or undo an opening import in an existing hospital). `dev:reset` covers the dev data. New hospitals get it from the starting sets.
- Optional env keys (numbers): `PHARMACY_RATE_LIMIT_WRITE_PER_MIN`, `PHARMACY_RATE_LIMIT_UPLOAD_PER_MIN`, `PHARMACY_RATE_LIMIT_EXPORT_PER_MIN`.

## How to try it

1. Sign in as the Pharmacist: Opening stock tab is not offered the Approve and Undo buttons; with the API, approve and undo answer 403. As the PharmacyAdmin they work.
2. Inbox: a branch with many prescriptions pages through all of them; the count at the bottom is the real total.
3. Press a write button very fast (more than the limit): the answer is "too many requests".

## Self-review (items 1 to 4)

| Failure                                                                   | What stops it                                                                               | Test                                                                                                                                     |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| An open prescription older than 1000 newer ones disappears from the inbox | no cap: filters and paging in SQL before the page is cut                                    | endpoint spec with 1005 newer completed prescriptions: the older open one is listed, totals are exact, no gap or duplicate between pages |
| Paging boundary: last page, page past the end                             | `LIMIT/OFFSET` on a counted result                                                          | spec: the last page holds exactly the rest, a page beyond is empty with the same total                                                   |
| Another branch or hospital sees these prescriptions                       | tenant and branch in the SQL and in the follow-up read                                      | spec: east branch and hospital B lists exclude them                                                                                      |
| Search with `%` or `_` acts as a wildcard, or the filter is slow          | `strpos(lower(...))`, no wildcards                                                          | existing search specs still pass                                                                                                         |
| Pharmacist posts or undoes a whole opening import                         | the route needs `pharmacy.stock.import`, which the Pharmacist template lacks                | spec: Pharmacist 403 on approve and undo of a real import, stock unchanged; PharmacyAdmin succeeds; Postman requests                     |
| Existing PharmacyAdmin roles lose the ability after the change            | `roles:upgrade` gives them the tick (stated in Deploy, CHANGELOG and the handoff)           | roles spec: the admin set is the whole catalog (17 codes)                                                                                |
| Refused calls use up someone's limit, or one person blocks another        | the guard runs after the auth and permission guards; the count is per person                | spec: 6 refused calls (403) never become 429; a second person is unaffected; reads are never limited                                     |
| Uploads and exports can be repeated without end                           | their own counts (10 and 20 a minute by default)                                            | spec: upload and export 429 after their limit, independent of writes                                                                     |
| A tests-only change turns the limits off in production                    | the limits default in config; only the test setup and the e2e stack raise them              | `PHARMACY_RATE_LIMITS` spec checks the keys; defaults 120, 10, 20                                                                        |
| An unpinned trigger function is added later                               | a catalog test lists every Pharmacy trigger function and fails on one without `search_path` | `pharmacy-function-safety-db.spec.ts` (4)                                                                                                |
| The `ALTER FUNCTION` changes what a guard does                            | bodies are not redefined                                                                    | all existing trigger and DB specs pass unchanged                                                                                         |

**Not covered by tests:** the unique-violation timing of nothing here; a browser run of the rate-limit message (the web shows the generic error text for a 429); the medicine and supplier list upload (shared imports route) has no rate limit yet.

**Verdict: safe to approve.** Run `prisma:seed` and `roles:upgrade` after merging.

## Tests (before to after)

API 1759 to 1770 tests (130 to 132 suites). Web 2282 to 2283 tests (210 suites). Lint and format clean. Newman: all 10 Pharmacy collections run on the isolated stack: 277 requests, 388 assertions, 0 failed (the opening-import collection was the one changed). Playwright smoke, landing and stock specs: 15 passed.

## Not done

Idempotency on the opening upload and master creates; the 2031/2032 test expiries (both skipped as asked); a rate limit on the shared medicine and supplier list upload; pinning the four pure helper functions.
