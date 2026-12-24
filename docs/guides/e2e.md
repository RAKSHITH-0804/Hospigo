# Browser smoke tests (Playwright)

Added in Step 9. They open a real Chrome, sign in with the seeded **demo** users and click through the main OPD flow. They are **not** part of CI (they need running servers and a seeded database); run them locally.

## What they cover

| File                           | What                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `e2e/login.spec.ts`            | Reception, nurse, doctor and SuperAdmin sign in                                                                                                                                                                                                                                                                                                                                                               |
| `e2e/smoke.spec.ts`            | Register a patient; visit with cash payment (receipt with token); nurse records vitals; doctor writes a consultation and completes it; prescription print page opens; reception asks to cancel a visit and an Admin approves (the visit then shows cancelled); SuperAdmin switches branch and back                                                                                                            |
| `e2e/hq.spec.ts`               | HQ Admin, one new hospital per run (17 tests): home, onboarding in 3 steps, overview, branches (add, edit, switch off, last active refused, access code rule), modules and OPD off, starter masters twice, Super Admin one-time password, access-code sign-in in any letter case, switched-off branch, Template library, Print design and logo, Terminology, HQ Staff, Activity log, health and imports pages |
| `e2e/hq-staff.spec.ts`         | HQ Staff without ticks, a hospital person, the branch header, an edited cookie (6 tests, each with an HQ Admin control)                                                                                                                                                                                                                                                                                       |
| `e2e/step-2-4.spec.ts`         | Typed date of birth (dd-mm-yyyy and dd/mm/yyyy) and the patient Bills tab                                                                                                                                                                                                                                                                                                                                     |
| `e2e/hq-screens.spec.ts`       | Every HQ page at 1920, 1366x768 and 390 wide: no sideways scrolling; pictures in `e2e/.output/hq-screens/`                                                                                                                                                                                                                                                                                                    |
| `e2e/screens.spec.ts`          | Screenshots of the consultation page, the New visit page and the OPD queue at 1920, 1366x768 and 390 wide, plus an automatic "no sideways scrolling" check. Pictures go to `e2e/.output/screens/` (never committed)                                                                                                                                                                                           |
| `e2e/pharmacy-landing.spec.ts` | Pharmacy P1-0 (5 tests): a Pharmacist and a PharmacyAdmin land on the Pharmacy home, the landing page leaves no history entry (Back and Forward never show `/app/landing`, no loop), a receptionist lands on the dashboard without a Pharmacy menu entry, the Super Admin sees Pharmacy                                                                                                                       |

Not covered (manual checklist instead): printing designs, settings screens, Excel upload, refunds of tests, reports.

## How to run

You need: Google Chrome installed (the tests use it, no browser download), `SEED_STAFF_PASSWORD`, `SEED_SUPERADMIN_PASSWORD` and `SEED_BRANCH_ADMIN_PASSWORD` in `.env` (the demo passwords), and the demo data seeded (`NODE_ENV=development`, `npm run prisma:seed -w @hospigo/api`).

**Against your dev servers** (web `http://127.0.0.1:3001`, API 3000, after you migrated the dev database):

```powershell
npm run e2e
```

**Against an isolated stack** that never touches your dev servers or dev database (API 3100 and web 3101 on `hospigo_test`, built into its own folder `apps/web/.next-e2e`):

```powershell
npm run e2e:fresh   # rebuilds hospigo_test, seeds the test fixtures (prisma:seed-fixtures) and the Pharmacy logins of the browser tests; hospigo_test only
npm run build -w @hospigo/api
npm run e2e:stack          # leave it running in its own terminal
$env:E2E_BASE_URL="http://127.0.0.1:3101"; npm run e2e
```

(The seed needs `DATABASE_URL_OWNER` and `DATABASE_URL` to point at `hospigo_test`; the demo hospitals are marked as test hospitals, so `scripts/rebuild-hospigo-test.ts` can still rebuild that database.)

## Rules and traps

- The login route is rate limited (20 a minute per address). Each spec file signs each role in **once** and reuses that page. Running the whole suite many times within a minute can still hit the limit; wait a minute.
- Every test makes its own patient (unique name and phone), so the suite can be repeated.
- The HQ specs sign in as the seeded HQ Admin and HQ Staff (`SEED_INDIGO_PASSWORD` in `.env`) and onboard hospitals named `E2E_...`. At the end they mark those as test hospitals, because the Jest setup refuses to rebuild `hospigo_test` over a hospital that is not a test hospital.
- Running even ONE Jest spec rebuilds `hospigo_test` and removes the demo hospitals. Run `npm run e2e:fresh` and restart the stack (`npm run e2e:stack`) before the browser tests.
- The tests use demo users only. Never point them at a real hospital.
- `e2e/.output/` (failure pictures, traces, screenshots) is git-ignored. **A failure report can contain the demo password that was typed into the login form**; do not paste those files anywhere.
- If a flow becomes flaky, fix the locator or drop that flow and say so in the step's decisions file; do not add retries that hide a real bug.
- When a screen's words change on purpose, update the words in the spec (they are typed there on purpose).

## A second developer: own database and own ports

Add these to your own `.env` (or set them in the terminal) before `npm run e2e:fresh` and `npm run e2e:stack`:

```powershell
$env:HOSPIGO_TEST_DB="hospigo_test_<suffix>"
$env:E2E_API_PORT="3200"; $env:E2E_WEB_PORT="3201"
```

Run `node scripts/db/create-roles.mjs` once so your database exists, then use `$env:E2E_BASE_URL="http://127.0.0.1:3201"; npm run e2e`. Only `hospigo_test` and `hospigo_test_<suffix>` are accepted; the rebuild refuses any other name. With no variables set, nothing changes (3100, 3101, `hospigo_test`).

Name new browser specs `e2e/<module>-*.spec.ts`.

`e2e/radiology-smoke.spec.ts` (Radiology, 5 tests): each Radiology role lands on the Radiology home and sees only the menu items it can use; the admin-only Totals page opens for the Radiology Admin and sends the others away; the reception has Investigations and no Radiology menu; a Doctor has no Radiology menu. The three Radiology people (Rohan Mehta, Suresh Pillai, Anjali Nair at the fixture hospital) are made by `prisma:seed-browser-people` (part of `npm run e2e:fresh`), which also switches Radiology on there.
