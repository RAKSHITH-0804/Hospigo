# Decisions: inpatient procedure items

[Plan](../ipd/procedure-items-plan.md). All six steps built 25 December 2026 on `feature/procedure-items` with all
nine recommended answers.

## The nine answers

1: a new item type `PROCEDURE`. 2: `ipd.setup.write` held for **every** branch to add, rename, switch off, price or
move. 3: one price for all branches. 4: inpatients only. 5: a lab test moves in place (same code and prices), behind a
confirm window that names it and says it cannot be undone. 6: **Not taken** works without a bill. 7: rename only while
never used. 8: the line "Charged at the price of that date." 9: the Admin types the code, starts with an empty list, no
Excel upload.

## How it works

- **Two migrations.** `20261231150000` adds the enum value alone. `20261231150100` lets the tally take a procedure,
  allows a type change only from a lab test to a procedure (never while an OPD order is `ORDERED`, never a scan, never
  the registration item, only in a read committed transaction), and makes the OPD order guard lock the item
  `FOR SHARE`. Each function was copied from its newest version and ends its `search_path` with `pg_temp`.
- **Items and prices keep their tables.** No new table, grant, policy or permission code.
- **API:** `ipd/procedure-items` (list, create, rename or switch, prices, history, `movable`, `move`), in
  `modules/ipd/ipd-procedures.service.ts`. Every change checks the every-branch right in the service.
- **One price writer.** `PricesService` takes the item types a call may touch; its default stays the registration fee
  and tests, so the OPD price routes answer not found for a procedure. Inpatient passes `PROCEDURE_PRICES`.
- **Not taken:** `POST /opd/visits/:id/investigations/not-taken` (`opd.investigations.bill`). The bill route and this
  one share the same code and the same activity line.
- **Saving a doctor's tests** (and amending) checks only the newly added ones.
- **Lists:** OPD search, OPD billing, test settings, radiology, the Prices screen and the OPD order guard already ask
  for lab tests or scans. The report's test filter also offers a moved item that has past bills. The HQ readiness count
  of tests leaves procedures out.
- **Tally pick list:** `GET /ipd/procedures` sends each item's group (`PROCEDURE`, `SCAN`, `LAB`); the web no longer
  asks the OPD test search which items are scans.

## Choices the plan left open

- **Where "Not taken" may act:** any ordered test of a visit of the active branch, whatever the visit's state. With
  Radiology on for the branch, a scan order also needs `radiology.orders.read` (the rule of the Investigations list);
  without it the request is refused (409) and nothing changes. The scan-only desk (Radiology rights) has no such
  button. **To confirm (permission gate):** is `radiology.orders.read` enough, or should declining a scan need
  `radiology.bills.collect`?
- **A test with no price** also gets a reason box, so it can be cleared (it would block a move for ever).
- **A move sent twice** answers 200 and writes one line. **The same code** in another letter case is refused.
- **A switched-off procedure** takes no new price (switch it on first), as for tests.
- **The first price may carry a past date in the API**, as for every price; the web offers today or later.
- **A blank "not taken" reason** is now refused as bad input (400) on the bill route too; before, the database
  refused it.
- **Raw SQL allowlist:** the new service needs a `FOR UPDATE` row lock, so it was added to
  `tenant-db-safety-net.spec.ts` with its reason. A lighter lock would let a first tally entry slip past the rename
  check.

## Self-review (adversarial pass)

Covered by tests: another hospital; one-branch Admin, nurse, reception, doctor, module off; the OPD price routes on a
procedure; double press and two at once (create, price, move, not taken against billing); a rename against a first
tally entry being written; an order against a move, both ways round (the two lock tests fail with the locks removed);
a stricter isolation level.

Not covered, or left as it is:

- A doctor saving a list at the very instant that test is moved gets an unworded error (the database refuses the row).
- A test-settings edit at the very instant that test is moved gets a server error instead of "not found"; nothing is
  changed. (An Excel upload racing a move was found by review and fixed: it locks the item first.)
- An upload of many tests and a doctor saving two of them at once could deadlock; PostgreSQL ends one of the two.
- A custom role holding `ipd.setup.write` in every branch also sets procedure prices (noted in the plan).

## Follow-ups noticed, not changed

- `POST /opd/prices/items/:id` has no all-branches check, although test prices are shared by all branches.
- The combined bill (`POST /radiology/investigations/:visitId/bills`) checks `radiology.bills.collect` only for the
  scans being billed: its "not taken" list can still decline a scan for a person with no Radiology right (older than
  this work).
- Declining through a bill also needs `opd.billing.collect`; the new "not taken" route needs only
  `opd.investigations.bill`, as the plan says.
- The HQ readiness count of "tests" includes the registration item.
- Registering a patient in a hospital with no patient number format answers 500, not a worded refusal.
- The billing module changes the same collection report: keep `REPORT_TEST_ITEMS`.
