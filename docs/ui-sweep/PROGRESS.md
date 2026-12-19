# UI screen sweep: progress

Branch `feature/ui-screen-sweep` (from `feature/hq-console-batch`). Look and layout only: no behaviour, permission, API, data or wording-meaning changes. One commit per stage, never pushed.
How to resume: read this file, run the sweep spec (`e2e/sweep.spec.ts`, see its header) on the isolated stack, continue with the first `todo` stage.

| Stage | Scope                                                                                     | Status | Commit      |
| ----- | ----------------------------------------------------------------------------------------- | ------ | ----------- |
| 0     | Inventory and sweep spec (`e2e/sweep.ts`, `e2e/sweep.spec.ts`, `docs/ui-sweep/ROUTES.md`) | done   | see git log |
| 1     | Shared components; Settings repeated "Settings" block (item 12)                           | done   | see git log |
| 2     | Settings, every section                                                                   | done   | see git log |
| 3     | OPD and Patients                                                                          | done   | see git log |
| 4     | Billing and Investigations                                                                | done   | see git log |
| 5     | Pharmacy                                                                                  | done   | see git log |
| 6     | Radiology                                                                                 | done   | see git log |
| 7     | Administration, Staff, Roles, Doctors, Account, Activity, Reports, other                  | done   | see git log |
| 8     | HQ console                                                                                | done   | see git log |
| 9     | Popups, dialogs, menus, toasts, notification panel, print layouts                         | done   | see git log |
| 10    | Final checks and dev:reset                                                                | done   | see git log |
| 11    | Part 2: screens looked at again (states, roles, HQ tabs, menus, public pages), old e2e    | done   | see git log |

## Part 2 (19 Dec 2026)

Fixed: Receipts table fits 1024 (bill and receipt number in one column); Radiology totals and HQ overview tiles hold a whole amount; HQ hospital Users table fits 1024; HQ Staff card has one action row; badges never wrap; search boxes wide enough for their placeholder; full email in the user menu; Roles cards read "Powers: n" and "Held by n".
The sweep now seeds scans in every status (`e2e/sweep-seed.ts`) and names HQ tab screenshots by tab.

Not fixed (cause known):

- Consultation save bar (`e2e/doctor.spec.ts`, 1280x720): the registration-number reminder sits inside the pinned bar and makes it about 125 px tall, so the Symptoms box (already partly visible when the page opens) ends under the bar; focus does not scroll it. Fix needs the reminder moved out of the sticky bar (a new grid area in `.consult-grid`).
- Print data (not changed): the built-in OPD receipt places "Receptionist" at the right of the Token line, away from the other labelled lines. The prescription print of a visit with no completed consultation shows a bare "Something went wrong. Try again."
- `e2e/batch3.spec.ts` "Technician: add, refuse a GIF, remove" failed once in the full run (cropper dialog did not open) and passes alone: flaky, not investigated further.
