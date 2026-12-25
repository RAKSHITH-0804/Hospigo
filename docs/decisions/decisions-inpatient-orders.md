# Decisions: inpatient orders (scans and lab tests from the patient's file)

[Plan](../ipd/orders-plan.md). All four steps built 25 December 2026 on `feature/inpatient-orders`, with all twenty
recommended answers. There is no Phase 7 text: design board 20 was followed.

## How it works

- **Design A.** One Order action makes a finished `SCAN_ORDER` visit (no token, never billed), one investigation order
  of the new status `ON_ADMISSION` for each item, one `ipd_orders` row with the price copied, a work item with no bill
  for each scan (when Radiology is on at the branch) and one charge of source `ORDER`.
- **Money.** Charged when raised, at the latest price in force. Price 0: no line. Cancel and "not done" mark the order
  and add a reversal. Nothing is deleted. A charge of an order is never reversed by hand.
- **Statuses.** `ipd_orders.status` is `ORDERED`, `DONE` (a test with no work item), `NOT_DONE` or `CANCELLED`. A scan's
  progress is read from its work item, so Radiology code never writes the inpatient table.
- **Double bills.** Listed in the plan; all built. The counter locks the admission with an update of `updated_at`
  (`database/open-admission.ts`), the same lock an order takes, so no new raw SQL and no allowlist entry.
- **Database rules** (migrations `20261231170000`, `20261231170100`): a commit-time check keeps an order, its charge
  and its work item together; a study without a bill needs an inpatient order; `NOT_DONE` only from waiting or started,
  only without a bill, final; no bill and no outpatient order on an inpatient order visit; new tally lines for
  procedures only; a test with a waiting inpatient order keeps its type.

## Fixes after the independent review (25 December 2026)

- **Ordered first, billed second.** The counter refuses (409 `ORDERED_ON_ADMISSION`, naming the tests) a test already
  charged to the admission (waiting, or marked done in the last day) unless the bill carries `confirmOrdered: true`.
  The "Tests to bill" panel shows the names and asks for a second tick.
- **Waiting at an outpatient visit.** Ordering the same item from the file asks first (`WAITING_AT_OPD`) and points to
  Move.
- A signed tally line whose take-back is not yet signed still counts as "in the tally".
- A doctor without `ipd.admissions.read` and `ipd.sheets.read` gets inpatient reports in the ordinary scan bell, and a
  list of them on the OPD page that opens each report directly.

## Grants and roles (the owner's approval, nothing else)

```sql
GRANT SELECT, INSERT ON TABLE ipd_orders TO hospigo_app;
GRANT UPDATE ("status", "done_by", "done_at", "cancelled_by", "cancelled_at", "cancel_reason")
  ON TABLE ipd_orders TO hospigo_app;
GRANT ALL ON TABLE ipd_orders TO hospigo_owner;
```

Forced row level security with the tenant policy; nothing for `hospigo_hq`, `hospigo_patient` or `hospigo_security`; no
`DELETE`. `database/ipd-orders-db.spec.ts` pins every login's rights. The new columns of `ipd_charges` and the looser
columns of `radiology_studies` are covered by the grants those tables already had. No function is granted to anyone.

The ready-made **Doctor** role now holds `ipd.orders.raise`. Roles that hospitals already made are not changed, and no
upgrade script was run.

## Choices the plan left open

- **Note:** required when the person raising is not the chosen ordering doctor.
- **"Already ordered":** a waiting order of the same item on this admission, or one raised today.
- **"Paid at the counter" for a test:** a billed order of this branch with no work item, on a bill made from one day
  before the admission, not wholly refunded. A paid scan is refused while its work item is waiting and nothing was
  refunded. On a partly refunded bill nothing records whose money went back, so it is asked instead
  (`SCAN_PART_REFUNDED`, "Order anyway"), naming the bill.
- **Counter confirm:** the bill request carries `confirmAdmitted: true`; without it 409 `PATIENT_ADMITTED`.
- **Move:** the outpatient row becomes `NOT_TAKEN` with the reason "Moved to admission <IP number>". This needs
  `ipd.orders.raise` only, not an outpatient right.
- **Report not opened:** no one at all has opened the current report.
- **A person who may not cancel a test** gets 403 `CANCEL_NEEDS_ADMIN`.
- **Cancelling an admission** is refused while any order is still `ORDERED` (also a free one). A finished scan stays
  `ORDERED`, so an admission with a free finished scan cannot be cancelled.
- **Activity names** use "cancellation", not "cancel", as cancel requests do.

## Self-review (adversarial pass)

Covered by tests: another hospital, branch, admission and patient; reception, technician, nurse, doctor, module off;
closed admissions; double press; two orders at once; order against counter bill; cancel against Start; a discount above
charges; every direct database write listed above, by the owner and the application login; a stricter isolation level.

Not covered, or left as it is:

- The database does not check an order's copied price against the price list: the API reads it, and the application
  login could write another amount (the charge must still equal the order).
- "Add charge" is free text: the window only warns.
- A test marked done at the counter cannot be known; the window warns for a paid one.
- The counter warning for an admitted patient looks at this branch only, as the plan says.
- Not tried: "not done" against "complete" at the same instant (both are one conditional update on the status).

## Follow-ups noticed, not changed

- Discharge must list orders still waiting and reports missing. After discharge an order can no longer be cancelled or
  marked not done, so discharge should refuse, or close, waiting scans.
- A report of an inpatient scan is sent to the patient like any other when automatic sending is on.
- The patient's Reports tab does not yet say "Inpatient order" beside such a scan.
- `radiology-worklist` "Not done" is shown to who may perform scans; the API also checks it.
