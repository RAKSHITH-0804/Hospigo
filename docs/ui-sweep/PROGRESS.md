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

## Part 4 (19-20 Dec 2026): all pages on all devices (unattended run)

Decisions taken without asking (the user asked for none):

1. Breakpoints: full sidebar from 64rem (1024), icon rail from 48rem (768) to 63.99rem, drawer below 48rem. The rail is forced between 768 and 1023 (the person's own collapse choice applies from 1024). Implemented in `app-shell.tsx` (`RAIL_SCREEN_QUERY`) and `config/layout.ts` (`WIDE_SCREEN_QUERY` 48rem); CSS sidebar block, crumbs and Back label use 48rem. Other `43.75rem` layout rules (settings two-column, search side panel) were left as they are.
2. Tap targets: 40 px (the existing `--size-touch`, 44 px) for buttons, tabs, selects, inputs and stand-alone links at 768 and below, and on touch screens at any width (`(pointer: coarse)`).
3. Register/Edit patient grid: 1 column below 40rem, 2 from 40rem, 4 from 64rem; every field one cell, address lines whole rows, the relative's name two cells. The `narrow` prop is no longer passed in the patient form (Phone, Pincode, numeric custom fields were narrower than their neighbours). The address order in `config/patients.ts` is now Address line 1, Address line 2, State, City, Pincode so the short fields share a row.
4. The Next.js dev overlay button ("N") is ignored by the sweep (it is a development tool, not the product).
5. Sweep rules enforced: page never wider than the window (`wider-than-window`), tap targets (`tap-target`, at 768 and below), buttons covered or outside the screen, a pinned bar covering the last content, a field much narrower than its row neighbours, a card with a large empty area.

6. Settings pages keep the full sidebar on a tablet (768 to 1023): its twenty sections share one icon, so a rail cannot tell them apart. Pharmacy and Radiology menus have their own icons and use the rail.
7. The menu drawer got its own visible close button (the dimmed backdrop used to be the only way besides Escape); the backdrop is now hidden from screen readers (the close button carries the name). The kit drawer spec was updated for the new first Tab stop.
8. On phones the top bar pop-ups (branch switcher, account menu, notification panel) are fixed-position panels as wide as the screen under the top bar (the branch panel used to run off the right edge).
9. Number tiles: two per row on phones, never one alone on a row on tablets; money amounts use `clamp()` sizes and never break across lines.
10. Receipts and refund lists show as cards on phones (`stackOnPhone`): the amount was hidden to the right of the table. Other tables scroll inside their box with the first column kept in view below 768.
11. Print pages opened on a screen (`/print/...`) scroll inside their own box when the paper sheet is wider than the screen. The sheet itself is not scaled (layout of the paper is unchanged).
12. The print designer's paper boxes (`.print-box`) are not counted as tap targets (they are a preview of paper, not buttons).
13. Address order of the patient form changed (Address line 1, 2, then State, City, Pincode) so short fields share a row; the two specs that held the old order were updated.

14. Action menus and the patient Print menu open as a sheet across the phone width (they used to run off the left edge at 320); the top bar crumbs and the user name show from 1024 only.
15. Registration-fields table (Settings) stacks the name over its tick boxes below 480 px.

Stage status: all done. A (spec at five sizes, plus `e2e/sweep-chrome.spec.ts` for drawer, rail tooltips, pop-ups and the Print menu), B (shell, header, grid, tap targets, tables, tiles, pop-ups), C to G checked page by page by eye with fixes as they were found, H final checks green.

Final results: sweep + dialog sweep + chrome spec 121/122 at five sizes (1 skipped: no such record), whole Playwright suite 352 passed, 11 skipped, 0 failed (fresh `hospigo_test`), web suite 277 suites / 2798 tests, tsc both apps clean, lint clean, prettier clean on a `git archive HEAD` export, `npm run dev:reset` exit 0.

Known, not changed (data or design, not layout): the patient report print of a visit with no completed consultation still says "Something went wrong. Try again." (data state; the prescription print has a plain message since Part 3); the Visits/Money chart bars on the dashboard are scaled by the data; Pharmacy New sale: blank bands above and below the search box while the result list is open at 320 (looked at, cause not found); Vitals fields rows in Settings put unit, type and range in uneven places on a phone.

