# UI refactor: pull request description

Branch `feature/ui-refactor` (from `develop`), 14 commits after the plan, **438 files** changed (171 without screenshots), +8,447 / -3,203 lines. **No API, database, Prisma or route-handler change. No new dependency.** Not pushed.

## What it is

A new look and shared building blocks for the whole web app, in stages. The design package in `docs/design/` is the visual reference; the plan and the audit are in `docs/plans/ui-refactor-plan.md`.

| Stage         | What                                                                                                                                                                                                                                                                                                                                                                                     | Commit                        |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| a             | Tokens (palette, radii, spacing, type, motion, focus ring, reduced motion), `kit.css`, 14 new shared components (Alert, Switch, Checkbox, Radio, ConfirmDialog, SecretField, Drawer, StatCard, StatusBadge with one status map, FilterTabs, SearchBox, Breadcrumb, EntityCard, Progress, Stepper), Tabs/Modal/Menu fixes, dev-only gallery at `/dev/kit` (absent from production builds) | `9cb3f9c`                     |
| 0 (run 1)     | 44 px controls on touch and up to 768 px, blue-grey tones and charts (no teal), thin outline buttons                                                                                                                                                                                                                                                                                     | `a4bf340`                     |
| b             | Shell: workspace chip, breadcrumbs, one shared `Menu` (user menu, branch switcher), drawer with focus trap, menu words from the copy file, distinct icons                                                                                                                                                                                                                                | `7e7d17b`                     |
| c             | HQ pages: Modules matrix (+ unsaved-changes guard, confirm before switching off), Branches cards/table, onboarding result with masked password, URL-backed tabs, HQ home and activity on the kit                                                                                                                                                                                         | `3629281`                     |
| 0a-0c (run 2) | Masked one-time passwords everywhere; one shared Back button; hospital tab "Users"                                                                                                                                                                                                                                                                                                       | `b6cd480` `e96bda8` `67baa07` |
| d             | Sign-in and password pages: one `AuthLayout`, reset and activate merged, linked labels and errors, focus                                                                                                                                                                                                                                                                                 | `9a552ca`                     |
| e             | Reception: OPD queue cards, filter tabs, search, status badge; `Alert` on OPD and patient pages                                                                                                                                                                                                                                                                                          | `6d45403`                     |
| f             | Doctor: consult page with save bar pinned to the bottom (measured height), patient column, "Complete consultation" confirm                                                                                                                                                                                                                                                                 | `d93f721`                     |
| g             | Dashboard on stat cards (every block kept); staff switch-off as a real dialog; `Alert` in settings, administration, doctor and account screens                                                                                                                                                                                                                                           | `d734ed5`                     |
| h             | Dead code removed, `design.css` renamed `components.css`, scan test, loading screens, manual checklist, production checks                                                                                                                                                                                                                                                                | `feea28b`                     |

Screenshots: `docs/plans/ui-refactor-stage-a/`, `ui-refactor-run1/{before,after-b,after-c}/`, `ui-refactor-run2/{before,after-d,after-e,after-f}/`, `ui-refactor-run3/{before,after-g,after-h}/`.

## Test results (end of run 3)

| Check                                                                           | Result                                                                                                               |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Web tests                                                                       | 2,032 pass (1,881 before the refactor)                                                                               |
| Lint, `format:check`, web build                                                 | clean                                                                                                                |
| Playwright, whole suite on the isolated stack (ports 3100/3101, `hospigo_test`) | 93 passed, 10 skipped (screenshot specs run only with `UI_SHOTS_DIR`), 0 failed                                      |
| Production build (build and start, port 3102)                                   | signed-in pages send `Cache-Control: no-store`; after Sign out the browser Back lands on `/login`; `/dev/kit` is 404 |
| Newman                                                                          | see "Newman" below                                                                                                   |

## Specs changed on purpose

| Spec                                           | Why                                                                                                 |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `indigo-console.spec`, `hq-pages.spec`         | one-time password is masked until Show (and storage stays empty); no CLI sentence                   |
| `consult-screen.spec`, `consult-tests.spec`    | completing asks first (confirm dialog)                                                              |
| `theme-hardcode.spec`, `palette-contrast.spec` | `design.css` renamed `components.css`                                                               |
| `shell.spec`, `admin.spec`, `shell-frame.spec` | the old mock hospitals screen and the sample badge were removed; the layout tests use plain content |
| `indigo-hospitals.spec`                        | deleted with the unused component it tested (the Modules matrix has its own specs)                  |
| e2e `hq.spec`, `hq-helpers`, `smoke.spec`      | new HQ screens, masked password, Complete consultation, login errors are `Alert`                      |

No test was removed to make a failure disappear; each change follows a deliberate behaviour or markup change listed above.

## Security self-review (refund approvals, money screens, permissions)

Checked: `git diff develop..HEAD -- apps/api` is empty (no API, database, migration, RLS, audit or money code changed). Web side: refund approval, cancel and refund request, payment and receipt components changed only in markup (error paragraphs became `Alert`, the queue got cards/tabs/search); the permission props that gate each button (`canRequestCancel`, `canApprove`, `canOpenConsultation`, `canRecordVitals`, `canPrintClinical`) are untouched; menu items keep their permission and module gating (tests cover the module menu); HQ writes still go through the same BFF routes and the API checks permission, hospital assignment and audit again; the unsaved-changes guard and Back history keep paths in memory only; one-time passwords are never put in storage, URL, console or a live region (tests). Not re-run here: the API suites and Postman refund checks (see Newman).

## Risks

- Large visual change: every page picks up the new tokens (body 14 px, page title 28 px, 36/44 px controls). Pages that were not individually reworked (settings sections, patient screens, receipts) only change through tokens and `Alert`.
- Print rules still live in `globals.css`; moving them to a `print.css` was **not** done (no print-layout screenshot test exists to prove nothing changes).
- The save bar of the consult page relies on `ResizeObserver` and `position: sticky`; tested at 1280x720, 768 and 390.
- Browser Back (the browser's own button) does not ask about unsaved Modules changes; reload, tab close, links, tab switches and the shared Back button do.

## Not done

- Users list for an HQ hospital page: needs a migration and a SECURITY DEFINER function (`docs/plans/ui-refactor-run2/users-tab-proposal.md`); waiting for approval.
- OPD queue payment column and "refunds awaiting Admin" card: the queue data has no payment status (separate step, API change).
- Dashboard period selector: the backend returns fixed windows (14 and 30 days), so no selector was added.
- Template library editor styling (new field and select styling from the design package), terminology and HQ staff screens beyond `PageHeader`/`Alert`.
- `print.css` split (see Risks), per-page rework of the settings sections.
- Manual round (see `docs/guides/manual-regression-checklist.md`, section O) and Postman results to be confirmed by you.

## Newman (isolated stack, API on port 3100, database `hospigo_test`)

Each collection was run alone, one minute apart (assertions passed / failed).

| Collection                                                                                                                                                                | Result                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 2-2a hq without entry, 2-4 hq fixes, 6a investigations and refunds, 7b settings, 7c doctor profile, 7d staff and roles, 7f audit fixes, 8b availability, 8b masters setup | green (29, 3, 116, 95, 64, 114, 39, 43, 27 assertions, 0 failed)                                                                                |
| 2-1f library                                                                                                                                                              | 4 failed of 55                                                                                                                                  |
| 2-2b hq console                                                                                                                                                           | 1 failed of 23                                                                                                                                  |
| 3d branch switch                                                                                                                                                          | 36 failed of 53 (login works, later steps fail)                                                                                                 |
| 4a visit billing                                                                                                                                                          | 50 failed of 65                                                                                                                                 |
| 5a doctor queue                                                                                                                                                           | 38 failed of 51                                                                                                                                 |
| 5a1 split payment                                                                                                                                                         | 22 failed of 33                                                                                                                                 |
| 7 reports and print templates                                                                                                                                             | 2 failed of 58 (expects five documents, there are six since the Tests receipt document type of 2.4)                                             |
| 7e pictures                                                                                                                                                               | 5 failed of 48 (logo left by earlier runs on the shared test database)                                                                          |
| 8c settings and gaps                                                                                                                                                      | 1 failed of 126 (expects five documents, six exist); a first run failed entirely because the stack was stopped while it ran, this is the re-run |

Not caused by this branch: `git diff develop..HEAD -- apps/api` is empty, so the API behaves as on `develop`. The failures are in the older collections (3d, 4a, 5a, 5a1, 2-1f, 2-2b) that were not run after Phases 2.1 to 2.4, and in two that expect five documents. They are **not diagnosed** here; they need the collections updated against the current API (known gap from before this phase, not new). The combined file `hospigo-phase2-all` was also run twice: 161 failed assertions of 1,041, the same collections.
