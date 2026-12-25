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
  charged to the admission (waiting, or marked done within the hospital's look-back days, see below) unless the bill carries `confirmOrdered: true`.
  The "Tests to bill" panel shows the names and asks for a second tick.
- **Waiting at an outpatient visit.** Ordering the same item from the file asks first (`WAITING_AT_OPD`) and points to
  Move.
- A signed tally line whose take-back is not yet signed still counts as "in the tally".
- A doctor without `ipd.admissions.read` and `ipd.sheets.read` gets inpatient reports in the ordinary scan bell, and a
  list of them on the OPD page that opens each report directly.

## The look-back days are a hospital setting (25 December 2026)

Settings, OPD rules, "Remember a lab test for (days)": `opd_settings.counter_test_lookback_days`, 1 to 30, default 1
(what the fixed number did), migration `20261231210000`. One number for both: the ward's "paid at the counter"
warning, and the counter's refusal of a test marked done. No new grant, role, permission or route: it is read and
saved with the other OPD rules (`hospital.settings.read`, `opd.settings.write`). It starts at 1, not 0, so a hospital
can lengthen the protection but never switch it off. Paid and waiting scans, and waiting orders, have no window.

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
- **"Paid at the counter" for a test:** a billed order of this branch with no work item, on a bill made within the
  look-back days before the admission, not wholly refunded. A paid scan is refused while its work item is waiting and nothing was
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

## The cancel rule (25 December 2026, `feature/billing-module`)

It replaces "a waiting scan: who may order, or an Admin" and `CANCEL_NEEDS_ADMIN` for a nurse above.

| Who                                                     | A waiting test or scan | A lab test marked done | A started scan | A done scan |
| ------------------------------------------------------- | ---------------------- | ---------------------- | -------------- | ----------- |
| Nurse, doctor (`ipd.orders.raise`)                      | Asks                   | No                     | No             | No          |
| Reception (`ipd.charges.write`)                         | Cancels                | No                     | No             | No          |
| Admin, Super Admin (`ipd.discounts.approve`)            | Cancels, decides       | Cancels                | No             | No          |
| Radiology staff (`radiology.scan.perform`) **Not done** | Yes                    |                        | Yes            | No          |

- **The code for reception is `ipd.charges.write`**: it is the right to add and reverse charges, which is what a cancel
  does. The ready-made Receptionist, Admin and Super Admin hold it; the ready-made Nurse, Doctor, Visiting doctor,
  Radiology and Pharmacy roles do not. A hospital's own role holding it can cancel too. No role or code was changed.
- **Asking** uses `ipd_cancel_requests` with a new nullable `ipd_order_id` (`20261231190000`): no new table or grant.
  One waiting request for an order, apart from the one for the admission. The person who asked never decides.
- **Deciding** an order request needs `ipd.discounts.approve`; an admission request still needs `ipd.setup.write`. Each
  person sees, counts and decides only their own kind. The bell, both dashboards and the Approvals screen take both.
- **Approving** runs the same code as a direct cancel: one reversal, or the same refusal and the request still waits.
  So an approval of a started scan is refused; it can be declined, or the scan marked not done.
- **Closed** by itself when the order stops waiting: cancelled, marked done, not done, or the scan finished. A scan is
  finished in Radiology code, so a database trigger closes its request (with the rights the login already has).
- **Asking is for a waiting order only.** A lab test already marked done takes no request; tell an Admin.
- **A done scan is cancelled by nobody**, also one marked done with no work item (Radiology off): the API, and a
  database rule. The screen says to give a discount.
- **A done free scan keeps the admission**, with or without a work item.

### Self-review of the cancel rule

Covered by tests: nurse, doctor and technician refused a direct cancel; reception and counter refused asking; another
hospital and branch; the same press twice; two asks at once; own request; approve against scan completion and against a
direct cancel; a started and a done scan; a discount above charges at asking and approving; each right and its own
kind; and in the database the one-waiting index, the waiting-order rule, both commit checks and the frozen order.

Not covered, or left as it is:

- As for admission requests, the application's database login can write a request or decision under any user id.
- The database does not check that whoever cancels directly holds the right: the API does.
- A request closed by a finished scan is shown as decided by the scan's technician (who started it).
- A hospital whose Receptionist role was made without `ipd.charges.write` gives reception no cancel button until the
  right is ticked.
