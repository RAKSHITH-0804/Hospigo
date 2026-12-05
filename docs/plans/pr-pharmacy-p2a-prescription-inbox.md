# Prescription inbox (base: `feature/pharmacy-p1c-opening-import`)

**Title:** `feat(pharmacy): P2a(a) prescription inbox (read OPD prescriptions, line marks, view log, validity setting)`

**Base:** `feature/pharmacy-p1c-opening-import` (stacked: merge the opening stock PR first, then change this PR's base to `develop`).

## What this is

A **Prescriptions** tab (first tab) for people with `pharmacy.inbox.read`. Completed OPD prescriptions of this branch appear as cards: patient, UHID, masked phone, token, doctor, medicines still to give, and "Expires today / tomorrow / in N days". Search by name, token, phone or UHID. Opening a prescription shows the lines and the full phone and writes one row to the **view log** (who, which, when). People with `pharmacy.dispense.write` or `pharmacy.prescriptions.print` can mark a line Not taken or Bought outside (or back to Pending). Admins (`pharmacy.settings.write`) also see the view log and set how many days a prescription stays open (default 3). The pharmacy only reads OPD: no OPD table is written.

## How OPD is read (no OPD code imported)

Prisma reads of `consultations` (COMPLETED), `prescription_items`, `opd_visits` (token), `patients`, `doctor_profiles`, `users` (display name) and `opd_settings` (zone, token prefix), all filtered by the token's tenant and branch. A test snapshots the consultation, lines, visit and patient before and after list, open and mark: identical.

## How to try it (after `npm run prisma:migrate -w @hospigo/api` and `npm run dev:reset`)

1. Sign in as a doctor and complete a consultation with two medicines (or use the showcase data). Sign in as the PharmacyAdmin, Pharmacy, tab **Prescriptions**: the card shows "Expires in 3 days" and the phone as `••••••1234`.
2. Search by the patient's name, by the token (for example `T5` or `5`) and by the last digits of the phone.
3. Press **Open prescription**: the full phone shows. Mark one medicine **Bought outside** and the other **Not taken**: the card leaves the Open list; the filter "All, with expired" shows it as Completed. Press **Back to pending** to take a mark back.
4. As admin choose **Who opened what**: your opens are listed with your name. Change **Days a prescription stays open** to 1 and see the card say "Expires tomorrow" or "Expires today".
5. Sign in as a pharmacist: the Prescriptions tab, but no "Who opened what" view and no days field. A person with only the print tick has no tab yet: the next PR (printing) gives them their way in.

## Self-review

| Failure                                     | What stops it                                                                                                                           | Test                                                                                     |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Another branch's or hospital's prescription | Every read filters the token's tenant and branch and the forced RLS; a miss is a 404 and is not logged                                  | Endpoint spec "leaves out drafts, other branches and other hospitals", "all 404"         |
| A prescription read with no log             | Opening is the only way to the full phone and lines; each open writes a row in the same transaction; the list shows a masked phone only | Spec "one view-log row per open", "does not log the list, a refusal or a not found"      |
| Marking the wrong line, or another branch's | The line is looked up by tenant, branch and id; a database trigger refuses a mark in a different branch and a mark that moves to a line | Specs "refuses ... lines it cannot see", "the database refuses a mark in another branch" |
| A given line overwritten, or an expired one | A given line returns 409 LINE_ALREADY_GIVEN; an expired prescription returns 409 PRESCRIPTION_EXPIRED                                   | Specs "already given", "validity days"                                                   |
| Two people mark the same line at once       | One row per line (unique); upsert; the last write wins and an audit row is written                                                      | Spec "two marks at the same moment leave one row"                                        |
| Missing permission                          | Inbox needs `pharmacy.inbox.read`; marking needs dispense or print; the log and settings need `pharmacy.settings.write`                 | Spec "each route needs its own permission" (401, 403)                                    |
| Search tricks                               | `%`, `_`, `\\` are removed (they are wildcards); long text is cut to 60; a phone needs 3 digits; a token matches today's visits only    | Spec "searches by name ... a wildcard matches nothing", rules spec                       |
| Wrong day near midnight                     | Days are counted in the hospital time zone from the completion moment                                                                   | Spec "a late-evening completion belongs to the hospital day", rules spec                 |
| OPD data changed                            | No OPD table is written anywhere in the module                                                                                          | Spec "OPD is only read" (before and after snapshot)                                      |
| Patient data in the audit                   | The audit row holds only the state word                                                                                                 | Spec "writes an audit row with field names only"                                         |

**Not covered by tests:** more than 1000 candidate prescriptions in one window (the list is cut off); a screen-reader pass; Playwright (not added).

**Verdict: safe to approve.** It handles patient data (DPDP): please check that opening, not listing, is the logged action (decision D9) and that the masked phone in the list is what you want.

## Files changed

| Area                 | Files                                                                                                                                                                                                           |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migrations           | `20261204100000_pharmacy_settings_rx_days` (one column), `20261204110000_pharmacy_rx_lines_and_view_log` (2 tables, branch guard trigger, forced RLS, GRANT lines, no DELETE); `schema.prisma` (CODEOWNER area) |
| API (new module)     | `modules/pharmacy-prescriptions/` (config, rules, service, controller, module); `app.module.ts`                                                                                                                 |
| API (stock settings) | `pharmacy-stock-api.*`: the settings route also reads and writes `prescriptionValidDays`                                                                                                                        |
| Web                  | `rx-inbox.tsx`, `rx-format.ts`, `rx-client.ts`, `rx-types.ts`, copy `pharmacy-rx.ts`, 4 route handlers, Pharmacy page tab                                                                                       |
| Tests                | API endpoint spec (21), rules spec (8), DB spec (5), isolation spec (2 more tables); web inbox spec (9), helpers (3), routes (5), page spec (+1)                                                                |
| Postman              | `postman/collections/hospigo-pharmacy-prescription-inbox.postman_collection.json` (no password, token or key)                                                                                                   |

No OPD file and no `print-templates` file changed.

## Module checklist

- [x] Zero hardcoding (copy file, config files, settings column; no hospital name)
- [x] Forced RLS and explicit GRANT lines on both new tables; no DELETE; the view log is insert only
- [x] Audit stores field names only; no patient value in a log
- [x] Token never in the browser; JSON 401 and 403 from route handlers; no server actions
- [x] Pharmacy imports nothing from Radiology, `imports`, `print-templates` or `numbering`
- [x] Nothing writes to OPD tables
- [x] Phone, tablet and wide: card grid, stacked tables on phones

## Tests (before to after)

API 1570 to 1604 tests (118 to 121 suites). Web 2182 to 2200 tests (193 to 196 suites).

## Deploy

`npm run prisma:migrate -w @hospigo/api` (two new migrations). No `roles:upgrade`: the permission codes already exist.

## Not done

Dispensing (Given, Partly given), prescription printing (next PR), the "prescription changed" flag, substitution, Playwright test.
