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

Known, not changed (data or design, not layout): the Visits/Money chart bars on the dashboard are scaled by the data. (Three more items of this list were fixed in Part 5, below: the patient report print message, the New sale blank bands, the Vitals fields rows.)

## Part 5 (20 Dec 2026): four small fixes

Each fix is its own commit; none pushed.

1. **Pharmacy New sale, blank bands above and below the search box at 320 and 390.** Cause: my own Part 4 phone rule `.kit-search { flex: 1 1 12rem }`. In a row 12rem is a width; the counter's search block (`.pb-search`) is a column, so the same 12rem became a HEIGHT and the input sat, centred, in a 192 px box (the bands showed with the results list closed as well). Now `min-width: min(100%, 12rem); flex: 1 1 auto` (12rem is only a minimum width). The sweep got a new rule, `search-band`: a search box taller than its input fails. Looked at 320, 390 and 768, results open and closed: the box is 44 px, the same as its input.
2. **Settings > Vitals fields, rows on a phone.** `DataTable` got an opt-in `cardsWhenNarrow`. The table's OWN box decides (a tablet beside the Settings menu has a narrow box too): under 44rem every row is a card with the name on top, unit, type, usual range and status in four aligned columns, and the buttons on their own line; on a screen under 40rem (a phone) the facts are one column, each with its heading, values lined up. The Type column is no longer dropped on a phone, and the older rule that makes a buttons cell 1% wide and one line (`td:has(> .cluster)`) is overridden inside a card (it had squeezed the buttons to 2 px). Looked at 320, 390, 768, 1024 and 1440 (1440 is the normal table, unchanged).
3. **Patient report print for a visit with no completed consultation.** The report page did not handle the API's 409 `VISIT_NOT_COMPLETED` (it only showed the generic error text). It now shows the same kind of plain message as the prescription print ("This visit has no completed consultation yet, so there is no patient report to print.") with a Back button when the page is opened on its own. Who may print and the API answer are unchanged. Specs: two web specs (a note that is not completed; a print-only person gets the 409) and the e2e `print-not-ready` now also opens the report print.
4. **Not done on purpose:** the optional item (Register and Edit patient Address block in the order State, City, Address line 1, Address line 2, Pincode). It was marked "only if I ask". It would reverse Part 4 decision 3/13 and means updating `config/patients.ts`, `patient-form.spec.tsx` and `e2e/manager-changes.spec.ts` (the two specs that follow the order).

Final results: sweep + dialog sweep + chrome spec 123 passed, 1 skipped (the nurse vitals page has no visit in the fixtures) at five sizes, with the new `search-band` rule; 52 affected e2e specs passed (manager-changes, pharmacy counter, credit, offers, negative stock, smoke, print-not-ready); web suite 277 suites / 2803 tests (5 new); tsc both apps clean; lint clean (the pre-commit hook ran on every commit); prettier clean on a `git archive HEAD` export of `apps` and `e2e`; `npm run dev:reset` exit 0. The API suite was not run (the API was not touched).

The first web-suite run failed the theme guard (`theme-hardcode.spec.tsx`): the Vitals card CSS in `kit.css` used `1px` (fixed px values are only allowed in `globals.css`). It now uses `0.0625rem`; the two local commits on top were re-made before anything was pushed, so every commit passes the suite.

Operational note: the developer's own API (`nest start --watch`, port 3000) is stopped by the isolated-stack preparation, not by `dev:reset`. `e2e:fresh` rewrites `apps/api/src/generated` (watched) and `npm run build -w @hospigo/api` wipes and rebuilds `apps/api/dist` (`deleteOutDir`), the folder the watcher runs from. The watcher process stays alive, its app process dies. It needs `npm run dev -w @hospigo/api` again. (Part 4 blamed `dev:reset` for this; the timestamps show the build.)
