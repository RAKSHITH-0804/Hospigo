# PR 4 of 4: stock screens (base: `feature/pharmacy-p1-4a-stock-api`)

**Title:** `feat(pharmacy): P1-4b stock screens (shelf, batches, receipts, receive goods, correct a batch)`

## What this is

The **Stock** tab of the Pharmacy page. Three views (On the shelf, Batches, Receipts), a **Receive goods** form, a batch window with its history and a small "Correct this batch" form, and the "days before expiry" setting. Plus realistic stock in the dev data (`npm run dev:reset`). No migration and no API change. Selling, billing, GST, offers, purchase orders, transfers, opening-stock import, audit screens, GRN numbers and receipt print are not part of this.

## How to try it (after `npm run dev:reset`)

1. Sign in as the Nandavana PharmacyAdmin (`docs/guides/dev-accounts.md`) and open Pharmacy, then the **Stock** tab: the shelf has the 30 medicines, a few Low and a few Expiring soon.
2. Press **Receive goods**: pick a supplier, type an invoice number, add an item (search a medicine, batch number, expiry `12/2031`, Received as box, quantity 2, price per box, MRP per pack). The total appears under the items. Save.
3. Open **Batches**, press Open on the new batch: see the history; correct it by 5 units with a reason; see the new quantity and the "Corrected" row.
4. Try the same invoice number again: it is refused in words.
5. Sign in as the Pharmacist: there is a correction form in the batch window, but no Receive goods button, no Receipts view, no cost and no days field. Look at phone, tablet and wide widths.

## Self-review (screens only; the API and database were reviewed in PR 2 and PR 3)

| Failure                                | What stops it                                                                                                          | Test                                                                    |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Double click or retry adds stock twice | One idempotency key per open form, kept across retries; the Save button is disabled while saving                       | Screen spec "sends one keyed receipt"; API replay tests (PR 3)          |
| Web arithmetic drifts from the API     | The web shows the API preview and breakdown; the only web math is rupees to paise                                      | Helper spec (rupees, 0 price allowed, 0 MRP refused, fractions refused) |
| Cost shown to the wrong person         | The API leaves cost out; the web draws the column only when `canSeeCost` and the row has a cost                        | Screen specs "no cost column when the API says no"; e2e Pharmacist      |
| Permission shown but not held          | Buttons and forms follow the permissions given by the server page; the API still refuses a call without the permission | Page spec, e2e Pharmacist                                               |
| Raw upstream text on screen            | Every refusal goes through one mapper to sentences from the copy file; unknown reasons get a calm fallback             | Helper spec `stockErrorMessage`                                         |
| Wrong item number in an error          | Blank rows are not sent; the API's line number is mapped back to the form row                                          | Helper spec "maps API line numbers through the sent rows"               |
| Tokens or patient data in the browser  | All calls go through Next route handlers with the session cookie; nothing is stored in browser storage                 | Same pattern as the other tabs; copy scan and storage scans pass        |
| Layout breaks on small or wide screens | Auto-fit grids, stacked table cards on phones                                                                          | e2e: no sideways scroll at phone, tablet and wide, with the modal open  |
| Showcase seed talks to the wrong DB    | The showcase test calls `prepareTestEnv()` before booting the app; the real seed has its own dev-only guards           | Showcase setup spec (stock case)                                        |

**Not covered by tests:** a very long list of items in the receive form; a screen-reader pass; the phone card layout shows unlabeled dashes for empty cells (a follow-up).

**Verdict: safe to approve.** Decisions for Rakshith: see `decisions-p1-4b.md` (the Pharmacist can correct a batch but not receive and sees no cost; cost is tied to the receive permission; modal receive form; showcase stock).

## Tests (before to after)

Web 2130 to 2165 tests (188 to 191 suites): helpers 18, screens 13, page 4; the old Pharmacy page specs were adjusted on purpose. API 1511 to 1512 tests (114 suites; the showcase setup spec gained one case). Playwright: the new Stock spec has 8 tests, all passing together with the Medicines, Suppliers and landing specs. Lint, format and TypeScript clean.

## Deploy

Nothing to run for the code. To see the stock in dev data: stop the servers, then `npm run prisma:migrate -w @hospigo/api` (PRs 1 to 3 add migrations) and `npm run dev:reset` (read "Before you reset" in `docs/guides/dev-commands.md`).

## Not done

Selling, billing, GST, discounts and offers, purchase orders, transfer screens, opening-stock import, audit screens, notifications, GRN numbers, receipt print, write-off and supplier-return screens.
