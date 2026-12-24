# Plan: money guards for admission times, deposits and the Phase 4 migrations

24 December 2026. **Built 25 December 2026** with all six recommended answers: see
[../decisions/decisions-money-guards.md](../decisions/decisions-money-guards.md). The text below is the plan as written,
from reading the code.

**Most urgent (finding 1 below):** someone who can already run SQL with the app's database login could make their own
code run with the database owner's rights, which reach every hospital and can switch off the append-only rules. No route
in the app is known to allow such SQL. Fix it first.

## Answer these first

1. **A correction that would charge a bed another patient had:** refuse on any overlap of time (recommended), or only
   when a whole added day overlaps? There is no override: pick a later time.
2. **A change that leaves discounts above charges:** refuse it, and refuse a back-dated transfer to a cheaper room that
   does the same? (recommended: yes to both)
3. **Show the corrected admission time** in bed history, room history and the tally's "Admitted to" line, while the
   stored rows stay? The activity list keeps the recorded time. This changes an earlier decision ("bed history keeps the
   recorded times"). (recommended: yes)
4. **Fix the database gap first,** and stop the app's database logins creating temporary tables (a grant change, which
   needs your yes)? (recommended: yes to both)
5. **Tie a signature to its charge in the database,** so neither can exist alone, and refuse tally rows on a discharged
   admission now rather than when discharge is built? (recommended: yes)
6. **Which six migrations?** No note records which were never read. The money review asked you to read only the four
   that change shared tables, so I read the other six of its ten: the ledger type, visit fees, tally, tally charges,
   Admin take back and cancel guard. Are these the six you meant? (recommended: yes) The Phase 4a to 4c charges
   migration is not one of the ten.

## How it works today

| Fact                                                                                                                                 | Why it matters                                          |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| "Correct admission time" writes only `corrected_admitted_at`, then brings daily charges up to date. It does not look at the bed.     | It can charge room rent for a bed someone else had.     |
| Room rent is added for earlier days only when the patient went **straight into a bed**: those days are charged to that first bed.    | Only that case needs the bed check.                     |
| Nothing checks discounts after a correction. Once they exceed charges, deposits, charges, refunds and tally actions are all refused. | One correction can freeze an account.                   |
| Bed rows are never changed (database trigger), so they still show the recorded time.                                                 | The screen can show the corrected one without a change. |

## (a) Block the two bad corrections

|               | **Check in the service (recommended)** | **Also a database trigger**                    |
| ------------- | -------------------------------------- | ---------------------------------------------- |
| What it stops | The app, which is the only writer.     | Hand-written SQL too.                          |
| Cost          | No migration.                          | A migration that repeats the bed rules in SQL. |

**Another patient in the bed.** Before writing, only when the first bed row starts at the recorded admission time and
the new time is earlier than both it and the time now in force: refuse if any other admission that is not cancelled has a
row for that bed with `from_at` before our first row and (`to_at` empty or after the new time). Leaving exactly at the
new time is allowed. The refusal and its words exist ("the bed was not free at that time").

- The other patient's bed times cannot be edited; only cancelling an admission entered in error frees the bed.
- No race: the admission is locked, and no new bed row can appear before an existing one.
- Cleaning and switched-off times have no history, so they cannot be checked.

**Discounts above charges.** Compute by doing: note the totals, correct the time and post as today, note them again; if
discounts now exceed charges **and** charges fell, throw, which undoes everything in the same transaction. A correction
that only partly repairs an account already above is still allowed. The same for a back-dated transfer (question 2).

## (b) Show the corrected time

|        | **The screen picks it (recommended)** | **The API sends it**                      |
| ------ | ------------------------------------- | ----------------------------------------- |
| Change | Web only.                             | API and a test that fixes today's answer. |

Where the first bed row starts exactly at the recorded time and a correction exists, show the corrected time in bed
history, room history and the tally's "Admitted to" line (which then moves to the corrected day). "Bed given" in the
activity list and "First recorded as" stay. The transfer window keeps the **stored** time as "since", because a transfer
before it is still refused. Web parts use existing components and `tokens.css` colours only.

## (c) The two open checks

**Can the app login write `DEPOSIT_APPLIED` into the ledger? No.** It has only `SELECT` on `ledger_entries`; only
database triggers write rows, and they write `CHARGE`, `PAYMENT` and `REFUND` (until finding 1 is fixed, see above). A
test already expects "permission denied". **No change now.** It matters later: if such a row is written (by the final
bill, or the owner), it marks the bill paid, and nothing checks the amount against the deposit left or that the bill is
the same patient's. The final bill step must add those checks. Missing today: the same grant check for the patient and
security logins.

**`refund_request_matches_refunds` for admission requests: it runs, and it works.** At commit it requires that an
approved request's refunds add up to exactly its amount, and that one not approved has none. Only its "visit must be
cancelled" rule cannot apply (inpatient requests are always plain refunds).

Its admission tests are thin. One accepts any error (`ipd-money-db.spec.ts` near line 218). Add: approve with no refunds
(naming the message); refunds adding to less and to more; a second refund added later while money remains; a refund on a
waiting request; a bill refund pointed at an admission request; the first two also as the app login. Do this before the
approvals plan changes the refund triggers.

## (d) The six migrations, read line by line

| #   | Finding                                                                                                                                                                                                                                                                                                                                                                                                              | Severity     | Tested? | Fix                                                                                                                           |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 1   | Functions set `search_path` to `pg_catalog, public` without `pg_temp`, so PostgreSQL looks in **temporary tables first**. With SQL on the app login, a fake temporary `ledger_entries` carrying a trigger would run that trigger **as the owner**, because `payments_after_insert` runs with owner rights. Fake `payments` or signature tables also beat the cancel and tally guards. Repo-wide, not only these six. | **High**     | No      | `search_path` ending in `pg_temp` on **every function** in schema `public`, helpers included; revoke TEMPORARY from `PUBLIC`. |
| 2   | A tally charge's amount is never compared with the visit fee or price.                                                                                                                                                                                                                                                                                                                                               | Medium       | No      | Later: needs the dated price rule in the database. Note in the visit-fee override work.                                       |
| 3   | A signature and its charge are not tied at commit: a lone signature can never be charged; a signed take back without a reversal leaves money on the bill.                                                                                                                                                                                                                                                            | Low-medium   | No      | A commit-time check (it counts the line's live charges, whatever their revision).                                             |
| 4   | Tally entries, signatures and charges are refused only for cancelled, not **discharged**, admissions.                                                                                                                                                                                                                                                                                                                | Medium later | No      | Refuse tally entries, signatures and `TALLY` charges; other charges are decided with discharge.                               |
| 5   | No rule before inserting a ledger row (see (c)).                                                                                                                                                                                                                                                                                                                                                                     | Low now      | Partly  | With the final bill.                                                                                                          |
| 6   | The database cancel guard covers deposits only; a signed charge or discount is left to the service.                                                                                                                                                                                                                                                                                                                  | Low          | No      | Leave; note.                                                                                                                  |
| 7   | Visit fee start dates and tally dates are checked only by the API.                                                                                                                                                                                                                                                                                                                                                   | Low          | No      | Leave; note.                                                                                                                  |
| 8   | The tally guards do not refuse the stricter isolation levels, unlike the cancel guard.                                                                                                                                                                                                                                                                                                                               | Low          | No      | Add the same refusal with finding 3.                                                                                          |
| 9   | The database does not check who signs an Admin take back (`by_admin`); only the app checks the right.                                                                                                                                                                                                                                                                                                                | Low          | No      | Leave; note.                                                                                                                  |

Otherwise sound: forced row security, correct grants (HQ nothing), append-only triggers, links that stay inside one
admission, the take-back and cancel guards and their race tests.

**Seen but not reviewed:** the admissions, charges and shared-table money migrations. One thing noticed in passing: the
charge and discount guards check "cancelled" without locking the admission, so hand-written SQL during a cancel could
leave a charge on it (the app locks first).

## Tables and migrations

| Step | Change                                                                                                                                                                                                                                                                                                                                                                                            |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | One migration: `ALTER FUNCTION … SET search_path = pg_catalog, public, pg_temp` for every function in `public`. Functions owned by `hospigo_security` need `SET ROLE hospigo_security` around theirs, as older migrations do. Plus `REVOKE TEMPORARY ON DATABASE … FROM PUBLIC` in **both** `create-roles.mjs` and `recreate-dev-db.mjs`, and run `create-roles.mjs` again on existing databases. |
| 2    | None (service checks).                                                                                                                                                                                                                                                                                                                                                                            |
| 3    | None (web).                                                                                                                                                                                                                                                                                                                                                                                       |
| 4    | None (tests).                                                                                                                                                                                                                                                                                                                                                                                     |
| 5    | One migration: the commit-time check, discharged refused, isolation refused.                                                                                                                                                                                                                                                                                                                      |

Never edit a pushed migration. No new permission code.

## Permissions

Unchanged: correcting the time stays `ipd.setup.write`; transfers stay `ipd.beds.allot`.

## Risks to the money rules

| Risk                                               | Guard                                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| A rightful correction is now refused               | The message says why; a later time works.                                                  |
| The refusal leaves half a change                   | One transaction; a test that nothing changed after each refusal.                           |
| Changing every function's `search_path` breaks one | The whole database test suite. Two tests fix today's exact string; change them on purpose. |
| A later migration drops `pg_temp` again            | A test that lists every function and its `search_path`.                                    |
| Something relies on temporary tables               | Search the code and scripts before revoking.                                               |
| The screen shows a time the records do not hold    | "First recorded as" stays on the file; activity keeps the recorded time.                   |

## Tests

- **API:** earlier time into another patient's stay (refused); at their leaving time (allowed); their admission cancelled
  (allowed); waiting patient (not checked); after a transfer (first bed still checked); later time with a discount
  (refused, nothing changed); still covered (allowed); the transfer case. A Postman collection for the two refusals.
- **Database:** the temporary-table trick, run once **before** the fix to prove the gap; then every function in `public`
  ends its `search_path` with `pg_temp` and no app, HQ or patient login may create temporary tables; the (c) and (d)
  cases. Update `ipd-money-db.spec.ts` and `pharmacy-function-safety-db.spec.ts`, which fix the old string.
- **Web:** history, room history and the tally line with a corrected time.

## Order of small steps (one branch and PR each; 1, 2 and 5 are money reviews)

1. `search_path` and temporary tables.
2. The two refusals on corrections (and the transfer).
3. Show the corrected time.
4. The missing tests from (c) and (d).
5. Tie signatures to charges; refuse discharged.

## Build order across the plans

1. Step 1 here and step 0 of the approvals plan (both security). 2. Steps 2 to 4 here. 3. Approvals. 4. Procedure
   items. 5. Step 5 here. 6. Visiting consultant. Billing can go at any time. Several plans change the same database
   functions: always copy a function from the newest migration that defines it, keep every earlier rule, and end its
   `search_path` with `pg_temp`.
