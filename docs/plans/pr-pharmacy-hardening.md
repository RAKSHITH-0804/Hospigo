# Pharmacy hardening: audit findings M1, M2, L1, L2, L3, L4, L6 (base: `feature/pharmacy-p4b-stock-screens`)

**Title:** `fix(pharmacy): hardening after the independent audit (composite foreign keys, status guard, append-only records, purchase order idempotency key, 409 on a second opening import)`

**Base:** `feature/pharmacy-p4b-stock-screens` (it contains Parts 1 to 7: merge those PRs first, then change this PR's base to `develop`). **Review-gate change** (migrations, grants stay as they were, triggers).

## What this is

Five small database and API fixes found by the independent review, one concern per migration, nothing edited in place (the earlier migrations are pushed).

| Migration                                | Concern                                                                                                                                                                                                                                  | Finding    |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `20261204160000_pharmacy_hardening`      | composite FKs for the people and medicine of an opening import; the import status guard also freezes `file_name`, `period`, `posted_*`, `undone_*` outside their own move; a transfer line changes only while its transfer is IN_TRANSIT | M1, M2, L2 |
| `20261204161000_pharmacy_append_only`    | view log, PO receipt links and posted opening-import rows refuse UPDATE, DELETE and TRUNCATE for the owner too; a posted import cannot be deleted                                                                                        | L4         |
| `20261204162000_pharmacy_po_idempotency` | purchase order creation carries an idempotency key and a request hash (unique per hospital)                                                                                                                                              | L1         |

API: creating a purchase order now REQUIRES a key (web form and specs updated); a second opening import approved in the same moment for the same branch and year answers 409 (L3). L6 is a documented race for the billing step (`docs/decisions/decisions-hardening.md`).

## Shared files (flagged)

| File                                                   | Change                                                  |
| ------------------------------------------------------ | ------------------------------------------------------- |
| `apps/api/prisma/schema.prisma`, three migrations      | two columns on `pharmacy_purchase_orders`; no new table |
| `apps/api/src/database/rls.tenant-hq.security.spec.ts` | the PO sample row carries the key                       |
| Permission codes, OPD, print templates, numbering      | none                                                    |

## How to try it

1. Apply the migrations (`npm run prisma:migrate -w @hospigo/api`, or `npm run dev:reset`).
2. Purchase orders, New order, press Save twice quickly: one order. Change a line and save again after an error: still one order per saved request.
3. Opening stock: nothing visible changes; two files approved at once for one year: one posts, the other says the year already has an import.

## Self-review

| Failure                                                                     | What stops it                                                               | Test                                                                               |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| A person or medicine of another hospital named on an import                 | composite foreign keys                                                      | DB spec "the people and the medicine of an import are real"                        |
| `period`, `file_name`, `posted_*` rewritten (also by the application login) | guard trigger per move                                                      | DB spec "the file name never changes ..." (owner and application login)            |
| A line of a confirmed transfer edited                                       | trigger checks the parent status under a share lock                         | DB spec (owner and application login) + the receive path still passes              |
| Owner edits or deletes the view log, receipt links or posted rows           | refusal triggers (row and TRUNCATE)                                         | DB specs and the prescription endpoint spec                                        |
| A posted import deleted with its rows                                       | delete refusal on posted or undone imports                                  | DB spec                                                                            |
| Double click makes two orders                                               | key + hash, unique per hospital, loser re-reads                             | endpoint specs: replay, another body, no key, odd key, two at once, another branch |
| Key reused for another request or branch                                    | 409 IDEMPOTENCY_KEY_REUSED                                                  | endpoint specs                                                                     |
| Second import for the year approved at once                                 | unique index, mapped to 409, transaction rolled back                        | endpoint spec (one file wins); DB spec for the index                               |
| Old orders without a key                                                    | migration backfills `legacy-<id>` with the owner trigger off, then NOT NULL | the migration runs on the fixture database                                         |
| RLS and privilege lists                                                     | unchanged; the isolation spec carries the new sample values                 | rls spec, privilege specs                                                          |

**Not covered by tests:** the unique-violation branch of L3 is timing dependent (the normal check usually answers first); the index itself is tested in the DB spec. A browser run of the double click.

**Verdict: safe to approve.** Review the three migrations (the guard functions are replaced with CREATE OR REPLACE).

## Tests (before to after)

API 1747 to 1759 tests (130 suites). Web 2279 to 2282 tests (210 suites). Playwright: 27 existing Pharmacy tests + 2 new smoke tests = 29 passed. Newman: 10 Pharmacy collections, 277 requests, 388 assertions, 0 failed.

## Deploy

Three migrations: `20261204160000_pharmacy_hardening`, `20261204161000_pharmacy_append_only`, `20261204162000_pharmacy_po_idempotency`. No seed, no `roles:upgrade`.

## C1: hardcoding scan of all Pharmacy code (commit "refactor(pharmacy): one list of permission codes ...")

Fixed (behaviour identical):

- The 16 Pharmacy permission codes were written as strings in 20 files. They now live once in `PHARMACY_PERMISSION` (API: `pharmacy-stock.config.ts`; web: `config/pharmacy-permissions.ts`); every config, controller, role set and page uses the names. The reference catalog (prisma seed) stays the list with the words.
- `iso = d.toISOString().slice(0, 10)` was copied into six files: one `isoDate` helper in `stock-time.ts`.
- Transaction time limits (60 s, 120 s) in four services: `PHARMACY_JOB_TIMEOUT_MS` in config.
- Line caps written inline (200 in the receipt rules, 500 in the transfer receive rules) and opening-import text caps (200, 200, 60): config values (`STOCK_LIMITS.maxLines`, `maxReceiveLines`, `fileNameMax`, `cellTextMax`, `codeMax`).
- `Intl.NumberFormat('en-IN')` in `stock-format.ts` now uses `moneyConfig.locale`; the `YYYY-MM-DD` placeholder (twice) moved to the purchase order copy.

Borderline, NOT changed (listed for your decision):

- Web `maxLength={n}` on about 60 inputs (60, 300, 7 ...): they mirror the API limits; a shared "field limits" config would be cleaner but touches every form.
- `DEFAULT_HOSPITAL_ZONE = 'Asia/Kolkata'` in `stock-time.ts` (a named default, used when the hospital has no zone), and the `Rs` in the opening-stock sheet column headers (config, not copy).
- Role template descriptions in `pharmacy-roles.ts` (words shown in the Roles screen, kept in the API with the role sets).
- Swagger `summary` texts (developer documentation, not user text).
- The medicines and suppliers screens still hold their own `maxLength` values and the old stock-api page size defaults (pre-existing, outside this run).
- No user-visible text contains demo, test, dev, mock or seed (the word "sample file" in the upload help is about the download, not data).

## C2: live checks on the isolated test stack (hospigo_test, ports 3100 and 3101; the dev database was not touched)

- **Newman:** all 10 Pharmacy collections (p1-0 access, medicines, suppliers, stock, opening import, prescription inbox, transfers, purchase orders, stock check, stock changes): 277 requests, 388 assertions, **0 failed**. No code change was needed.
- **Playwright, existing Pharmacy specs (27 tests):** 3 real failures, all caused by the new tabs, fixed in the specs (tab names matched exactly; the suppliers tab-order check no longer lists every tab; the medicines tests open the Medicines tab on purpose).
- **Real bugs found by the live run and fixed in the code** (with regression tests):
  1. After "Upload a list" the Back link returned to the first tab (Prescriptions) instead of Medicines. The Pharmacy page now opens on `?tab=<name>` (ignored when unknown or not allowed); the upload, purchase order print and prescription print Back links use it. Tests: page spec (2).
  2. The stock audit panel showed "Start an audit" before its list had loaded, so a person could press Start while an audit was already open (the button then vanished mid-click). It now waits for the list. Test: screen spec.
- **New `e2e/pharmacy-smoke.spec.ts` (2 tests, stable 3 runs in a row):** one sign-in per person; every tab for the PharmacyAdmin (Prescriptions, Stock, Opening stock, Purchase orders, Transfers, Stock changes with the audit start, count sheet, Approve and Cancel) and for the Pharmacist (no Opening stock, no Purchase orders, no Receive goods, no write-off or returns sections, counting but no Approve or Cancel); each tab: no error state, no danger alert, no console error, no sideways scroll at phone width (375).
- Not covered (cheap enough only with seeded data): the prescription print page and the doctor stock hint in the browser.

## C3: showcase data (what `dev:reset` builds)

`showcase-data.spec.ts` and `showcase-setup.spec.ts` (12 tests) pass with all migrations including the new ones, and `e2e:fresh` (which builds the demo hospitals, stock and prescriptions) ran clean on the fixture database. The showcase makes stock through the receipt route and prescriptions through the OPD API; it makes no transfers, orders, imports or audits, so none of the new append-only or key rules can be hit by it.
