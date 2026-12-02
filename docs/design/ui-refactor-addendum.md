# UI refactor: addendum (read with CLAUDE_IMPLEMENTATION.md; this file wins where they differ)

## 0. Scope and process
- Work on a new branch from `develop`: `feature/ui-refactor`. Do NOT push; the owner pushes at the end.
- Step 1 is audit and plan only: route inventory, every page and dialog, duplicated components, hardcoded text, risks. Stop and report. Do not change code until the plan is approved.
- Then build in stages, each with its own commit and report, stopping after each for review:
  (a) tokens and shared components, (b) shell and navigation, (c) HQ pages, (d) sign-in and password pages,
  (e) Reception, (f) Doctor, (g) Admin and Super Admin, (h) every other implemented OPD page.
- All UI text stays in the existing copy file (`staff-copy.ts`). No new hardcoded words. No database or API changes.
- Keep the font the app already uses. No new dependencies without asking.

## 1. Corrections to the reference screens
- Sign-in: keep the "Forgot password?" link and every existing error and reset flow.
- Consultation: the sticky action bar must never cover form fields. Keep every existing clinical field, the draft mechanism and the confirm step.
- Dashboard: keep everything the current dashboard has (Attention required, payment mix, Busiest doctors, 14-day charts) and restyle it. The design's four cards, one chart and approvals are a starting point, not the full page. The "by doctor" table lists doctors, not departments.
- Navigation: keep every menu item that exists today (IPD wards, Lab and radiology, Online booking, Pharmacy and the rest). Items for modules not ready keep their current behaviour.
- Remove all demo text and labels: "Design reference", "Demo workspace", sample credentials, "illustrative" captions.

## 2. Bugs to fix inside this work (find the cause first, then report)
- HQ hospital > Modules: the branch sections list only Outpatient although the hospital has all modules. Each branch must show all of the hospital's modules with on/off per branch, saved and audited as today.
- HQ onboarding result: add Open hospital, Back to dashboard and Onboard another, using the existing HQ routes. The one-time password is never stored or logged.

## 3. Quality gates
- Check desktop 1440 and 1280, tablet 768, mobile 390. Keyboard use, focus, contrast, long names, empty, loading and error states.
- Run the full existing tests (unit, Postman collections on the isolated test stack, Playwright e2e). Add UI tests for role permissions, branch isolation, registration, payment, refund, tests-to-bill and print.
- Final report: changed files, screenshots, test results, anything not done.
