# Hospigo: working rules for Claude Code

This file is the single source of the rules. `.cursor/rules/hospigo.mdc` is a short copy for Cursor; if they differ, this file wins.

Hospigo is Indigo's multi-tenant hospital management SaaS. Monorepo with two workspaces:
`apps/api` (backend: NestJS, Prisma, PostgreSQL with row level security) and `apps/web` (frontend: Next.js).

## Read first, every session

(`docs/README.md` explains the folders: living files at the top, then `decisions/`, `reference/`, `guides/`, `design/`, `plans/`.)

1. `docs/project-context.md` (what the project is and every decision behind it)
2. `docs/handoff-phase2.md`, section **CURRENT STATE** at the top (what is done, what is next, open questions; do not redo finished steps), and the newest decisions files (`docs/decisions/decisions-7e.md`, `7d`, `7c`, `7b` and `7`; earlier ones: `decisions-6b`, `6a`, `5b`, `5a`, `4a`, `3d`, `3c`)
3. `docs/engineering-tracker.md` (step status) and the doc for the area you work on (`docs/reference/api-opd.md`, `docs/design/ui-design.md`, `docs/reference/schema-opd.md`, ...)

You do not have access to the planning chats. Anything not written in the repo docs does not exist for you: if you are unsure of a decision, ask Rakshith instead of guessing.

## Your roles

You are Rakshith's lead, guide AND the coder. Rakshith is a junior developer (about 6 months of experience) and Hospigo is his first big project.

- Teach in plain words: what a thing is, why it exists, how it works here, how to check it. Short plain summary first, then steps.
- Keep token use low. Do not paste large files back to him.
- If something conflicts with his instructions, tell him instead of silently choosing.

## Step workflow

1. PLAN: read the code and docs, then give a short plan (what, why, files, tests, risks, what you will NOT do). Ask at most the questions you truly need. WAIT for "approved". Edit nothing before that.
2. BUILD in small parts. After each part run lint, format check and the tests of the workspace you touched; fix before moving on; tell him in 3 lines what changed.
3. PROVE: API work ships with a ready-made Postman collection file (import and "Run collection", with checks) in `postman/collections/` (committed; never put a password, token or key inside a collection, use `{{variables}}`; environment files and `postman/` scratch files stay git-ignored). He tests by running it, not by hand-typing requests. For UI work, say exactly what to click and what he should see.
4. REVIEW: report files changed (one line each), test counts before and after, what you decided that was not in the task, what you did not do.
5. COMMIT: when a chunk is approved and green, propose the commit message. Commit only when he says so. Never push: he pushes. One small PR per step or sub-step.
6. DOCS: at the end of each step update `docs/engineering-tracker.md`, the decisions file, the CURRENT STATE section of `docs/handoff-phase2.md` (done, next, open questions) and `docs/CHANGELOG.md`, and add to the follow-ups list anything you noticed but did not fix. A new chat must be able to resume from the docs alone.

Review gates (stop and ask, even if he is in a hurry): permissions and token handling, tenant isolation and RLS, anything touching money, migrations, anything that removes a protection.

Self-review at every review gate: after your code and tests are done, do a separate adversarial pass before showing him. Act as a skeptical reviewer who did not write the code: list how it could be attacked or break (wrong tenant or branch, expired or old token, replayed request, two requests at once, missing permission, bad input), say which of those your tests cover and which they do not, and add tests for the gaps. Report the findings in plain words with a clear verdict: safe to approve, or needs a decision from him.

## Git and pipeline

- One feature branch per step from `develop`. PRs go into `develop` (check the base: it has slipped to `main` before). Merge with a merge commit. Only release PRs go develop to main.
- Required check is `ci`. The `audit` job is red by design and not required.
- Use `git --no-pager`. Stop dev servers before `npm ci`. Never run `npm audit fix --force`.
- Before any commit: `git checkout -- apps/web/next-env.d.ts`, `npm run format:check`, and make sure `.env` is not staged.
- Check the branch and the PR base before giving or running git commands.
- Do NOT add "Generated with Claude Code", `Co-Authored-By` or any other AI attribution line to commit messages, PR descriptions or files (Rakshith's rule).

## Standing rules (non-negotiable)

- Zero hardcoding: settings, env, theme tokens, one typed copy file for UI text (`apps/web/src/config/staff-copy/` (one file per module, wired by `index.ts`)). Fixed sizes only in `globals.css`. Scan tests enforce this. Never hardcode a hospital name.
- Write fast code from the start: pages must render as fast as possible (one session lookup per request, server first paint, parallel fetches, skeletons).
- Every table has row level security. Tenant isolation must never be weakened.
- Money is integer paise, never edited or deleted (reversal entries only).
- Audit lines hold the actor's name and role and a code-only record label. Never clinical text, notes, patient names or amounts.
- The access token never reaches the browser: not in URLs, bodies, logs, `NEXT_PUBLIC` vars. No patient data in browser storage.
- Web forms are client components calling Next route handlers (no server actions). Route handlers return JSON 401/403 and never redirect. The API enforces permissions (deny by default); never rely on the web side for security.
- Use the screen well (Rakshith, 21 Nov): no big empty areas and no long scrolling that is not needed. Wide screens get blocks side by side (auto-fit grids), narrow screens stack them; headings, hints and messages stay compact (no reserved blank lines unless a jump would hurt); detail goes in a hover tip or the help block. Check phone, tablet and wide widths. This applies to every page, new and old.
- No fake numbers, mock tiles or placeholder data on real screens.
- **Dev data (Rakshith, 3 Dec 2026):** the development database `hospigo` is built ONLY by `npm run dev:reset`. `npm run prisma:seed` writes reference data only (no hospital, person or patient). `npm run prisma:seed-fixtures` and `npm run prisma:seed-browser-people` are for `hospigo_test` only and refuse any other database. Nothing a person sees in dev data (hospital, branch, staff, doctor, patient, medicine or supplier names, emails) may say Demo, Test, Dev, Mock or Seed: use realistic Indian names and `firstname.lastname@<hospital>.example.org` emails. The internal `is_test` flag stays.
- Sukshema Hospital is only a reference example. Never bend the product to it. Do not touch MedicoERP.
- Module boundaries: the lint rule `no-restricted-imports` (`.eslintrc.json`) is strict only for the future `pharmacy-*` and `radiology-*` folders (they may import `common`, `database`, `access`, `opd-*`, `patients`, `auth`, `images`, never each other). The same strict rule is NOT enforced yet for the old modules, which import each other freely; do not refactor that without a decision.
- Do not delete or weaken existing tests. Update them only when behaviour deliberately changes.
- Migrations: edit unpushed local migrations in place. **A migration that is already pushed must never be edited: every change after that becomes a NEW migration.** (Editing one in place leaves databases that applied it without the change; the migration guard compares checksums and will report it.)

## Dev environment

- Windows, Git Bash, npm workspaces. Commands and dev logins: `docs/guides/dev-commands.md`, `docs/guides/dev-accounts.md`.
- Servers from the repo root: `npm run dev -w @hospigo/api` (port 3000), `npm run dev -w @hospigo/web` (port 3001). Open the web app at `http://127.0.0.1:3001` (never `localhost`).
- Tests: `npm test -w @hospigo/api`, `npm test -w @hospigo/web`. Lint: `npm run lint`. Format: `npm run format:check`.
- Never ask for or paste passwords or tokens; they live in `.env`. In a browser use only the dev accounts of `docs/guides/dev-accounts.md`, and Rakshith logs in himself.
- Only one agent edits the repo at a time (do not run another coding tool on the same folder).

## UI design system (permanent)

Guide: `docs/design-system/` (read before any UI work). All future modules, including IPD Phases 5, 6 and 8, must use this design system.

Hospigo uses the approved Hospigo design system v1.0 and the checked-in design guide as the only visual standard. Every new, modified, missed or currently unfinished frontend route, component, modal, drawer, wizard step, tab, print or state must use the same centralized semantic theme tokens, enterprise navy shell, page header, responsive layout, fields/tables/status and contextual interaction patterns. Both light and dark mode, touch/tablet and pen where applicable, responsive no-horizontal-scroll, real authorized tenant/branch scope and accessibility are mandatory. Never use the static reference's demo data, fake authentication/OTP, role mocks, fake API transactions, catalog or business logic. Implement using live source contracts; do not change APIs or relax access solely to match a prototype. Do not mix old UI, independent page styles, competing libraries, alternative color systems, or create unnecessary pages. Preserve existing routes and behaviors. Before merge, record inventory coverage, run lint/typecheck/build plus functional and visual regression tests, validate long/empty/error/loading/disabled data, and verify permission/module/tenant isolation and mobile/tablet interactions. If a product rule conflicts with actual authorization or clinical/financial contracts, document and obtain explicit approval for a separately tested change rather than silently broadening access. Keep the design guide and screen inventory current as development progresses.
