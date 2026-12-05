# Decisions, Pharmacy P1-3 (stock tables, rules and the stock engine)

Branch `feature/pharmacy-p1-3-stock-engine`, stacked on `feature/pharmacy-p1-1b-pack-structure`. Second of four PRs. Two migrations: `20261203130000_pharmacy_stock_tables` and `20261203140000_pharmacy_stock_rules`. No screens and no routes yet (PR 3 and PR 4).

## Design in plain words

1. **Movements are the truth.** `pharmacy_stock_movements` is an append-only list: every receipt, sale, write-off, return and correction is one row with a signed quantity in the smallest unit. `pharmacy_stock_batches.quantity_on_hand` is only a cache. A trigger on the movement table changes the cache in the same statement, under a lock on the batch row, and refuses to go below zero.
2. **Nobody edits the cache by hand.** The batch guard trigger refuses an edit of `quantity_on_hand` unless it comes from the movement trigger itself (flag `hospigo.stock_update` AND trigger depth of two). Setting the flag from a plain session does nothing. The application login holds `SELECT, INSERT` plus a column-level `UPDATE (quantity_on_hand)`: that column grant exists only because locking rows (`SELECT ... FOR UPDATE`) needs an UPDATE right on some column; the guard still refuses every write.
3. **Append-only everywhere.** Receipts, receipt lines, batches and movements cannot be updated (except the cache path), deleted or truncated, even by the owner. A correction is a new movement.
4. **Reconcile.** The view `pharmacy_stock_reconcile` (`security_invoker`, so row level security applies to the caller) compares the cache with the sum of movements. An empty answer is the healthy answer. `StockEngine.reconcile` reads it.
5. **One rounding rule.** `scalePaise` (TypeScript, BigInt) and `pharmacy_scale_paise` (SQL) are the same half-up function; a parity test runs 600 random values and the edges. A per-pack cost is `line total x units per pack / total units`, rounded once. A line total is entered quantity x entered price, exactly.
6. **Receipt line proof in the database.** CHECKs recompute units, free units, line total and cost per pack from the entered values and the structure snapshot, so a bad row cannot be written even by a direct insert. A deferred constraint trigger refuses, at commit, a receipt with no line, a header total that is not the sum of its lines, and a line whose movement or batch does not match.
7. **Expiry.** Stored as the last day of the month for MM/YYYY input. A pack is sellable THROUGH its expiry date in the hospital day; the SQL mirror is `pharmacy_is_expired(date, now, zone)`. The database refuses SALE and TRANSFER_OUT of expired stock only (decision 8), so showcase data can backdate receipts; write-off, supplier return, expired and adjustment still work on expired stock.
8. **Time zone.** `opd_settings.timezone` of the hospital, else `Asia/Kolkata`, in one helper (`stock-time.ts`) and one SQL function (`pharmacy_zone`, owner only so a tenant cannot read another's zone).
9. **Financial year** is April to March, as the year it starts in. A supplier invoice number (trimmed, case-insensitive) is unique per supplier per financial year (decision 1); the same invoice in the next year is allowed.
10. **Batches.** One per (hospital, branch, medicine, batch number); the number is trimmed and upper case. A batch keeps the cost of its FIRST receipt; every movement snapshots its own cost (decision 2). Same batch with another MRP or expiry is refused (`MRP_MISMATCH`, `EXPIRY_MISMATCH`).
11. **Pack structure lock (decision 12).** Once a medicine has any batch, `unit`, `units_per_pack` and `packs_per_box` cannot change: the API answers 409 `PACK_STRUCTURE_LOCKED`, the Excel upload turns that row into an exception, and a database trigger raises `pack_structure_locked` for any other path. The pack name, the loose flag and the other fields stay editable. Batches and movements carry a snapshot of the structure.
12. **Medicine off or deactivated (decision 11).** New stock (PURCHASE, TRANSFER_IN) is refused for a deactivated medicine or one switched off for the branch (engine and database). Remaining stock can still be sold, written off, returned and adjusted. Receiving and the branch on/off switch take the same advisory lock (`lockMedicineBranch`), so a receipt can never slip in after the switch.
13. **Idempotency.** Every engine call takes a key (8 to 80 characters, no spaces, no `#`). Movements store `key` or `key#n`; a goods receipt stores the key and a SHA-256 of its content. Same key and content returns the same result (`replay: true`); same key with other content is `IDEMPOTENCY_KEY_REUSED`. `issue` looks again after taking its row locks, so two requests with one key at the same moment take stock once.
14. **A PURCHASE needs a receipt** (engine `RECEIPT_REQUIRED`, and a database CHECK). Stock arriving another way (transfer in) has no receipt.
15. **Caps (decision 10).** 1,000,000 units per line, 2,147,483,647 paise per receipt, 200 lines per receipt. Cost Rs 0 is allowed (free goods), MRP must be above 0, MRP below cost is only a flag (`mrpBelowCost`).
16. **The engine is module-agnostic.** It takes a transaction and a context (`tenantId`, `branchId`, `userId`, hospital `today`), never reads the clock, and has no price, discount or offer logic.

## What I decided that was not in the task

- The receipt key length (8 to 80) and the rule "no `#`" (reserved for line keys).
- `RECEIPT_REQUIRED` as a clean engine error before the database CHECK.
- The `pharmacy_zone` function is owner-only; the engine gets the zone through the API layer in PR 3.
- Column-level `UPDATE (quantity_on_hand)` for the application login (see 2).

## Tests

`stock-pure.spec.ts` (44, no database), `stock-engine.spec.ts` (36, hospigo_test, through the application login), `pharmacy-stock-db.spec.ts` (37), one more structure-lock case in the medicine pack and import specs, and four more `sampleB` entries in the tenant isolation spec.

## Not done

No routes, no screens, no selling, billing, GST, discounts, purchase orders, transfer screens, opening-stock import, audit screens, notifications or GRN numbers.
