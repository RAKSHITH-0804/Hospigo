# Pull request: Phase 2 after Step 9 (Steps 2.1, 2.2, 2.3 and 2.4)

Base: `develop` (at `ef46910`, Step 9 merged). Head: `feature/step-2-4-hq-fixes` (it contains the whole stacked chain: 2.1a, 2.1b, 2.1e, 2.1c, 2.1d, 2.1f, 2.1g, 2.2a, 2.2b, 2.2c, 2.3, 2.4). Merge with a **merge commit**. Not pushed by the assistant: Rakshith pushes.

Size at the time of writing: 103 commits, 375 files, +37,102 / -5,587 lines (against `origin/develop`). It is one pull request because the steps are stacked and each depends on the one before; the order of the commits is the order of the steps.

## What and why

Rakshith's demo feedback turned into four phases. Reasons are in the decisions files (linked at the end).

| Phase | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2.1   | Quick wins and clinical flow (separate prescription and patient report, symptoms by reception, patient card label); roles and access (Admin may amend a completed note, every edit is a new version; doctors may read all patients, every view is logged; an Admin with several branches switches among his own); approvals badge; showcase data and real dashboards; template library and terminology; demo-ready tools (`dev:reset`, hospital starter, console setup). |
| 2.2   | **HQ never enters a hospital** (the Indigo entry was removed); HQ Admin and HQ Staff with tick-box permissions; append-only HQ activity log; counts-only monitoring; HQ creates the first Super Admin and can issue a one-time password without entering; branches and access codes; UI redesign (restrained, white and blue).                                                                                                                                           |
| 2.3   | Rakshith's 17-item list: one age control (date of birth default), own calendar, Administration menu, reset link, vitals lock after a completed consultation, print-only permission, "Billed by" on bills, View design, clickable dashboard and charts, leave-request number on the menu.                                                                                                                                                                                 |
| 2.4   | HQ and reception fixes: HQ modules save and onboarding work end to end (web branch guard no longer blocks HQ sessions), branches table with add/edit/switch off, logo and design on prints, separate Tests receipt design, access code rule, OPD optional per hospital or branch, typed date of birth, patient Bills tab.                                                                                                                                                |

Standing rules kept: every table keeps forced row level security; money is integer paise and is never edited; audit stores field names only; the access token never reaches the browser; no hardcoded text (all words in `staff-copy.ts`).

## Fixed while closing this pull request (the CI failure and the checks)

| Problem                                                                                          | Root cause                                                                                                                                                                                    | Fix                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub CI `ci` job red after about 2 minutes (commits `2770522`, `57f1f3b`)                      | `npm run format:check` failed on `docs/decisions/decisions-2-4.md` (not formatted). It runs before the build and the tests, so the job stopped early.                                         | File formatted (`c056ff1`). The whole CI sequence was then run locally from a clean checkout with the CI variables only: install, lint, format, both builds, 93 API suites from zero migrations.                      |
| `audit` job (not required, report only) listed 3 high and 1 critical                             | New advisories on transitive packages: `ws`, `engine.io`, `socket.io-adapter`, `cross-spawn`. Our branch added only Playwright to the lockfile; none of the four came in through our changes. | Lockfile-only `npm audit fix` (no `--force`): patch and minor bumps only. High and critical are 0; 23 moderate remain, as before.                                                                                     |
| Refunds test (all-branches scope) failed once, "collected > 0"                                   | The test asked the report for the **UTC** day, the report uses the **hospital's** day (Asia/Kolkata). Between 00:00 and 05:30 India time the two days differ and the report is empty.         | The test now uses the hospital day (`localDate`). Not a flake and not a Step 2.4 regression.                                                                                                                          |
| Migration guard did not stop the API on a database that lacked a table                           | It compared migration **names** only. A migration edited in place after it was applied (allowed for unpushed migrations) keeps its name, so the guard saw nothing.                            | The guard also compares the SHA-256 checksum of `migration.sql` with the one Prisma stored, and names the edited migrations and the fix (`npm run dev:reset`). Checked: no false alarm on a Prisma-migrated database. |
| Onboarding showed "branches.0.accessCode: Enter a valid value." (found by the new browser tests) | The field path of a branch was not mapped to a plain name.                                                                                                                                    | The path prefix is stripped, the message reads "Access code: Enter a valid value." (unit test added).                                                                                                                 |
| Smoke and screens browser tests clicked the old "Age (not sure of the date of birth)" button     | The control was changed in 2.3 (Date of birth is now the default, the other button is "Age").                                                                                                 | Tests follow the new control.                                                                                                                                                                                         |

## How it was tested

- API: **1141** Jest tests in 94 suites; web: **1878 (169 suites)** tests; lint, format check, both builds: green. A separate clean checkout with only the CI variables, all migrations from zero, passed 93 suites and 1139 tests before the last two fixes. Order of the final runs: web 1878 and both builds, then API 1141, then the full browser suite (79, after the last code change); lint and format were re-run at the end.
- Browser (Playwright, isolated stack on ports 3100 and 3101 with `hospigo_test`): **79** tests. New in this round: `e2e/hq.spec.ts` (17 tests: HQ home, onboarding in 3 steps, overview, branches add / edit / switch off / last active refused, access code rule, modules and OPD off, starter twice, Super Admin one-time password, Template library, Print design and logo, Terminology, HQ Staff, Activity log, other HQ pages), `e2e/hq-staff.spec.ts` (6 tests: HQ Staff without ticks, hospital person, branch header, edited cookie), `e2e/step-2-4.spec.ts` (typed date of birth, patient Bills tab), `e2e/hq-screens.spec.ts` (every HQ page at 1920, 1366x768 and 390 wide: no sideways scrolling, 33 pictures).
- Postman collections for 2.1 to 2.4 exist in `postman/collections/`; **they were NOT run in this round** (Rakshith decided that Newman, e2e and the manual round happen once at the end of Phase 2: `docs/guides/phase-2-2-testing.md`).
- Manual checklist: `docs/guides/manual-regression-checklist.md` (sections M and N) and `docs/guides/manual-test-guide-step9-to-2-3.md`. Not yet clicked by Rakshith.

## Database changes (11 migrations, all after Step 9)

All were applied to `hospigo_test` only (and from zero in a clean database in the CI check above). **None has been applied to the development database `hospigo` by the assistant.** None weakens row level security; none removes a protection.

| Migration                                           | What                                                                                                                                                        |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261129090000_print_doc_types`                    | New print types: Prescription (slim) and Patient report (full copy). (Enum value only; data move is in the next migration.)                                 |
| `20261129091000_symptoms_card_paper`                | Symptoms by reception, estimated date of birth, patient card paper; old "prescription" templates copied to Patient report (old rows retired, none deleted). |
| `20261129092000_indigo_access`                      | Indigo users and their hospitals. **Superseded** by 2.2a (the entry was removed).                                                                           |
| `20261129093000_consultation_versions_view_log`     | Versions of a completed consultation (who, when, why) and the log of doctor views of a patient.                                                             |
| `20261129094000_hq_reads_modules`                   | The HQ login may read the module catalog (global data, no hospital data).                                                                                   |
| `20261129095000_print_library_terminology`          | Template library, library logos, assignments, terminology overrides; HQ writes, hospitals read what is assigned. Forced RLS on every table.                 |
| `20261129096000_amend_adds_tests`                   | An Admin amending a completed note may add tests (one narrow exception to "tests are ordered during the consultation").                                     |
| `20261129097000_remove_hq_entry`                    | Switches off what the old Indigo entry left behind. `indigo_access_log` stays append-only.                                                                  |
| `20261129098000_hq_permissions_activity_monitoring` | HQ Staff tick-box permissions, **append-only** HQ activity log, counts-only monitoring through one SECURITY DEFINER function (numbers and dates only).      |
| `20261129099000_hq_superadmin_reset`                | `hq_list_superadmins` and `hq_reset_superadmin`, SECURITY DEFINER, owned by `hospigo_security`; the HQ login gets no table access.                          |
| `20261202090000_tests_receipt_doc_type`             | New print document type TESTS_RECEIPT (enum value; existing templates untouched).                                                                           |

The three Step 9 migrations (`revoke_users_delete`, `bills_visit_index`, `doctor_fee_branch`) are already in `develop`.

## Risks

- **Size.** One large PR. Mitigation: the commit order follows the steps, each step has a decisions file with a self-review, and the full closing checks were run on the head commit.
- **Development database.** Migrations were edited in place on unpushed branches. A dev database that applied an earlier version of such a migration needs `npm run dev:reset` (the guard now says so). Production and CI start from zero and are not affected.
- **HQ web guard.** The web stale-tab branch check is skipped for HQ-looking tokens, read from the cookie without verifying it. It is not an authorization: the API verifies the signature and the permission. A browser test sends a hospital cookie edited to look like HQ and expects a refusal.
- **Reads vs writes.** The branch-header check applies to writes. Reads are scoped by the branch inside the signed token, not by the header.
- **Not clicked by a person yet.** The final manual round (Phase 2.1 to 2.4) is still open.
- **Performance (Phase 2.3 Part 2) is not part of this PR.** Plan: `docs/plans/phase-2-3-part2-performance.md`.

## Time-zone audit (last commit of this PR)

All places that build "today" or a day boundary were checked. The API uses the hospital zone everywhere. Two web places used the browser's zone (date picker "today" and date-of-birth limit, UHID preview) and now use one shared helper (`hospitalTodayIso`). Tests of web and API now run on UTC with a 20:00 UTC check. **Known limits:** the web uses one zone from `WEB_REPORT_TIME_ZONE`; HQ monitoring uses one platform zone `HQ_MONITOR_TIMEZONE` (default Asia/Kolkata), correct for India only. Fix when a hospital outside India is onboarded (needs a new migration for the HQ counts function).

## Migration rule from here on

A migration that is already pushed is never edited; every change becomes a NEW migration. (Unpushed local migrations of this branch were edited in place before the first push; after the first push that stops.)

## Checklist before merging

- [ ] Base is `develop` (not `main`); merge commit.
- [ ] Required check `ci` is green on the head commit (the `audit` job is not required).
- [ ] `git checkout -- apps/web/next-env.d.ts`, `npm run format:check` clean, `.env` not staged.
- [ ] Rakshith has run the manual round or accepts that it follows the merge.

## After the merge, run

```powershell
git checkout develop; git pull
npm ci                                          # the lockfile changed (security updates)
npm run prisma:migrate -w @hospigo/api          # the 11 new migrations (dev database)
npm run dev:reset                               # only if the API says migrations were edited after they were applied
npm run build -w @hospigo/api
npm run dev -w @hospigo/api                     # API, port 3000
npm run dev -w @hospigo/web                     # web, port 3001
```

Then, once, for the whole phase: `docs/guides/phase-2-2-testing.md` (manual checklist, `npm run e2e:fresh` and `npm run e2e` on the isolated stack, Newman for the collections 2.1 to 2.4).

## Decisions and details

`docs/decisions/decisions-9.md`, `decisions-2-1.md`, `decisions-2-2.md`, `decisions-2-3.md`, `decisions-2-4.md`; handoff `docs/handoff-phase2.md` (CURRENT STATE); tracker `docs/engineering-tracker.md`; setup on another laptop `docs/guides/new-laptop-setup.md`.
