# Plan: results from before this admission

25 December 2026.

**Decided (Rakshith, 25 December 2026): all 12 recommended answers below are accepted.** Version 1 is built without
pinning. **Built** the same day:
[decisions](../decisions/decisions-earlier-results.md).

In short: this can be built now for **scans** (the report opens from the inpatient file). For **lab tests** it can only show that the test was ordered (and paid, at the counter), because Hospigo stores no lab result yet. The first version needs **no pinning, no new table, no migration and no new grant**.

## Questions, with the accepted answers

1. **Lab tests have no stored result.** Show them anyway, with name, date and "No result is stored here", so the doctor knows to ask for the paper? (recommended: yes)
2. **Drop pinning** from the first version? The window is counted back from the admission date, so nothing drops off during the stay. (recommended: yes, drop it)
3. **This branch only, or all branches** of the hospital? Scan reports are limited to the active branch today. All branches widens who reads what. (recommended: this branch first)
4. **How long is the look-back** by default? (recommended: 30 days, allowed 1 to 365)
5. **One setting for the hospital,** or one per branch? (recommended: one for the hospital, as you asked)
6. **Who changes it?** (recommended: `ipd.setup.write` held for every branch)
7. **May nurses open these reports?** Nurses can open this admission's reports, but have no right to read other scan reports. The same rule would also let a custom Doctor role without `patients.history.view_all` read reports of other doctors' visits. (recommended: yes, same rule as this admission's reports: `ipd.admissions.read` and `ipd.sheets.read`)
8. **Where does the window end?** A test ordered at OPD may be entered or paid shortly after the admission is recorded. (recommended: order date up to the end of the admission day, hospital time)
9. **Show tests from an earlier admission** inside the window? (recommended: yes)
10. **Show tests ordered but not paid at OPD?** The Orders tab already offers to move them to the admission. (recommended: no)
11. **Still visible after discharge?** This means any nurse or doctor of the branch with the two rights can open them, with no end date. (recommended: yes, read only; nothing for a cancelled admission)
12. **Any report that needs extra privacy or the patient's consent?** Hospigo has no such mark today: every scan report in the window would be listed. (recommended: accept for now; say if some kinds must be hidden)

## Options

**Do we need pinning?**

|                              | **A. No pin (recommended)**   | **B. Pin an item to the admission**                  |
| ---------------------------- | ----------------------------- | ---------------------------------------------------- |
| Does the doctor see results? | Yes, everything in the window | Yes                                                  |
| Items older than the window  | Make the window longer        | A nurse could pin one, but must first find it        |
| Marks "look at this one"     | No                            | Yes                                                  |
| New table, migration, grants | None                          | All three                                            |
| Extra work and risk          | None                          | Who may un-pin, two presses at once, a second screen |

As proposed, pinning has no job: the list is already inside the file. It helps only to **highlight** an item or to **keep an old one**. Keeping an old one also needs a way to browse older items, which the proposal does not have. Build A, use it on rounds, and add B only if nurses ask.

**Where to keep the look-back setting**

|           | **`hospital_settings` key (recommended)**                | **Column on `ipd_settings`**             |
| --------- | -------------------------------------------------------- | ---------------------------------------- |
| Scope     | Whole hospital                                           | Each branch                              |
| Migration | None                                                     | One column                               |
| New grant | None                                                     | None (the grant covers the table)        |
| Code      | Read and write are new (no app code uses this table yet) | Added to the existing inpatient settings |

## How it works today

| Fact                                                                                                                                                                            | Why it matters                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Every test or scan **ordered** in Hospigo is an `investigation_orders` row with a saved name; its group comes from the item's category.                                         | The list works for any test. No names in code.                                    |
| Old billing tally entries for tests and free-text "Add charge" lines are not orders.                                                                                            | They do not appear.                                                               |
| A scan with a work item has a `radiology_studies` row with the patient's id, and versioned reports (PDF, Word or typed). A scan raised while Radiology was off has none.        | Only the first kind can show a report. The second behaves like a lab test.        |
| A report has no draft or sign-off step and cannot be withdrawn or deleted. It can only be replaced by a new version.                                                            | A saved report is visible at once. A wrong one is corrected only by replacing it. |
| There is no lab result table, no result entry, and no upload for outside reports.                                                                                               | Lab values and outside papers cannot be shown.                                    |
| `BILLED` on a test means paid. It does not mean done.                                                                                                                           | Never label it "done".                                                            |
| A refund does not change the test's status. It is refused once any scan on the bill is done.                                                                                    | Fully refunded tests must be filtered by their bill.                              |
| After any refund on a bill, a scan on it that is not done can never be done.                                                                                                    | It must not read "Not done yet".                                                  |
| A cancelled or not-done inpatient order keeps the test row at `ON_ADMISSION`.                                                                                                   | Filter by the inpatient order's status too.                                       |
| For an admitted patient the counter refuses a new scan order. Waiting OPD tests can still be billed after a confirmation.                                                       | A payment after admission is usually for an order made before it.                 |
| A patient has one UHID for the whole hospital. There is no merge of two records.                                                                                                | Results under a duplicate UHID will not appear.                                   |
| The inpatient Orders list shows only this admission's orders.                                                                                                                   | Earlier results are missing from the file.                                        |
| The patient page has a Reports tab (scans, this branch). The ready-made Doctor role sees all of them; a doctor without `patients.history.view_all` sees only their own visits'. | Most doctors can already see them, but not inside the file.                       |
| The Nurse role has no `radiology.report.read`.                                                                                                                                  | Nurses need an admission-based route.                                             |
| `GET ipd/admissions/:id/orders/:orderId/report` checks the admission itself, then opens the report for anyone allowed there.                                                    | This is the pattern to copy.                                                      |
| Opening a report writes a view log and an audit line, and clears the opener's own "new report" notice if they are that doctor.                                                  | We get the logs by reusing it.                                                    |
| Opening a report is refused for another branch.                                                                                                                                 | All branches would need a change to this check.                                   |

## What the screen shows

A new tab on the patient file, **"Earlier results"**, with the heading **"Results from before this admission"** and the line "Tests and scans from the last N days before admission, at this branch". It loads when the tab is opened. Newest first, compact, one row each on desktop and stacked cards on a phone.

| Column  | Shows                                               |
| ------- | --------------------------------------------------- |
| Test    | Saved name                                          |
| Group   | From the item's category                            |
| Ordered | Date, and the doctor if there is one                |
| From    | OPD or counter, or an earlier admission (IP number) |
| Result  | One of the labels below                             |

| Case                                                   | Label                                                                                                    |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Scan with a report                                     | **Open report** (current version only), with the report date; "Replaced report" if it is a later version |
| Scan done, no report yet                               | "Report not ready"                                                                                       |
| Scan paid or ordered, not done                         | "Not done yet"                                                                                           |
| Counter scan not done, with a part refund on its bill  | "Not done. A new order is needed"                                                                        |
| Test with no scan work item, paid at OPD or counter    | "Paid. No result is stored here"                                                                         |
| Test with no scan work item, from an earlier admission | "Ordered" or "Marked done", then "No result is stored here"                                              |

**In the list:** this patient, this branch, paid (`BILLED`) or raised on an earlier admission (`ON_ADMISSION`), including scan orders made at the counter.

**The window:** ordered no later than the end of the admission day, and ordered, paid, done or reported within the N days before it or since. So an old order paid or done recently is not lost. The admission time is the corrected one if it was corrected.

**Left out:** this admission's own orders, unpaid orders, not taken (this includes tests moved to an admission), inpatient orders cancelled or marked not done, and tests on a fully refunded bill. A part refund cannot be tied to one test, so those stay.

Empty list: "No tests or scans in this period." A long list is cut at a set limit with "Show more".

## Tables and migrations

**First version: none.**

| Need            | Table                                                              | Migration | New grant                                                                        |
| --------------- | ------------------------------------------------------------------ | --------- | -------------------------------------------------------------------------------- |
| The list        | Existing order, study, report, bill tables                         | No        | None                                                                             |
| The report view | `radiology_report_views`, audit                                    | No        | None                                                                             |
| The setting     | `hospital_settings` (each change is a new row, with an audit line) | No        | None: the app role already has SELECT, INSERT and UPDATE, and row security is on |

**Only if pinning is approved later** (none of these grants is approved; each needs your yes):

| Item         | What it would need                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| New table    | `ipd_result_pins`: tenant, branch, admission, investigation order, pinned by and at, removed by and at                                     |
| Row security | `ENABLE` and `FORCE ROW LEVEL SECURITY`, one tenant policy for `hospigo_app` (`USING` and `WITH CHECK`)                                    |
| Grants       | `SELECT, INSERT` to `hospigo_app`; `UPDATE ("removed_by", "removed_at")` only; `GRANT ALL` to `hospigo_owner`; **no DELETE**               |
| Rules        | Keys that keep tenant and branch together; one live pin per admission and order; a guard that the order belongs to the admission's patient |

A new column on `ipd_settings` instead of the `hospital_settings` key would need one migration and no new grant.

## Permissions

| Action                           | Rule                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------ |
| See the tab and the list         | `ipd.admissions.read` and `ipd.sheets.read`, IPD module                        |
| Open a report from it            | The same                                                                       |
| Change the look-back days        | `ipd.setup.write` held for every branch                                        |
| Reception (no `ipd.sheets.read`) | No tab; the API answers 403                                                    |
| Visiting doctor                  | No change: such a login is limited to signing and cannot open the patient file |
| Pin, only if built later         | `ipd.sheets.write` (Nurse and Doctor both have it)                             |

No new permission code. Nurses are **not** given `radiology.report.read`. This widens who can read an earlier report, so it **stops for your review**.

Routes:

- `GET ipd/admissions/:id/earlier-results`
- `GET ipd/admissions/:id/earlier-results/:orderId/report` (`orderId` is the test order, not the inpatient order)

The report route never takes a patient id or report id. It runs **the same filter as the list** (one shared function, without the page limit), then opens the current report. If the row would not be listed, it answers 404.

Each new GET is marked for the activity log with the IP number only, and its action gets a label in the staff copy. A radiology module that is switched off does not hide old reports (this admission's report route behaves the same way).

## Rules that must not change

| Rule              | How it is kept                                                                                                                                                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No charge         | The section only reads. It creates no order, no IPD charge and no bill.                                                                                                                                                                  |
| No double billing | Nothing is copied into the admission. The Order window's warnings and refusals stay. (It warns about a paid lab test only for the days set in OPD rules, "Remember a lab test for", 1 by default; this list helps staff see older ones.) |
| No amounts        | The response has no price, total, refund amount or bill number, for **any** role. The bill is read only inside the server.                                                                                                               |
| Tenant and branch | Every query filters both, and row security stays.                                                                                                                                                                                        |
| Reports unchanged | No report, study or order is edited. One exception that already happens today: opening clears the doctor's own notice.                                                                                                                   |

## What the Lab module (not built) would add later

- Result entry or upload, with a report per test, so the same row gets **Open report** or shows values.
- A real "done" status for lab tests, separate from "paid".
- Possibly trends (the same test over time) and abnormal flags.
- A separate decision: uploading **outside** reports the patient brings.

This list should not need a redesign then: only the Result column gets more cases. Today's paper investigation sheets stay in use for lab values.

## Risks

| Risk                                                       | Guard                                                                          |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Staff think an empty Result means "no result exists"       | The words "No result is stored here"                                           |
| Another patient's report is opened by changing the address | The route rebuilds the list filter from the admission                          |
| Nurses now read earlier reports                            | Limited to this patient, this window, this branch; every open is logged        |
| A report uploaded to the wrong patient shows here          | It can only be replaced with a new version; staff check the name on the report |
| A doctor has read a report that was later replaced         | "Replaced report" label; no new alert is sent to the inpatient file            |
| A test done at another branch is missing                   | The heading says "at this branch"; question 3                                  |
| Duplicate UHID hides results                               | Not solved here; note it as a follow-up                                        |
| A wrong admission time moves the window                    | It follows the corrected time                                                  |
| The list is read as "everything about this patient"        | The heading states the number of days                                          |
| Viewing the list is not in the patient view log            | The audit line covers it; say if you want the view log too                     |

## Tests

- **API list:** a paid scan and a paid test appear; a counter scan appears; a free (zero total) bill appears; an earlier admission's order appears. Left out: this admission's orders, unpaid, not taken, moved, cancelled, not done, fully refunded, outside the window, another patient, another branch, another hospital.
- **Edges:** first and last moment of the window; old order paid or done inside it; corrected admission time; OPD test billed after admission; report added after admission; replaced report opens the new version; part-refunded scan shows the right label; scan with no work item.
- **No amounts:** the response has no money or bill fields, even for an Admin.
- **No side effects:** order, charge and bill counts are the same before and after.
- **Access:** nurse and doctor allowed; reception, visiting doctor and IPD module off refused; the report route with another patient's order, or an order not listed, answers 404; cancelled admission shows nothing; view log and audit written.
- **Setting:** default when none is saved, limits, one-branch Admin refused, the newest value wins, two saves at once.
- **Web:** tab hidden without the right, the new calls allowed by the web route handler, the labels, empty state, phone, tablet and desktop. All text in the staff copy file.
- A Postman collection.

## Order of small steps

One branch and PR each.

1. The setting: read with a default of 30 days, save, and the field in inpatient setup.
2. The list API and its tests. **Stops for your review** (who sees what).
3. The report route and its tests. **Stops for your review.**
4. The "Earlier results" tab.
5. Later, only if wanted: all branches, pinning, lab results. Each needs its own decision.
