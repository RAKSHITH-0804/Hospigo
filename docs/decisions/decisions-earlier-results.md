# Decisions: results from before this admission (25 Dec 2026, branch feature/billing-module)

Plan: [../ipd/earlier-results-plan.md](../ipd/earlier-results-plan.md). All 12 recommended answers were accepted.
Version 1: no pinning. No table, migration, grant, role or permission code.

## Who sees what

| Action                | Rule                                                               |
| --------------------- | ------------------------------------------------------------------ |
| The tab and the list  | `ipd.admissions.read` and `ipd.sheets.read`, IPD on for the branch |
| Opening a report      | the same, and only for a row the list would show                   |
| Changing the days     | `ipd.setup.write` held for **every** branch                        |
| Amounts, bill numbers | in no response, for any role                                       |

**This widens who can read a scan report** (question 7): a nurse, and a doctor without `patients.history.view_all`,
can open the report of an earlier test of a patient whose admission they can open.

## Decided while building

- The window is whole days of the hospital: from the start of the day N days before the admission day to the end of
  the admission day. It follows the corrected admission time.
- "Raised on an earlier admission" means an admission of this branch that was admitted before this one. A later
  admission never shows on an older file.
- A scan of an earlier admission that has no report yet reads "Not done yet" or "Report not ready", not the lab words.
- The days are a `hospital_settings` row, key `ipd.earlier_results_days`; each save adds a row (two saves of the same
  instant share one). The audit line `IPD_EARLIER_RESULTS_DAYS_UPDATE` holds the number of days.
- Opening a report writes the radiology view log and report line, as the Orders tab does; no second line.
- "Show more" adds 25 rows, up to 40 times.

## Self-review

| Tried                                                  | Result                     |
| ------------------------------------------------------ | -------------------------- |
| Another patient's order id in this admission's address | 404 (tested)               |
| Unpaid, this admission's own, or a lab test's report   | 404 (tested)               |
| Another branch, another hospital                       | 404, empty list (tested)   |
| Reception, visiting doctor, no sheets right, IPD off   | 403 (tested)               |
| Cancelled admission                                    | empty, report 404 (tested) |
| Two saves of the days at once                          | both answered (tested)     |

## Known limits, not changed

- A custom role that holds both `ipd.admissions.create` and `ipd.sheets.read` could admit a patient to open their
  window. No ready-made role holds both except the Admins.
- Reading the list is in the activity log, not in the patient view log.
- A duplicate UHID hides results. A part refund cannot be tied to one test, so those rows stay.
- Lab values are not stored anywhere in Hospigo, so lab tests only show that they were ordered or paid.
