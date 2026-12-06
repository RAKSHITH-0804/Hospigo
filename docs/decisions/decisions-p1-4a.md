# Decisions, Pharmacy P1-4a (stock API)

Branch `feature/pharmacy-p1-4a-stock-api`, stacked on `feature/pharmacy-p1-3-stock-engine`. Third of four PRs. One migration: `20261203150000_pharmacy_settings`. Routes only; the screens are PR 4 (P1-4b).

## Routes (all under `/pharmacy/stock`, all need the Pharmacy module on for the branch)

| Route                              | Permission                | What it does                                                                                  |
| ---------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------- |
| `GET settings`                     | `pharmacy.stock.read`     | The days for "expiring soon" (default 90) and its limits                                      |
| `PUT settings`                     | `pharmacy.settings.write` | Change the days (1 to 730); audited                                                           |
| `GET overview`                     | `pharmacy.stock.read`     | One row per medicine for this branch: sellable, expired, expiring-soon units, earliest expiry |
| `GET batches`, `GET batches/:id`   | `pharmacy.stock.read`     | The batches (filter available, expiring, expired, empty, all) and one batch with its history  |
| `POST batches/:id/adjust`          | `pharmacy.stock.adjust`   | A plus or minus correction with a written reason (an ADJUSTMENT movement); audited            |
| `POST receipts/preview`            | `pharmacy.stock.receive`  | The arithmetic of a receipt as the form shows it; nothing is saved                            |
| `POST receipts`                    | `pharmacy.stock.receive`  | Receive goods: receipt, lines, batches, movements, all or nothing; audited                    |
| `GET receipts`, `GET receipts/:id` | `pharmacy.stock.receive`  | The receipts of this branch (search by invoice number) and one receipt                        |

## Decisions in plain words

1. **Hospital, branch and user come from the token only.** Every query filters by the token's hospital and branch; a batch or receipt of another branch or hospital is a 404.
2. **Cost prices are for people who may receive stock (changed in P1-4b from "receive or adjust"; see `decisions-p1-4b.md`), enforced in the answer.** Without `pharmacy.stock.receive` or `pharmacy.stock.adjust` on the active branch the cost fields are left out of the JSON (not nulled): batch cost, movement cost. MRP stays visible. The receipt routes need `receive`, so they always show cost.
3. **Idempotency.** Writes take an `Idempotency-Key` header (or the body field `idempotencyKey`). No key is a 400 `KEY_REQUIRED`. The same key and content returns the same result with `replay: true`; other content is a 409 `IDEMPOTENCY_KEY_REUSED`.
4. **Errors.** Shape and type problems are a 400 `PHARMACY_INVALID` with `field` and `reason` (a line is named `lines.0.enteredQuantity`). Things that can be put right by changing the request or the situation are a 409 `PHARMACY_CONFLICT` with `reason` (`INSUFFICIENT_STOCK`, `MRP_MISMATCH`, `EXPIRY_MISMATCH`, `DUPLICATE_INVOICE`, `MEDICINE_INACTIVE`, `MEDICINE_OFF_FOR_BRANCH`, `EXPIRED_STOCK_CANNOT_BE_RECEIVED`, ...). A batch that is not here is a 404. One mapper, `pharmacy-stock-api.errors.ts`.
5. **Strict bodies.** Unknown fields are refused (`FIELD_UNKNOWN`); numbers must be numbers (`"4"` is refused); an expiry is `MM/YYYY`, `YYYY-MM` or an exact date.
6. **Time.** "Today", "in the future" and "expired" are decided in the hospital zone (`opd_settings.timezone`, else Asia/Kolkata) from the injected clock, never the server day. Tested at 20:00 UTC (already the next day in India).
7. **The shelf quantity is always sent with a breakdown** (`boxes`, `packs`, `units`) computed by the shared tested helper in the engine, so the web never repeats the arithmetic (757 tablets, 15 a strip, 10 strips a box = 5 boxes, 0 strips, 7 tablets).
8. **Settings.** A new table `pharmacy_settings` (one row per hospital, made on first save; no row means 90 days; range 1 to 730; forced RLS; no delete). Only one field now.
9. **Adjust.** Plus or minus, a reason of 1 to 300 characters, never below zero, no approval. Since the Stock changes tab (P4(b)) a correction also writes a notice (STOCK_ADJUSTMENT) for the branch; the first version of this step wrote none. It works on expired stock and on a deactivated or switched-off medicine (decision 11). The audit row stores the direction, not the reason text.
10. **Overview.** Medicines that are on for the branch, plus any medicine that still has stock there even if it was switched off. Search text is escaped for `ILIKE` so `%` and `_` match literally.

## What I decided that was not in the task

- The route names and the split of permissions (receipts need `receive`, not `read`).
- Strict body checks (unknown field refused).
- The settings table instead of a column on `opd_settings` (Pharmacy must work with OPD off).
- `engine`: an invalid batch number in a receipt line now names its line (`lines.N.batchNumber`).

## Tests

`pharmacy-stock.endpoints.spec.ts` (30, over HTTP on `hospigo_test`: who may call, preview, receive, replay, duplicate invoice, races, bad input, time zone, cost rule, overview, filters, hospital isolation, adjust, settings, structure lock), database spec cases for the settings table, a `sampleB` row for `pharmacy_settings`, Postman collection `hospigo-pharmacy-stock` (35 requests).

## Not done

Screens (PR 4), selling, billing, GST, discounts, purchase orders, transfer screens, opening-stock import, audit screens, notifications, GRN numbers, receipt print.
