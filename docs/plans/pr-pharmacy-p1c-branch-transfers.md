# Branch transfers (base: `feature/pharmacy-p2a-prescription-print`)

**Title:** `feat(pharmacy): P1c(a) branch transfers (In Transit, receiver confirms, mismatch flagged to both branches) and in-app notices`

**Base:** `feature/pharmacy-p2a-prescription-print` (stacked: merge the print PR first, then change this PR's base to `develop`).

## What this is

A **Transfers** tab for people who may adjust stock. **New transfer**: choose another branch that runs the Pharmacy, add medicines (boxes, packs or units), send. The stock leaves your shelf at once (earliest expiry first) and the transfer is **In Transit**. The other branch opens it, types what really arrived per batch and confirms; the stock is added to its shelf with the same batch number, expiry and prices. If something is short, the transfer is **Received with a difference** and a notice appears for both branches. There is no cancel: a mistake is put right by a reverse transfer. Notices (the smallest notification: a row on the tab, no email) are reused by the stock adjustment work.

## How to try it (after `npm run prisma:migrate -w @hospigo/api` and `npm run dev:reset`)

1. Sign in as the PharmacyAdmin of Nandavana main, Pharmacy, tab **Transfers**, **New transfer**: choose the other branch, search a medicine that has stock, choose Packs, quantity 2, Send. The transfer shows **In transit**; open the Stock tab: the medicine has less.
2. Sign in as the PharmacyAdmin of the other branch (their own branch code and ID): Transfers shows it under "Coming to this branch". Open it: the batches are listed with the number to confirm filled in. Lower one number by 3 and press **Confirm arrival**: status "Received with a difference", "3 short" on that batch; the Stock tab has the stock.
3. Both branches show a notice "A transfer arrived with a difference..." on the Transfers tab. **Open the transfer**, **Mark as read**.
4. Try sending more than is in stock, or a medicine the other branch switched off (Medicines, branch switch): refused in words. Try to type more than was sent when confirming: refused.
5. As the sender, open the transfer: "Waiting for the other branch" and no confirm button. Send a reverse transfer from the other branch to put stock back.

## Self-review

| Failure                                         | What stops it                                                                                                                                                | Test                                                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Wrong hospital sees or confirms a transfer      | Forced RLS on all 3 tables; every query filters tenant and the token's branch; another hospital gets 404                                                     | DB spec (RLS, unset tenant, cross-tenant insert); endpoint spec "only the two branches"                |
| Wrong branch confirms (the sender, a third one) | The confirm query is `... AND to_branch_id = <token branch>`, else 404; the detail is visible to the two branches only                                       | Endpoint specs "only the receiving branch can confirm", "shows the transfer to two branches"           |
| Confirmed twice, or two confirmations at once   | Transfer row locked `FOR UPDATE`; a confirmed transfer returns the same answer for the same numbers, 409 for others; engine keys `recv-<id>-<line>`          | Endpoint specs "second confirmation changes nothing", "two confirmations at the same moment post once" |
| Sent twice (retry, double click)                | Idempotency key + request hash (unique per hospital); engine keys `<key>-<n>`                                                                                | Endpoint spec "safe to repeat"                                                                         |
| Last unit sent by two people at once            | The engine locks the batch rows; one gets INSUFFICIENT_STOCK and its transfer row is rolled back with it                                                     | Endpoint spec "two transfers of the last pack"                                                         |
| Stock appears from nothing or disappears        | Only engine movements (TRANSFER_OUT, TRANSFER_IN) with the transfer as reference; the reconcile check is clean after confirmation                            | Endpoint spec (reconcile query returns no rows)                                                        |
| More received than sent                         | 400, and the database checks `quantity_received <= quantity_sent`                                                                                            | Endpoint spec, DB spec                                                                                 |
| Expired or switched-off medicine moved          | Expired batches are not sent; a medicine switched off at the receiver is refused at send and at confirm; an engine refusal rolls back the whole confirmation | Endpoint specs (expired, off at destination, off in the meantime, expired in transit)                  |
| A confirmed transfer edited or removed          | Trigger and column grants: the status moves once, the line's received quantity is set once, nothing else changes; no DELETE for the application login        | DB spec; endpoint spec "never changed (database)"                                                      |
| Missing permission                              | Every route needs `pharmacy.stock.adjust` (stock reader, receptionist and nobody get 403)                                                                    | Endpoint spec "who may call"                                                                           |
| Bad input                                       | Body shape, unit, quantity, ids, duplicate medicine, same branch, unknown branch, a branch without the Pharmacy: 400 or 409 with the field                   | Endpoint spec "refuses what cannot be sent"                                                            |
| Notices seen by the wrong people                | Notices are read per branch and need `pharmacy.stock.adjust`; marking another branch's notice is 404                                                         | Endpoint spec (shortfall test), DB spec                                                                |
| Names or values in the audit                    | Audit holds counts and words only                                                                                                                            | Endpoint spec "audit rows hold counts and words only"                                                  |

**Not covered by tests:** a very long transfer (50 medicines, many batches); a real two-person run on two browsers (the HTTP spec uses two tokens); Playwright (not added).

**Verdict: safe to approve.** It touches stock, tenant isolation and branches (review gate): please read the migration (triggers, grants) and `pharmacy-transfers.service.ts` (`send`, `receive`) before merging.

## Files changed

| Area      | Files                                                                                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration | `20261204120000_pharmacy_transfers_and_notices` (3 tables, 3 guard triggers, forced RLS, GRANT lines, no DELETE); `schema.prisma` (CODEOWNER area)                              |
| API       | `modules/pharmacy-transfers/` (config, rules, service, controller, module), `modules/pharmacy-notices/` (service, controller, module), `app.module.ts`                          |
| Web       | `transfers-screen.tsx`, `transfer-client.ts`, `transfer-types.ts`, `transfer-errors.ts`, copy `pharmacy-transfers.ts`, 6 route handlers, Pharmacy page tab                      |
| Tests     | API endpoint spec (21), DB spec (7), isolation spec (3 more tables), safety-net allowlist (one raw lock); web screen spec (8), errors spec (3), routes spec (5), page spec (+1) |
| Postman   | `postman/collections/hospigo-pharmacy-transfers.postman_collection.json` (no password, token or key)                                                                            |
| Docs      | decisions, tracker, CURRENT STATE, CHANGELOG, API reference, pharmacy README                                                                                                    |

## Module checklist

- [x] Zero hardcoding (copy file, config files; no hospital or branch name in code)
- [x] Forced RLS and explicit GRANT lines on all three tables; no DELETE; guard triggers
- [x] Stock only through the engine; append-only movements; reconcile clean
- [x] Audit stores counts and words only
- [x] Token never in the browser; JSON 401 and 403 from route handlers; no server actions
- [x] Pharmacy imports nothing from Radiology, `imports`, `print-templates` or `numbering`
- [x] Nothing writes to OPD tables
- [x] Phone, tablet and wide: stacked table cards, modal forms

## Tests (before to after)

API 1609 to 1637 tests (121 to 123 suites). Web 2209 to 2226 tests (197 to 200 suites).

## Deploy

`npm run prisma:migrate -w @hospigo/api` (one new migration). No `roles:upgrade`: no new permission code. For the two-branch try-out use `npm run dev:reset`: the showcase hospital has two branches.

## Not done

A cancel (a reverse transfer instead); a transfer number; choosing the batch to send; email for notices; Playwright.
