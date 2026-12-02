# UI refactor: audit and plan (step 1, no code changed)

Status: PLAN, waiting for Rakshith's "approved". Branch to use: `feature/ui-refactor` from `develop` (develop already holds Step 2.4, PR #64). Not created yet.

Sources read: `docs/design/ui-refactor-addendum.md` (wins), `CLAUDE_IMPLEMENTATION.md`, the seven PNGs, and our real `apps/web`. `Hospigo.html` was not opened (interaction reference only; the PNGs are its captures). The paths in `ui-refactor-start-prompt.md` (`docs/design/ui-refactor/...`) do not exist; the files are in `docs/design/Hospigo_Design_Package/Hospigo_Design_Package/` (PNG, HTML) and `docs/design/Hospigo_Seven_PNGs/`.

## 1. The short version

- We are **not** starting from zero. The web app already has a token system (oklch variables in `globals.css`/`design.css`), a UI kit (`components/ui`, 16 components), skeleton loaders, one copy file (`staff-copy.ts`, 3244 lines) and scan tests that forbid hard-coded text and sizes. Almost no hex values, 11 inline styles (all dynamic).
- So this is a **restyle and consolidate** job, mostly CSS tokens plus about 8 new or fixed shared components, then page-by-page adoption. The seven screens differ from today mainly in: the new palette (nav #101C32, primary #2458DB), the sidebar and top bar, cards and tables, separate visit and payment badges, a split-screen sign-in, and the HQ pages.
- Real problems found: duplicated menus, tabs and tables; auth pages bypassing the field kit; the HQ onboarding result is a dead end; the Modules bug; focus gaps in the mobile drawer and two popups.
- Three design asks collide with "no database or API changes" (section 6). They need your decision before the stage that touches them.

## 2. Inventory

**Size:** 51 page routes, 141 route handlers (BFF, untouched), 199 non-spec components. `globals.css` 3692 lines (about 11 media blocks, 6 print blocks) plus `design.css` 666 lines (an "unlayered override" layer that wins over the older layered rules: two generations of style stacked).

**Routes (page.tsx):**

- Auth and public: `/login`, `/forgot-password`, `/reset-password`, `/change-password`, `/activate`, `/patient/login`, `/patient`, `/book/[code]` (placeholder), `/` (redirect).
- HQ (`/admin/...`): home, hospitals/[id] (tabs: overview, branches, modules, print and logo, terms link, super admin), onboard, library and library/[id], terminology, employees (HQ staff), activity; stubs: health, imports, staff, modules.
- Staff app (`/app/...`): dashboard; patients (list, new, [id], edit, new visit, card, slip); OPD (queue, tests, refunds, reports, per visit: consult, vitals, tests, receipt, prescription, report, test receipt); administration (staff, roles, doctors and leave); settings (about 20 sections); profile; placeholders ipd, lab, pharmacy, billing; print/card-test.

**Dialogs:** 13 users of the shared `ui/Modal` (good: focus trap, Escape, focus return, scroll lock). Not on Modal: the calendar popover (`date-picker.tsx`), the inline "deactivate" confirm in `staff-admin.tsx:332` (no focus handling), the shell mobile drawer, and two hand-built menus (`user-menu`, `branch-switcher`).

## 3. Inconsistencies and duplicates (evidence)

| Area                    | Finding                                                                                                                                                                                                                                                                                   | Where                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Menus                   | `ui/menu.tsx` exists but `user-menu.tsx` and `branch-switcher.tsx` each build their own popup with only Escape, no arrow keys                                                                                                                                                             | components/shell                     |
| Tabs                    | `ui/tabs.tsx` is used nowhere. Five hand-built tab bars: HQ hospital (no aria-controls, no arrows, not in the URL), forgot-password, OpdTabs, patient record-tabs, registration-fields; the queue filter is toggle buttons                                                                | admin, auth, opd, patients, settings |
| Tables                  | `DataTable` is widely used in the staff app but not once in HQ: 4 hand-made tables (hq-home, hq-hospital, activity, hospitals-screen)                                                                                                                                                     | components/admin                     |
| Status badges           | At least 4 separate label and variant maps for visit, payment and refund status (opd-queue, visit-lists, visit-header, refund-requests-list)                                                                                                                                              | components/opd                       |
| Alerts                  | About 20 hand-written `<p role=alert/status className=...>`; no Alert component; server pages show errors inline instead of `ErrorState`                                                                                                                                                  | many                                 |
| Checkbox, radio, switch | No kit component; raw checkboxes copied 3 times in HQ modules and in onboarding                                                                                                                                                                                                           | admin                                |
| Forms on auth pages     | login, forgot, reset, activate, change-password use raw `label.field-label` + `input.field-input` (no htmlFor, no aria-invalid, errors not linked) instead of `InputField`                                                                                                                | app/login etc.                       |
| Auth layout             | Brand panel plus card copied per page; `reset-password` and `activate` are about 90% the same code                                                                                                                                                                                        | app/*                                |
| Page headers            | `ui/PageHeader` exists; every HQ page repeats `div.cluster-between + h1` by hand; no breadcrumbs anywhere                                                                                                                                                                                 | admin                                |
| Two style generations   | `design.css` overrides `globals.css` by being unlayered; rules for one component live in both                                                                                                                                                                                             | app/*.css                            |
| Print CSS               | Mixed into globals.css (print blocks at several places), no separate print file                                                                                                                                                                                                           | globals.css                          |
| Reused clinical classes | HQ overview uses `consult-card`                                                                                                                                                                                                                                                           | hq-hospital                          |
| Misc hard-coded         | Nav labels in `config/modules.ts` (a `.ts`, so the copy scan misses it); brand "Hospigo" text in 4 places; raw `status` enum shown on HQ home; "Online booking" points to the billing placeholder; HQ nav reuses the same icon for 3 items; `patient-form.tsx:708` long arbitrary classes | various                              |
| Giant components        | patient-form 980, printing-settings 869, registration-fields 607, imports 539, prices 505 lines                                                                                                                                                                                           | components                           |

Accessibility gaps: mobile drawer has no focus trap or return; calendar popover and inline confirm lack focus handling; menus have `role=menu` without arrow navigation; `Tabs` has no `aria-controls`/`aria-labelledby`; the HQ temporary password sits in a `role=status` paragraph (screen readers announce it) with no mask or copy button; login errors are not tied to fields and focus does not move; `Modal` does not make the page behind it inert.

Usability: login has an optional access code and silently becomes an HQ login when empty (no hint); HQ hospital tab is not in the URL (no deep link or back button); consult actions are not sticky so a long note needs scrolling to Complete; empty state is bare text.

## 4. Where the seven screens differ from today

| Screen              | Today                                                                                                      | Change                                                                                                                                                                             |
| ------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Modules           | Per-hospital checkbox row plus one checkbox group per branch, saved per branch, no totals                  | Matrix: modules as rows, branches as columns, switches, "Turn all on/off", "12 / 18 enabled" bar, Save and Discard, unsaved-changes warning, confirm when switching off. See bug A |
| 2 Onboarding result | Title, branch list, temp password in plain text, a CLI command, **no buttons**                             | Step bar, summary, masked password with show and copy, branch codes, next steps, Open hospital, Back to dashboard, Onboard another. See bug B                                      |
| 3 Branches          | Table with inline edit rows                                                                                | Searchable cards (status, access code, module chips, bar), Edit, Modules, New code; table view for many branches                                                                   |
| 4 Sign-in           | Brand panel plus card, raw inputs                                                                          | Split layout, Field kit, show-password, keep Forgot password and every error and notice                                                                                            |
| 5 Reception queue   | Token, patient, doctor, minutes, status, vitals, actions; filters as toggle buttons; **no payment column** | KPI cards, filter tabs, search, separate Visit and Payment badges, contextual actions. See decision 2                                                                              |
| 6 Consultation      | In-flow actions, no allergy anywhere                                                                       | Patient context column, sticky save bar, confirm step. See decisions 1 and 3                                                                                                       |
| 7 Dashboard         | Richer than the design: KPIs, Attention required, 14-day charts, payment mix, busiest doctors              | Restyle only; keep everything (addendum 1)                                                                                                                                         |

Not in the seven but in scope: everything else is restyled through the shared tokens and components.

## 5. The two bugs named in the addendum (causes found first)

**A. HQ hospital > Modules lists only Outpatient.** Verified in code: `BranchModuleSwitches` (`components/admin/indigo-hospitals.tsx:98`) shows only modules the _hospital subscription_ holds (`held = catalog.filter(hospital.modules)`), and each branch's ticks come only from rows that are active and `enabledByIndigo` (`indigo-console.service.ts` overview, lines 241-281). Two causes, the first matching your symptom:

1. The onboarding form defaults to OPD only (`onboard-hospital.tsx:29`), so a hospital whose other modules were never ticked at the hospital level shows only Outpatient in every branch. The fix in the matrix is to list **all hospital modules** per branch (disabled ones greyed with "not subscribed").
2. After ticking more modules at hospital level, the branch sections do not refresh until reload (no `router.refresh()`), so they stay stale.

Not proven against live data (dev database not inspected). I will check with a query on the isolated test database before changing anything. Fix is front-end only: the data the page needs is already returned.

**B. Onboarding result dead end.** Buttons are missing; the password is held only in React state (no storage, no log seen; `lib/indigo/client.ts` still to confirm). Routes exist: Open hospital `/admin/hospitals/{id}`, Back `/admin`, Onboard another resets the wizard state. The CLI sentence from the API (`nextStep`) is English text made on the server: I will show our own copy-file next steps instead (no API change).

## 6. Conflicts with "no API or database changes" (need your answer)

1. **Allergies.** The design shows "Allergies: not verified" and the brief says to tell unknown from "no known allergies". There is no allergy field in the schema or code. Options: (a) leave it out now and list it as a later module (recommended; clinical data needs its own step and review gate); (b) add the field later as a separate migration step.
2. **Payment column in the OPD queue.** The queue rows today show visit status and vitals, no payment status. `paymentStatus` exists on visit lists and the bill, but I must confirm the queue endpoint returns it. If it does not, (a) show it only where already available (recommended), or (b) a small API addition in a separate step.
3. **Dashboard "refund approval centre".** Approve and reject already exist in the Refunds screen and Attention list. I plan to link and restyle, not move the approval logic. Confirm.

## 7. Proposed design-system structure

Keep: Tailwind 4, `@base-ui/react`, `lucide-react`, cva, current font, `staff-copy.ts`. No new dependencies proposed.

```
apps/web/src/
  app/
    tokens.css        NEW  palette (#101C32 nav, #2458DB primary, #F5F7FA, #DFE5ED ...), spacing 4/8/12/16/24/32,
                           radii (controls 7-8, panels 12), type scale, motion (150-200ms) + reduced-motion
    globals.css       slimmed over time: base + layout; component rules move out as each component is migrated
    design.css        merged into tokens.css and component CSS, then deleted (end of stage a/h)
    print.css         NEW  all @media print rules moved out of globals.css (no behaviour change)
  components/ui/      extend the existing kit:
    NEW   alert (info/success/warning/danger, with text), checkbox, radio, switch, confirm-dialog (on Modal),
          copy-field / secret-field (masked, show, copy), drawer, stat-card, section-card, status-badge
          (one map: visit, payment, refund), toolbar (search + filters), filter-tabs, empty/error state with icon,
          breadcrumb, entity card
    FIX   tabs (aria-controls/labelledby, URL-backed option), modal (inert background), menu (arrow keys),
          page-header (breadcrumb, actions), data-table (already good: reuse in HQ)
  components/shell/   new sidebar and top bar; user-menu and branch-switcher moved onto ui/menu
  components/auth/    NEW  AuthLayout (split panel), shared forms for reset/activate
```

Rules kept: all text in `staff-copy.ts` (also move nav labels from `config/modules.ts` and the brand string); sizes only in CSS tokens; colours only via variables; status always has text, never colour alone.

## 8. Stages (each: own commit, tests, short report, stop for review)

| Stage                           | What                                                                                                                                                                                        | Main files                                                                              | Tests added                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| a. Tokens and shared components | `tokens.css`, new kit pieces, fix Tabs, Modal, Menu; one status-badge map; kit gallery spec; update CSS-reading specs deliberately                                                          | `app/*.css`, `components/ui/*`, `staff-copy.ts`                                         | unit specs per component, axe-style role checks, scan tests                                            |
| b. Shell and navigation         | sidebar, top bar, breadcrumbs, drawer with focus trap, menus on the kit; every current menu item stays; module-off items unchanged                                                          | `components/shell/*`, `app/app/layout.tsx`, `app/admin/layout.tsx`, `config/modules.ts` | nav per permission, branch chip, keyboard                                                              |
| c. HQ pages                     | home, hospitals, hospital tabs (URL-backed), Modules matrix (bug A), Branches cards and table view, onboarding result (bug B), library, activity, staff, terminology                        | `components/admin/*`, `app/admin/*`                                                     | e2e `hq*.spec.ts` updated; new: unsaved-changes warning, switch-off confirm, password never in storage |
| d. Sign-in and password pages   | AuthLayout, field kit, error linking, one component for reset and activate, patient login                                                                                                   | `app/login`, `forgot/reset/change-password`, `activate`, `patient/login`                | login e2e, error and notice flows, 429, mustChangePassword                                             |
| e. Reception                    | queue, register patient, patient list and profile, tests to bill, collections, receipts and print pages                                                                                     | `components/opd/*`, `components/patients/*`                                             | register, pay, refund request, tests to bill, print e2e; branch isolation                              |
| f. Doctor                       | consult page (context column, sticky bar with bottom padding so it never covers fields, confirm step), vitals, prescription and report pages                                                | `consult-screen.tsx` and its parts                                                      | consult e2e, draft autosave kept, completed-visit read-only                                            |
| g. Admin and Super Admin        | dashboard, refunds, reports, administration (staff, roles, doctors), settings                                                                                                               | `components/dashboard/*`, `components/settings/*`, `components/staff/*`                 | role permission matrix, dashboard keeps every block                                                    |
| h. Everything else              | placeholders (ipd, lab, pharmacy, billing), profile, empty and error states, remaining pages, delete `design.css` and dead components (`hospitals-screen`, old `IndigoHospitals` if unused) | rest                                                                                    | full suites, screenshot pass                                                                           |

Order dependency: a before everything; b before c to h. c to h can be reordered. One PR per stage into `develop`, merge commit, you push.

## 9. Affected files (estimate)

About 25 UI kit and shell files, 14 admin, 6 auth, about 60 OPD and patient files, about 35 settings, 2 CSS files plus 2 new. No route handler (`app/api/**`), no API app file, no Prisma file. Existing specs that read CSS or markup (`visual-rules.spec.tsx`, `input-contrast.spec.ts`, `ui-kit.spec.tsx`, scan tests, page specs) will need deliberate updates; I will not weaken them.

## 10. Risks

| Risk                                                                               | Handling                                                                                                          |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Two CSS generations (layered + unlayered `design.css`) make restyles unpredictable | Stage a migrates by component and removes the override layer last; screenshot before and after                    |
| Specs that assert CSS text and class names fail on restyle                         | Update only for deliberate changes, list each in the stage report                                                 |
| Sticky consult bar covering fields (addendum)                                      | Reserve bottom padding via a token, test at 1280x720 and 390                                                      |
| Unsaved-changes warning on the Modules matrix can trap users or lose edits         | Single guard hook, tested with beforeunload and in-app navigation                                                 |
| Secrets: one-time password                                                         | Held in component state only; never in URL, storage, logs; test that checks storage stays empty; clear on leaving |
| Tab state moved into the URL changes routes                                        | Query parameter only; existing routes and redirects unchanged                                                     |
| Access: restyle must not change what a role sees                                   | Permission and module gating stays where it is; role tests per stage                                              |
| Performance rules from CLAUDE.md (server first paint, skeletons)                   | No client-only fetching added; keep `loading.tsx`; add missing `loading.tsx` for routes without one               |
| Allergy, payment column, dashboard approvals                                       | Decisions in section 6                                                                                            |
| Phase 2.3 Part 2 (performance) is queued and touches the same pages                | Do UI first as you ordered; note that performance measuring should run after this phase                           |
| "Design reference" and demo text must not leak in                                  | Scan test for `Design reference`, `Demo workspace`, `Illustrative` strings in `src`                               |
| Browser-only checks (contrast, focus, 4 widths) cannot be fully automated          | Playwright screenshots at 1440, 1280, 768, 390 per stage; at most 8 shown to you                                  |

## 11. Quality gates per stage

Lint, `format:check`, `npm test -w @hospigo/web`, web build; Playwright on the isolated stack at the end of each stage touching e2e flows (Postman collections are API-only and unaffected, run once at the end as the addendum asks); keyboard walk, focus restore, modal trap, long names, empty, loading and error states, reduced motion. Final report: changed files, screenshots, test results, anything not done. CLAUDE.md review gates apply (this phase touches no permissions, tenant logic, money or migrations; stage e and g touch payment and refund screens, so they get the adversarial self-review).

## 12. Decisions I need from you

1. Allergy field: leave out for now (recommended) or schedule a separate step?
2. Payment column in the queue: only if the queue endpoint already has it (recommended), or allow a small API step?
3. Dashboard approvals: link and restyle existing approval flow (recommended).
4. Start with stage a on a new branch `feature/ui-refactor` from `develop`: approved?

Not done in this step: no code changed, no branch created, `Hospigo.html` not read, nothing run in a browser, the allergy and queue-payment findings come from searches (allergy: no match in schema or components; payment: field exists on bills and visit lists, queue endpoint not confirmed).
