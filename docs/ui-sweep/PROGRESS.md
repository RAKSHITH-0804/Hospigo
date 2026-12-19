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
| 10    | Final checks and dev:reset                                                                | todo   |             |
