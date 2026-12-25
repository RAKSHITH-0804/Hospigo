# Numbers a hospital sets itself (25 December 2026)

From `docs/overnight/hardcoded-values.md`: the High and Medium rows that are a plain hospital setting and do not
touch bed-day counting, tax, the financial year or the IP number format.

| Setting                          | Key (`hospital_settings`) | Default | Limits   | Changed with                          |
| -------------------------------- | ------------------------- | ------- | -------- | ------------------------------------- |
| Back-dating an admission or move | `ipd.backdate_days`       | 30      | 1 to 90  | `ipd.setup.write` for every branch    |
| A wait is long after (minutes)   | `opd.long_wait_minutes`   | 30      | 5 to 240 | `opd.settings.write` for every branch |

- **No migration and no grant:** both are rows of `hospital_settings`, as the look-back days of earlier results are.
  Each change is a new row. The limits are held by the API; a saved value outside them reads as the default. The
  database holds no back-dating limit of its own.
- **One number for the hospital,** not per branch.
- **Back-dating** covers admitting, giving a bed, moving and correcting the admission time. All four count periods of 24
  hours. The first three count from the moment of entry. A correction counts from the moment the admission was
  **entered** (the row's `created_at`), so it reaches exactly as far back as a new admission could have then, and never
  from the admission time itself: an admission dated 30 days back cannot be corrected a further 30 (owner's decision,
  25 December 2026). Bed moves and giving a bed never had that doubling. A repeated press of an admission already made is
  answered, even if the number was lowered since. It does not change which days are charged.
- **Changing the long wait needs `opd.settings.write` in every branch** (owner's decision, 25 December 2026), the same
  check as the other hospital-wide day settings; the API answers 403 `BRANCH_SCOPE_FORBIDDEN`. Someone with the right
  in one branch still saves the other OPD rules when the value is unchanged, and sees the field read only.
- **The long wait** replaces the deployment-wide `DASHBOARD_LONG_WAIT_MINUTES` environment variable.

## High and Medium rows left as they are

| Row                                                 | Why                                                                                                                     |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Financial year of pharmacy and IP admission numbers | Financial year                                                                                                          |
| IP number format                                    | IP number format                                                                                                        |
| Bed-day charging                                    | Bed-day counting                                                                                                        |
| No tax on OPD, test and scan bills                  | Tax                                                                                                                     |
| Medicines sample row with GST 12%                   | Tax; the rate change has to be checked against an official source                                                       |
| Credit only for staff and inpatient customers       | Who may owe the hospital money is a business decision, and a database rule holds it                                     |
| Pharmacy report columns fixed to Cash and UPI       | Not a new setting but a change of the money report (API, screen, Excel, dashboard); other modes are counted under Other |
| Receipt paper and pharmacy bill paper 211 x 147 mm  | The print layouts are drawn for that size; another size needs a layout to be designed and tried on paper                |
| Time zone, currency, phone, PIN, states, GST split  | HQ or country settings, not hospital settings                                                                           |
