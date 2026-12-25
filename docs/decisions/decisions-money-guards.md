# Decisions: money guards

[Plan](../ipd/money-guards-plan.md). Built 25 December 2026 on `feature/money-guards` with all six recommended
answers. Choices taken without asking are also in `overnight/decisions.md`.

## The six answers

1. A correction may not reach into another patient's stay in the first bed, by any amount. No override.
2. A correction, or a move recorded late, that would leave discounts above charges is refused.
3. The screens show the corrected admission time in bed history, room history and the tally's "Admitted to" line.
4. The database gap was fixed first, and the application's logins may no longer make temporary tables.
5. A signature and its charge are tied in the database, and a discharged admission takes no tally row.
6. The six migrations are the ledger type, visit fees, tally, tally charges, Admin take back and cancel guard.

## Rules for new code

- **Every function in schema `public` ends its search path with `pg_temp`:**
  `SET search_path = pg_catalog, public, pg_temp`. `CREATE OR REPLACE` drops the setting when the line is left out.
  `function-safety-db.spec.ts` fails on any function without it. There is no exception.
- A change of the stay that can lower charges calls `totalsOf` before and `assertDiscountsStillCovered` after,
  inside its own transaction and after locking the admission.
- A tally signature and the charge it puts on or takes off are written in one transaction.
- Do not use temporary tables in application code or scripts run with an application login.

## Step 1: search path and temporary tables

- The gap was shown before the fix: as `hospigo_app`, a trigger on a temporary `ledger_entries` ran as
  `hospigo_owner` while a payment was inserted.
- Small SQL helpers (`cuid_like`, `pharmacy_entry_factor`, `pharmacy_financial_year`, `pharmacy_scale_paise`,
  `pharmacy_is_expired`) got the setting too. A function with a `SET` line is no longer inlined. None of them is used
  by a row level security policy or an index, and the application calls none of them in a query; three are used in
  CHECK constraints of goods receipts, so the cost is on writing those rows only.
- The revoke is in its own migration, which stops with an error if `PUBLIC` or an application login still holds the
  right (a `REVOKE` by the wrong role only warns). `create-roles.mjs` and `recreate-dev-db.mjs` revoke it too.
- The database owner keeps the right: migrations use temporary tables.

## Step 2: the two refusals

- The bed check runs only when the first bed stay starts exactly at the recorded admission time and the new time is
  earlier than both it and the time in force. Cancelled admissions do not count.
- A time typed in the same minute as the other patient left is read as that moment, and stored as it, the same way a
  bed given from an earlier time does.
- **Found in the self-review and closed:** someone who waited, whose time was then corrected earlier, and who is
  given a first bed dated at the recorded time, is charged that room for the earlier days. Giving the bed now runs
  the same check (409 `BED_NOT_FREE_THEN`).
- A stay that starts at the same instant as ours (the other one has no length, both were given the bed in the same
  moment) counts only when its admission already has earlier days there: admitted at that time and corrected to
  earlier. So the bed's earlier days go to one of the two, whichever is corrected first.
- The check locks the bed row, so two such corrections sent together are judged one after the other.
- The refusals use the words that were already there (409 `BED_NOT_FREE_THEN`, `DISCOUNT_ABOVE_CHARGES`).
- An account already above its charges may still be partly repaired; only a change that lowers charges is refused.
- Behaviour changed on purpose: a move recorded late to a cheaper room used to be saved and freeze the account.

## Step 3: the corrected time on screen

Web only (`shownBedStart` in `lib/ipd/stay.ts`). The stored rows, the activity list, "First recorded as" and the
move window's "since" keep the recorded time. This replaces "bed history keeps the recorded times" of Phase 3B.

## Step 4: tests

The refund rules of admission requests and the ledger rights of every login now have tests
(`ipd-refund-rules-db.spec.ts`). No code changed.

## Step 5: signatures, discharge, isolation

- `ipd_tally_signatures_charged` runs at COMMIT: the entry's line was charged once, and that charge is reversed
  when a take back of it is signed and live otherwise. An entry and its take back both signed with no charge at all
  are refused, or the charge could be added later and never taken off. A charge alone was already impossible (it
  needs a signature, and one entry is charged once), so only the signature side needed the check.
- A discharged admission takes no tally entry, signature or tally charge. `DISCHARGE_REQUESTED` still does. Daily
  and hand-entered charges and discounts are decided with discharge.
- "Stricter" means repeatable read and serializable; read uncommitted behaves as read committed in PostgreSQL.
- The migration does not look at rows already stored. No earlier app route could write a lone signature.

## Left as it is (findings of the plan, noted, not fixed)

- A tally charge's amount is not compared with the fee or price in the database (with the visit fee override work).
- The database cancel guard covers deposits only; a signed charge or discount is left to the service.
- Visit fee start dates and tally dates are checked by the API only.
- The database does not check who signs an Admin take back.
- No rule before a ledger row is inserted: the final bill step must check that an applied deposit is not more than
  what is left, and that the bill is the same patient's.
- The charge and discount guards check "cancelled" without locking the admission (the app locks first).

## Follow-ups noticed here

- The discharge step must have every tally entry signed or taken back BEFORE it sets `DISCHARGED`.
- Cleaning and switched-off times of a bed have no history, so a corrected time cannot be checked against them.
