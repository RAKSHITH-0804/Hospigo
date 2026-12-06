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

API 1747 to 1759 tests (130 suites). Web 2279 to 2279 tests (210 suites; the PO form spec gained an assertion).

## Deploy

Three migrations: `20261204160000_pharmacy_hardening`, `20261204161000_pharmacy_append_only`, `20261204162000_pharmacy_po_idempotency`. No seed, no `roles:upgrade`.
