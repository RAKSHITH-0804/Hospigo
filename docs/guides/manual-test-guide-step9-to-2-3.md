# Manual test guide: Step 9 to Phase 2.3 Part 1

For Rakshith. Hand-test in Chrome on Windows. Passwords live only in `.env`. This guide names the **env variable**, never a password value.

**Branch:** `feature/step-2-3-feedback` (Step 9 through 2.3 Part 1).  
**App URL:** `http://127.0.0.1:3001` (never `localhost`).  
**Terminal:** Git Bash at the repo root, unless a step says PowerShell.

**Sources:** `docs/guides/new-laptop-setup.md`, `dev-commands.md`, `demo-script.md`, `dev-accounts.md`, `manual-regression-checklist.md`, `phase-2-2-testing.md`, `e2e.md`; `docs/decisions/decisions-9.md`, `decisions-2-1.md`, `decisions-2-2.md`, `decisions-2-3.md`; `docs/CHANGELOG.md`, `docs/handoff-phase2.md`, `docs/exit-report-phase2.md`; `apps/api/src/database/showcase/showcase-data.ts`, `showcase.ts`, `showcase-library.ts`; `apps/web/src/config/settings-sections.ts`, `apps/web/src/app/app/**`, `apps/web/src/app/admin/**`; migrations `apps/api/prisma/migrations/` from `20261128` onward.

**Do not use (removed in 2.2a):** `demo:reset`, `demo:stack`, `showcase:dev`, `hospigo_demo`.

**How to use a row:** do the step, mark PASS or FAIL, note what you saw. On FAIL, paste the Part H template into chat.

---

## PART A - SETUP (numbered)

**What to do if this fails:** stop both servers, fix the error, run `npm run prisma:migrate -w @hospigo/api` if the API names a migration, then `npm run dev:reset` only if data is wrong (it wipes `hospigo`).

### A1. Tools already installed

| Check              | How                                       | Expected                                  |
| ------------------ | ----------------------------------------- | ----------------------------------------- |
| Node 22            | Git Bash: `node -v`                       | Starts with `v22` (`new-laptop-setup.md`) |
| PostgreSQL 16      | Services / pgAdmin                        | Running                                   |
| Memurai (Redis)    | Git Bash: `memurai-cli -h 127.0.0.1 ping` | `PONG` (`dev-commands.md` section 2)      |
| Chrome             | Start menu                                | Opens                                     |
| Mailpit (optional) | PowerShell (see A9)                       | Only for password-reset emails            |

### A2. Code and branch (Git Bash)

```bash
cd "/d/Indigo/Hospigo Code"
git checkout feature/step-2-3-feedback
git log --oneline -3
npm install
```

**You should see:** recent commits on this branch; `npm install` finishes.  
**Check:** `git status -sb` shows `feature/step-2-3-feedback`.

### A3. Create `.env` (Git Bash)

```bash
cp .env.example .env
```

Edit `.env`. Replace every `CHANGE_ME`. Set at least:

| Env name                                                                                            | Purpose                                                                 |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `POSTGRES_SUPERUSER_URL`                                                                            | Postgres superuser URL                                                  |
| `HOSPIGO_OWNER_PASSWORD`, `HOSPIGO_APP_PASSWORD`, `HOSPIGO_HQ_PASSWORD`, `HOSPIGO_PATIENT_PASSWORD` | Same values in matching `DATABASE_URL...` lines                         |
| JWT secrets (`JWT_HOSPITAL_ACCESS_SECRET`, `JWT_HQ_ACCESS_SECRET`, ...)                             | Long random strings                                                     |
| `STORAGE_ROOT_PATH`                                                                                 | Absolute folder that exists (example `C:\hospigo-storage`)              |
| `SEED_SUPERADMIN_PASSWORD`                                                                          | Super Admin demo password                                               |
| `SEED_BRANCH_ADMIN_PASSWORD`                                                                        | Admin demo password                                                     |
| `SEED_STAFF_PASSWORD`                                                                               | Reception / Nurse / Doctor demo password                                |
| `SEED_INDIGO_PASSWORD`                                                                              | HQ Admin / HQ Staff (else showcase falls back to `SEED_STAFF_PASSWORD`) |

Seed passwords need **10+ characters with letters and digits** (`new-laptop-setup.md` section 3).

If the README asks for web env, create `apps/web/.env.local` with:

```bash
API_INTERNAL_URL=http://127.0.0.1:3000
```

**Never commit `.env`. Never paste passwords into chat.**

### A4. Create roles and databases (Git Bash)

```bash
node scripts/db/create-roles.mjs
```

**You should see:** script finishes; databases `hospigo` and `hospigo_test` exist.

### A5. Migrate `hospigo` (Git Bash)

```bash
npm run prisma:migrate -w @hospigo/api
```

**You should see:** migrations apply, or `No pending migrations to apply`.

### A6. Rebuild demo data - CURRENT command (Git Bash)

**Stop** any API/web servers first.

```bash
npm run dev:reset
```

**You should see:** several minutes; ends without error.  
**Does:** drops/recreates `hospigo`, migrates, reference seed + showcase seed. Only Nandavana + Sagarika + HQ Admin/Staff. Does not touch `hospigo_test` (`dev-commands.md`, `decisions-2-2.md`).

### A7. Optional: test database (Git Bash)

```bash
npm run e2e:fresh
```

Rebuilds `hospigo_test` for Jest/Newman/e2e. **Do not** hand-demo on it (`demo-script.md`).

### A8. Start API and web (two Git Bash terminals)

```bash
npm run dev -w @hospigo/api
```

Port **3000**. If it refuses and names migrations, run A5.

```bash
npm run dev -w @hospigo/web
```

Port **3001**. Open `http://127.0.0.1:3001`.

```bash
curl http://127.0.0.1:3000/health
```

### A9. Mailpit (PowerShell) - reset-link tests only

Example from `dev-commands.md` (use your Mailpit folder):

```powershell
.\mailpit.exe --listen 127.0.0.1:8025 --smtp 127.0.0.1:1025
```

Inbox: `http://127.0.0.1:8025`

### A10. Ten likely errors and fixes

| #   | Symptom                               | Fix                                                                                                    |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1   | API refuses; names missing migrations | `npm run prisma:migrate -w @hospigo/api` then restart                                                  |
| 2   | Port 3000 or 3001 in use              | `dev-commands.md` section 10: `netstat -ano \| grep ":3000"` then `taskkill //PID <n> //F` in Git Bash |
| 3   | Login fails; missing seed passwords   | Check all `SEED_*_PASSWORD` in `.env`; re-run `npm run dev:reset`                                      |
| 4   | Using `localhost`                     | Use `http://127.0.0.1:3001`                                                                            |
| 5   | Reset email never arrives             | Start Mailpit (A9); SMTP `127.0.0.1:1025`                                                              |
| 6   | Too many login tries                  | Wait one minute (~20/minute)                                                                           |
| 7   | Redis / Memurai down                  | `memurai-cli -h 127.0.0.1 ping` then start Memurai                                                     |
| 8   | Blank dashboard or 502                | Restart API; migrate if behind                                                                         |
| 9   | Wrong or missing hospitals            | Stop servers; `npm run dev:reset`                                                                      |
| 10  | Stuck on Rendering...                 | Dev compile; wait, or use production build (`dev-commands.md` section 9)                               |

---

## PART B - ACCOUNTS TABLE

After `npm run dev:reset`. Emails from `demo-script.md` + `showcase.ts` (`name@${slug}.example.org`). Passwords = env vars only.

| Hospital  | Access code          | Role                 | Email                                   | Password env                                        | First page | Proof role is right                                                                              |
| --------- | -------------------- | -------------------- | --------------------------------------- | --------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------ |
| (HQ)      | _(leave blank)_      | HQ Admin             | `hq.admin@indigo.example.org`           | `SEED_INDIGO_PASSWORD` (else `SEED_STAFF_PASSWORD`) | `/admin`   | Sees **2** hospitals; **no Enter**; menu has Onboard, HQ Staff, Activity                         |
| (HQ)      | _(leave blank)_      | HQ Staff             | `hq.staff@indigo.example.org`           | same as HQ Admin                                    | `/admin`   | No Onboard / HQ Staff / Activity; no access codes; seed ticks `hq.hospitals.view` + `hq.monitor` |
| Nandavana | `nandavana-hubballi` | Super Admin          | `ramesh.kulkarni@nandavana.example.org` | `SEED_SUPERADMIN_PASSWORD`                          | `/app`     | Greeting; Administration + Settings                                                              |
| Nandavana | `nandavana-hubballi` | Admin (two branches) | `shobha.patil@nandavana.example.org`    | `SEED_BRANCH_ADMIN_PASSWORD`                        | `/app`     | Branch switcher + All my branches (seed: both branches)                                          |
| Nandavana | `nandavana-hubballi` | Receptionist         | `anitha.gowda@nandavana.example.org`    | `SEED_STAFF_PASSWORD`                               | `/app`     | Patients + OPD; no Settings                                                                      |
| Nandavana | `nandavana-hubballi` | Nurse                | `kavitha.nayak@nandavana.example.org`   | `SEED_STAFF_PASSWORD`                               | `/app`     | Queue + vitals; no money blocks                                                                  |
| Nandavana | `nandavana-hubballi` | Doctor               | `vinayak.hegde@nandavana.example.org`   | `SEED_STAFF_PASSWORD`                               | `/app`     | Own patients only; consult                                                                       |
| Nandavana | `nandavana-dharwad`  | (when allowed)       | same emails if assigned                 | matching `SEED_*`                                   | `/app`     | Branch is Dharwad Clinic                                                                         |
| Sagarika  | `sagarika-mangaluru` | Super Admin          | `lakshmi.prabhu@sagarika.example.org`   | `SEED_SUPERADMIN_PASSWORD`                          | `/app`     | Other hospital only                                                                              |
| Sagarika  | `sagarika-mangaluru` | Admin                | `joseph.d.souza@sagarika.example.org`   | `SEED_BRANCH_ADMIN_PASSWORD`                        | `/app`     | Sagarika only                                                                                    |

**One-branch Admin:** not a separate seed login. As Super Admin: Administration -> Staff -> tick **only one** branch. That Admin then has no switcher and no All my branches.

**Note:** Checklist A-E still lists `demo-north-*` emails. Those are for `hospigo_test` / old seed. After `dev:reset` on `hospigo`, use this table.

**What to do if this fails:** check `.env` seed vars -> `npm run dev:reset` -> blank access code only for HQ.

---

## PART C - TWO PATHS

**What to do if this fails:** note the ID, fill Part H. Stop the round if Money / Security / Privacy failed.

### C1. Smoke path (~30 minutes) - 15 checks

| Order | ID     | Role         | Path / URL                     | What to do                              | Expected                                      | Feature            |
| ----- | ------ | ------------ | ------------------------------ | --------------------------------------- | --------------------------------------------- | ------------------ |
| 1     | SMK-01 | HQ Admin     | Login blank -> `/admin`        | Sign in `hq.admin@...`                  | HQ home; Hospitals 2; no Enter                | 2.2a               |
| 2     | SMK-02 | HQ Admin     | `/app`                         | Type `/app`                             | Sent away                                     | 2.2a Privacy       |
| 3     | SMK-03 | HQ Admin     | Hospital Print tab             | Set Receipt **Set as active**           | Success                                       | 2.2b design        |
| 4     | SMK-04 | HQ Staff     | Login `hq.staff@...`           | Check menu                              | No Onboard / HQ Staff / Activity              | 2.2b ticks         |
| 5     | SMK-05 | Super Admin  | `/app`                         | Open dashboard                          | Greeting, KPIs, Attention required            | 2.1d / 2.2c        |
| 6     | SMK-06 | Super Admin  | `/app`                         | **All my branches**                     | Combined numbers                              | 2.2b               |
| 7     | SMK-07 | Receptionist | `/app/patients/new`            | Register (DOB), New visit, pay          | Token + receipt                               | Journey            |
| 8     | SMK-08 | Nurse        | `/app/opd` vitals              | Save vitals                             | Values kept                                   | 2.3                |
| 9     | SMK-09 | Doctor       | consult                        | Complete; print Rx + report             | Prints open                                   | 2.1a               |
| 10    | SMK-10 | Nurse        | completed vitals               | **Vitals (view)**                       | Locked; no Save                               | 2.3                |
| 11    | SMK-11 | Receptionist | `/app/opd` completed           | Print prescription + patient report     | Both open                                     | 2.3 clinical print |
| 12    | SMK-12 | Admin        | `/app/opd/refunds`             | Approve or reject one                   | Count changes                                 | 2.1c               |
| 13    | SMK-13 | Admin        | completed consult              | **Change this completed note** + reason | Amended                                       | 2.1b               |
| 14    | SMK-14 | Super Admin  | Print designs                  | **View** then Use this design           | Sample window                                 | 2.3                |
| 15    | SMK-15 | Any          | F12 console; 1920 / 1366 / 390 | Check layout                            | No sideways scroll; no red / hydration errors | 2.2c               |

### C2. Full path - estimated minutes

| Role                             | Est. minutes | IDs                  |
| -------------------------------- | ------------ | -------------------- |
| HQ Admin                         | 25-35        | HQA-*                |
| HQ Staff                         | 10-15        | HQS-*                |
| Super Admin                      | 45-60        | SA-*                 |
| Admin (two branches)             | 25-35        | AD-*                 |
| Admin (one branch)               | 10-15        | AD1-*                |
| Receptionist                     | 30-40        | RC-*                 |
| Nurse                            | 15-20        | NU-*                 |
| Doctor                           | 20-30        | DR-*                 |
| E2E journey                      | 25-35        | E2E-*                |
| Money / Print / Visual / pgAdmin | 30-40        | MON / PRT / VIS / PG |

**Full path total:** about **3.5-5 hours**. Smoke: **~30 minutes**.

Table columns below: **ID | Step | Menu path or URL | What to type or click | Expected | PASS/FAIL | Notes | Feature | If fails =**  
**If fails =** one of: Money | Security | Privacy | Look | Wording.

---

## PART C - FULL TESTS BY ROLE

### HQ Admin (HQA)

Login: blank access code / `hq.admin@indigo.example.org` / `SEED_INDIGO_PASSWORD`

| ID     | Step | Menu path or URL     | What to type or click                                             | Expected                                       | PASS/FAIL | Notes                  | Feature       | If fails = |
| ------ | ---- | -------------------- | ----------------------------------------------------------------- | ---------------------------------------------- | --------- | ---------------------- | ------------- | ---------- |
| HQA-01 | 1    | Login                | Blank code; HQ Admin email; Indigo password                       | `/admin` HQ home                               | [ ]       |                        | 2.2a          | Security   |
| HQA-02 | 2    | `/admin`             | Read cards + table                                                | Hospitals 2; HQ Staff; health; visits/activity | [ ]       | checklist M1           | 2.2b/c        | Look       |
| HQA-03 | 3    | `/admin`             | Hunt Enter hospital                                               | No Enter                                       | [ ]       |                        | 2.2a          | Privacy    |
| HQA-04 | 4    | Address bar `/app`   | Open                                                              | Redirected away                                | [ ]       |                        | 2.2a          | Privacy    |
| HQA-05 | 5    | Open Nandavana       | Tabs Overview, Branches, Modules, Print, Terminology, Super Admin | Counts only; no patient names                  | [ ]       |                        | 2.2b          | Privacy    |
| HQA-06 | 6    | Branches tab         | Read codes                                                        | Access codes visible to HQ Admin               | [ ]       |                        | 2.2b          | Security   |
| HQA-07 | 7    | Print tab            | Pick Receipt -> **Set as active**                                 | Success                                        | [ ]       |                        | 2.2b          | Look       |
| HQA-08 | 8    | `/admin/library/:id` | Edit sample -> Save                                               | Saved                                          | [ ]       |                        | 2.2b designer | Look       |
| HQA-09 | 9    | Super Admin tab      | **New one-time password**                                         | Shown once                                     | [ ]       | Do not paste into chat | 2.2b          | Security   |
| HQA-10 | 10   | `/admin/employees`   | Add HQ Staff; tick view+counts; tick hospitals                    | Password once; listed                          | [ ]       |                        | 2.2b          | Security   |
| HQA-11 | 11   | `/admin/activity`    | Open                                                              | Rows with your name                            | [ ]       | Admin only             | 2.2b          | Privacy    |
| HQA-12 | 12   | `/admin/onboard`     | 3-step onboard (`Manual Test Hospital`)                           | One-time Super Admin password; appears in list | [ ]       |                        | 2.1e/2.2b     | Security   |
| HQA-13 | 13   | `/admin/library`     | Add samples; assign to Sagarika                                   | Assignable                                     | [ ]       | demo-script            | 2.1f          | Look       |
| HQA-14 | 14   | `/admin/terminology` | Set one plain word for Nandavana                                  | Saves                                          | [ ]       | no `<>`                | 2.1f          | Wording    |
| HQA-N1 | N1   | `/app`               | Open as HQ                                                        | Refused                                        | [ ]       |                        | 2.2a          | Privacy    |
| HQA-N2 | N2   | Terminology          | Type `<b>hi</b>`                                                  | Refused                                        | [ ]       |                        | 2.1f          | Security   |

### HQ Staff (HQS)

Login: blank / `hq.staff@indigo.example.org` / same Indigo env

| ID     | Step | Menu path or URL                      | What to type or click                | Expected                               | PASS/FAIL | Notes                        | Feature | If fails = |
| ------ | ---- | ------------------------------------- | ------------------------------------ | -------------------------------------- | --------- | ---------------------------- | ------- | ---------- |
| HQS-01 | 1    | Login                                 | HQ Staff                             | `/admin`                               | [ ]       |                              | 2.2a    | Security   |
| HQS-02 | 2    | Menu                                  | Look for Onboard, HQ Staff, Activity | Missing                                | [ ]       | M7                           | 2.2b    | Security   |
| HQS-03 | 3    | Hospitals                             | Count; look for access codes         | Assigned only; no codes                | [ ]       | seed both showcase hospitals | 2.2b    | Privacy    |
| HQS-04 | 4    | Hospital Super Admin / Print          | Try reset / Set active               | No reset; Print disabled without ticks | [ ]       | view+monitor only            | 2.2b    | Security   |
| HQS-N1 | N1   | `/admin/onboard` or `/admin/activity` | Open                                 | Refused / not in menu                  | [ ]       |                              | 2.2b    | Security   |
| HQS-N2 | N2   | `/app`                                | Open                                 | Not hospital session                   | [ ]       |                              | 2.2a    | Privacy    |

### Super Admin Nandavana (SA)

Login: `nandavana-hubballi` / `ramesh.kulkarni@nandavana.example.org` / `SEED_SUPERADMIN_PASSWORD`

| ID    | Step | Menu path or URL              | What to type or click                                        | Expected                                           | PASS/FAIL | Notes                      | Feature   | If fails = |
| ----- | ---- | ----------------------------- | ------------------------------------------------------------ | -------------------------------------------------- | --------- | -------------------------- | --------- | ---------- |
| SA-01 | 1    | `/app`                        | Read dashboard                                               | Greeting; KPIs; Attention; charts; no module tiles | [ ]       | M8 N12                     | 2.2c/2.3  | Look       |
| SA-02 | 2    | `/app`                        | All my branches then back                                    | Combined then single                               | [ ]       |                            | 2.2b      | Security   |
| SA-03 | 3    | Dashboard blocks              | Click Visits / Waiting / Collected / Requests                | Matching screens                                   | [ ]       |                            | 2.3       | Look       |
| SA-04 | 4    | Charts                        | Click day / mode / doctor                                    | Report filtered                                    | [ ]       | needs reports.read         | 2.3       | Look       |
| SA-05 | 5    | Bell / OPD badge              | Wait ~20s                                                    | Pending count when requests exist                  | [ ]       |                            | 2.1c      | Look       |
| SA-06 | 6    | `/app/opd`                    | Wait time column                                             | Shows                                              | [ ]       |                            | 2.2c      | Look       |
| SA-07 | 7    | `/app/opd?branch=ALL`         | All my branches                                              | Branch under patients                              | [ ]       |                            | 2.2b      | Security   |
| SA-08 | 8    | `/app/opd/refunds?branch=ALL` | Approve other assigned branch (not own request)              | Succeeds in that branch                            | [ ]       | hand-test                  | 2.2b      | Money      |
| SA-09 | 9    | Settings                      | Hunt Indigo access                                           | Gone                                               | [ ]       |                            | 2.2a      | Privacy    |
| SA-10 | 10   | `/app/administration/staff`   | Admin Works in; tick both branches                           | Saved                                              | [ ]       |                            | 2.2b      | Security   |
| SA-11 | 11   | Print library / designs       | View then Use this design                                    | Sample; active                                     | [ ]       |                            | 2.3       | Look       |
| SA-12 | 12   | Receipt after re-choose       | Check layout                                                 | No mid Payment Cash line; Billed by present        | [ ]       | re-choose or dev:reset     | 2.3       | Look       |
| SA-13 | 13   | Completed consult             | Change this completed note; reason                           | Amended + history                                  | [ ]       | not addendum               | 2.1b/f    | Security   |
| SA-14 | 14   | Administration Staff          | Send password reset (not self)                               | Mailpit mail                                       | [ ]       | Mailpit on                 | 2.3       | Security   |
| SA-15 | 15   | Administration badge          | Leave pending number                                         | Badge when pending                                 | [ ]       |                            | 2.3       | Look       |
| SA-16 | 16   | `/app/administration/doctors` | Approve leave                                                | Approved; in Availability                          | [ ]       | 8c                         | 8c leave  | Security   |
| SA-17 | 17   | `/app/settings/prices`        | Separate follow-up fee                                       | Saves; old bills unchanged                         | [ ]       |                            | 8c/9      | Money      |
| SA-18 | 18   | Prices Hubballi               | Set fee this branch only = 700 for Hegde                     | Shows This branch 700                              | [ ]       | Step 9                     | 9         | Money      |
| SA-19 | 19   | Reception Hubballi vs Dharwad | New visit Hegde                                              | Hubballi 700; Dharwad hospital-wide 500            | [ ]       |                            | 9         | Money      |
| SA-20 | 20   | `/app/settings/upload-lists`  | Doctor fees Excel: HUBBALLI / blank / bad                    | Branch OK; blank hospital-wide; bad exception      | [ ]       | go-live historically open  | 8b/9      | Money      |
| SA-21 | 21   | `/app/settings/payment-modes` | Add mode with reference; deactivate non-Cash                 | Appears at pay; Cash protected                     | [ ]       |                            | 8c        | Money      |
| SA-22 | 22   | `/app/settings/vitals-fields` | Add; reorder; deactivate                                     | Nurse sees order                                   | [ ]       |                            | 8c        | Look       |
| SA-23 | 23   | `/app/settings/bill-numbers`  | Change format; raise start                                   | Next bill new look; lower refused                  | [ ]       | hospital-wide              | 8c        | Money      |
| SA-24 | 24   | `/app/settings/print-values`  | Add helpline; try `<b>`                                      | Saves; markup refused                              | [ ]       |                            | 8c        | Security   |
| SA-25 | 25   | `/app/settings/printing`      | Hospital vs branch template                                  | Branch override works                              | [ ]       |                            | 8c        | Look       |
| SA-26 | 26   | `/app/settings/opd-rules`     | Default paper A5; card auto off                              | Saves                                              | [ ]       |                            | 2.1a      | Look       |
| SA-27 | 27   | `/app/opd/reports`            | Today; CSV/Excel/Print                                       | Totals match; ledger matches                       | [ ]       | Reports select can use ALL | 7         | Money      |
| SA-28 | 28   | Sagarika login                | `sagarika-mangaluru` / `lakshmi.prabhu@sagarika.example.org` | No Nandavana data                                  | [ ]       |                            | Isolation | Privacy    |
| SA-N1 | N1   | Own refund approve            | Approve own request                                          | Refused                                            | [ ]       |                            | Security  |
| SA-N2 | N2   | Two tabs same leave/refund    | Decide twice                                                 | Second: already decided                            | [ ]       |                            | Security  |
| SA-N3 | N3   | Reset own password via Staff  | Click                                                        | Refused                                            | [ ]       |                            | Security  |
| SA-N4 | N4   | Tax on then new visit         | Enable tax in rules                                          | Create refused (TAX_NOT_SUPPORTED)                 | [ ]       | api-opd                    | Money     |

### Admin two branches (AD)

Login: `shobha.patil@nandavana.example.org` / `SEED_BRANCH_ADMIN_PASSWORD`

| ID    | Step | Menu path or URL             | What to type or click                                | Expected                                                                                  | PASS/FAIL | Notes            | Feature  | If fails = |
| ----- | ---- | ---------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------- | ---------------- | -------- | ---------- |
| AD-01 | 1    | `/app`                       | Switcher + All my branches                           | Both present                                                                              | [ ]       |                  | 2.2b     | Security   |
| AD-02 | 2    | `/app/opd/refunds`           | Reject one                                           | Count drops                                                                               | [ ]       |                  | 2.1c     | Money      |
| AD-03 | 3    | Completed consult            | Amend + reason                                       | Amended                                                                                   | [ ]       |                  | 2.1b     | Security   |
| AD-04 | 4    | Side menu                    | Administration; Settings without Staff/Roles/Doctors | Present                                                                                   | [ ]       |                  | 2.3      | Wording    |
| AD-05 | 5    | `/app/settings/staff`        | Open                                                 | Opens Administration staff                                                                | [ ]       |                  | 2.3      | Look       |
| AD-06 | 6    | Reset Super Admin            | Send reset                                           | Not found / refused                                                                       | [ ]       |                  | 2.3      | Security   |
| AD-07 | 7    | Reset self                   | Click                                                | Refused                                                                                   | [ ]       |                  | 2.3      | Security   |
| AD-08 | 8    | Reset own-branch staff       | Click                                                | Mailpit mail                                                                              | [ ]       |                  | 2.3      | Security   |
| AD-09 | 9    | Change email then reset <1h  | Click                                                | Refused one hour                                                                          | [ ]       |                  | 2.3      | Security   |
| AD-10 | 10   | Patient open                 | Quick view                                           | Initials + summary                                                                        | [ ]       |                  | 2.3      | Look       |
| AD-11 | 11   | `/app/settings/prices`       | Branch fee note                                      | This branch / hospital-wide; Set fee for this branch (no whole-hospital for Branch Admin) | [ ]       | checklist D8     | 9        | Money      |
| AD-12 | 12   | `/app/settings/bill-numbers` | Open                                                 | Hidden or 403                                                                             | [ ]       | hospitalWideOnly | 8c       | Security   |
| AD-13 | 13   | Refunds branch=ALL           | Approve other assigned branch                        | OK                                                                                        | [ ]       |                  | 2.2b     | Money      |
| AD-N1 | N1   | Unassigned branch URL        | Open                                                 | Empty / refused                                                                           | [ ]       |                  | Privacy  |
| AD-N2 | N2   | Create roles if forbidden    | Try                                                  | Calm refuse (deferred in exit report)                                                     | [ ]       |                  | Security |
| AD-N3 | N3   | Second approve same refund   | Try                                                  | Already decided                                                                           | [ ]       |                  | Money    |

### Admin one branch (AD1)

Prepare: Super Admin ticks **only Hubballi** for an Admin, then sign in as that Admin.

| ID     | Step | Menu path or URL      | What to type or click | Expected         | PASS/FAIL | Notes   | Feature | If fails = |
| ------ | ---- | --------------------- | --------------------- | ---------------- | --------- | ------- | ------- | ---------- |
| AD1-01 | 1    | `/app`                | Look for switcher     | Absent           | [ ]       | M11     | 2.2b    | Security   |
| AD1-02 | 2    | `/app`                | All my branches       | Absent           | [ ]       |         | 2.2b    | Security   |
| AD1-03 | 3    | `/app/opd?branch=ALL` | Open                  | 403 / refused    | [ ]       |         | 2.2b    | Security   |
| AD1-04 | 4    | Super Admin           | Restore two branches  | Switcher returns | [ ]       | cleanup | -       | -          |

### Receptionist (RC)

Login: `anitha.gowda@nandavana.example.org` / `SEED_STAFF_PASSWORD`

| ID    | Step | Menu path or URL                   | What to type or click                                        | Expected                                                           | PASS/FAIL | Notes         | Feature  | If fails = |
| ----- | ---- | ---------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------ | --------- | ------------- | -------- | ---------- |
| RC-01 | 1    | Menu                               | Check items                                                  | Patients, OPD; no Settings                                         | [ ]       |               | Roles    | Security   |
| RC-02 | 2    | `/app/patients/new`                | DOB mode; year 1962; `Test Patient One`; mobile `9876500001` | Saved; UHID                                                        | [ ]       |               | 2.3      | Look       |
| RC-03 | 3    | `/app/patients/new`                | Age mode; years 45; `Test Patient Two`; `9876500002`         | Saved                                                              | [ ]       |               | 2.3      | Look       |
| RC-04 | 4    | New visit                          | Hegde; Symptoms `Cold cough 2 days`                          | Preview reg 100 + consult 500 = **600**                            | [ ]       | showcase fees | Money    |
| RC-05 | 5    | Pay                                | Cash 300 + UPI 300 ref `UPI-TEST-001`                        | One receipt; paid                                                  | [ ]       |               | Split    | Money      |
| RC-06 | 6    | Receipt                            | Print                                                        | A5; Sl No; receptionist name; after design: no mid line; Billed by | [ ]       |               | 2.3      | Look       |
| RC-07 | 7    | `/app/patients/:id/card`           | Open                                                         | Label card                                                         | [ ]       |               | 2.1a     | Look       |
| RC-08 | 8    | Login password                     | Eye button                                                   | Show/hide                                                          | [ ]       |               | 2.1a     | Look       |
| RC-09 | 9    | Queue Cancel waiting               | Reason -> Send request                                       | Stays waiting until approve                                        | [ ]       |               | Refunds  | Money      |
| RC-10 | 10   | Completed row                      | Print Rx + report                                            | Both open; incomplete: no buttons                                  | [ ]       |               | 2.3      | Security   |
| RC-11 | 11   | `/app/opd/tests`                   | Bill CBC after order                                         | Bill 300                                                           | [ ]       |               | Tests    | Money      |
| RC-12 | 12   | `/app/settings/prices`             | Open                                                         | Refused                                                            | [ ]       |               | Security | Security   |
| RC-N1 | N1   | UPI no reference                   | Pay                                                          | Refused                                                            | [ ]       |               | Money    |
| RC-N2 | N2   | Pay != total                       | Pay                                                          | Sum mismatch refuse                                                | [ ]       |               | Money    |
| RC-N3 | N3   | Refund > paid                      | Request                                                      | Refused                                                            | [ ]       |               | Money    |
| RC-N4 | N4   | Edit symptoms after doctor started | Save                                                         | Refused                                                            | [ ]       |               | Security |

### Nurse (NU)

Login: `kavitha.nayak@nandavana.example.org` / `SEED_STAFF_PASSWORD`

| ID    | Step | Menu path or URL         | What to type or click        | Expected                              | PASS/FAIL | Notes | Feature   | If fails = |
| ----- | ---- | ------------------------ | ---------------------------- | ------------------------------------- | --------- | ----- | --------- | ---------- |
| NU-01 | 1    | `/app/opd` vitals        | Open waiting                 | Fields in Admin order                 | [ ]       |       | 8c/2.3    | Look       |
| NU-02 | 2    | Vitals                   | Pulse 72 then 80 with reason | Saved values show                     | [ ]       |       | 2.3       | Look       |
| NU-03 | 3    | Pulse 200                | Type                         | Outside usual range warning; can Save | [ ]       |       | 8c        | Look       |
| NU-04 | 4    | Completed                | Vitals (view)                | Locked; no Save                       | [ ]       |       | 2.3       | Security   |
| NU-05 | 5    | Completed prints         | Print Rx + report            | Open                                  | [ ]       |       | 2.3       | Security   |
| NU-06 | 6    | Dashboard                | Money cards                  | Absent                                | [ ]       |       | Dashboard | Privacy    |
| NU-N1 | N1   | Save vitals on COMPLETED | Save                         | Refused                               | [ ]       |       | Security  |
| NU-N2 | N2   | Settings / bill          | Open                         | Refused                               | [ ]       |       | Security  |

### Doctor (DR)

Login: `vinayak.hegde@nandavana.example.org` / `SEED_STAFF_PASSWORD`

| ID    | Step | Menu path or URL      | What to type or click         | Expected              | PASS/FAIL | Notes                             | Feature  | If fails = |
| ----- | ---- | --------------------- | ----------------------------- | --------------------- | --------- | --------------------------------- | -------- | ---------- |
| DR-01 | 1    | `/app/opd`            | Queue                         | Own patients only     | [ ]       |                                   | Roles    | Security   |
| DR-02 | 2    | Consult               | Note; Rx; order CBC; Complete | COMPLETED             | [ ]       |                                   | Clinical | Look       |
| DR-03 | 3    | Prints                | Rx + patient report           | Rx slim; report full  | [ ]       |                                   | 2.1a     | Look       |
| DR-04 | 4    | Vitals after Complete | Open                          | Locked                | [ ]       |                                   | 2.3      | Security   |
| DR-05 | 5    | Other doctor patient  | Show the history              | Read-only; logged     | [ ]       |                                   | 2.1b     | Privacy    |
| DR-06 | 6    | `/app/profile`        | My leave tomorrow             | Waiting for Admin     | [ ]       |                                   | 8c       | Look       |
| DR-07 | 7    | Overlapping leave     | Ask again                     | Calm overlap message  | [ ]       |                                   | 8c       | Look       |
| DR-N1 | N1   | Edit after Complete   | Edit note                     | Cannot (Admin amends) | [ ]       | checklist C3 addendum is outdated | Security |
| DR-N2 | N2   | `/app/settings`       | Open                          | Refused               | [ ]       |                                   | Security |
| DR-N3 | N3   | 6th leave ask         | Ask                           | Sixth refused         | [ ]       |                                   | Look     |

---

## PART D - END-TO-END PATIENT JOURNEY

**What to do if this fails:** stop at the ID; do not continue money steps; fill Part H.

Worked money (Nandavana Hubballi, showcase seed):

| Line                                | Amount (INR) | Source                      |
| ----------------------------------- | ------------ | --------------------------- |
| Registration (first time)           | 100          | `amountPaise: 10000` on REG |
| Consultation NEW - Dr Vinayak Hegde | 500          | `newFee: 500`               |
| **First-visit total**               | **600**      | 100 + 500                   |
| Split Cash                          | 300          | You type                    |
| Split UPI ref `UPI-JOURNEY-1`       | 300          | You type                    |
| Test CBC                            | 300          | TESTS CBC price 300         |
| Tax / GST                           | 0            | Tax off; tax on refused     |

Patient: `Journey Mira Rao`, mobile `9876512345`, DOB `15 Mar 1990` (or Age years `36`).

| ID     | Step | Login switch | Menu path or URL     | What to type or click                              | Expected                                            | PASS/FAIL | Feature | If fails = |
| ------ | ---- | ------------ | -------------------- | -------------------------------------------------- | --------------------------------------------------- | --------- | ------- | ---------- |
| E2E-01 | 1    | Receptionist | `/app/patients/new`  | Register by Date of birth                          | Saved; UHID                                         | [ ]       | 2.3     | Look       |
| E2E-02 | 2    | Receptionist | `/app/patients/new`  | Optional second by Age                             | Saved                                               | [ ]       | 2.3     | Look       |
| E2E-03 | 3    | Receptionist | New visit            | Hegde; Symptoms `Fever 3 days`; preview 600        | Matches                                             | [ ]       | Billing | Money      |
| E2E-04 | 4    | Receptionist | Pay                  | Cash 300 + UPI 300                                 | One receipt; token                                  | [ ]       | Split   | Money      |
| E2E-05 | 5    | Receptionist | Receipt              | Print                                              | Paid 600; receptionist name; Billed by after design | [ ]       | 2.3     | Look       |
| E2E-06 | 6    | Nurse        | Vitals               | Pulse 78; BP 120/80; Save                          | Saved                                               | [ ]       | Vitals  | Look       |
| E2E-07 | 7    | Doctor       | Consult              | Note; Rx; order CBC; Complete                      | COMPLETED                                           | [ ]       | Consult | Look       |
| E2E-08 | 8    | Doctor       | Print prescription   | Print                                              | Slim Rx                                             | [ ]       | 2.1a    | Look       |
| E2E-09 | 9    | Doctor       | Print patient report | Print                                              | Full report                                         | [ ]       | 2.1a    | Look       |
| E2E-10 | 10   | Receptionist | `/app/opd/tests`     | Bill CBC Cash 300                                  | Test bill                                           | [ ]       | Tests   | Money      |
| E2E-11 | 11   | Receptionist | Bill / refund        | Request refund                                     | Pending; money not yet returned                     | [ ]       | Refunds | Money      |
| E2E-12 | 12   | Admin        | `/app/opd/refunds`   | Approve (not requester)                            | Money returns                                       | [ ]       | 2.1c    | Money      |
| E2E-13 | 13   | Admin        | Consult              | Amend; reason `Dose clarified after pharmacy call` | Amended                                             | [ ]       | 2.1b    | Security   |
| E2E-14 | 14   | Doctor       | Patient history      | Show the history                                   | Read-only incl. amended                             | [ ]       | 2.1b    | Privacy    |
| E2E-15 | 15   | Super Admin  | `/app/opd/reports`   | Today                                              | Net = payments - refunds                            | [ ]       | Reports | Money      |

Optional: after SA-18 branch fee 700, new patient + Hegde at Hubballi => consult 700 (+100 reg if first) = **800**.

---

## PART E - MONEY AND NUMBER CHECKS

**What to do if this fails:** Money severity; capture bill numbers + screenshots.

| ID     | Step | Role         | Path                         | What to do             | Expected                                | PASS/FAIL | Feature  | If fails = |
| ------ | ---- | ------------ | ---------------------------- | ---------------------- | --------------------------------------- | --------- | -------- | ---------- |
| MON-01 | 1    | Super Admin  | `/app/settings/bill-numbers` | Note formats           | Match checklist E10                     | [ ]       | 8c       | Money      |
| MON-02 | 2    | Receptionist | Paid visit                   | Bill + receipt numbers | Format; one receipt per pay incl. split | [ ]       | 8c       | Money      |
| MON-03 | 3    | Admin        | Approve refund               | Refund number          | Advances; bill not deleted              | [ ]       | Refunds  | Money      |
| MON-04 | 4    | Super Admin  | Branch fee 700 vs 500        | Hubballi vs Dharwad    | 700 vs 500 for Hegde                    | [ ]       | Step 9   | Money      |
| MON-05 | 5    | Super Admin  | Tax off / on                 | Bills / create         | Off: tax 0; On: create refused          | [ ]       | api-opd  | Money      |
| MON-06 | 6    | Super Admin  | Reports                      | Hand-check day         | Screen = CSV = Excel; ledger matches    | [ ]       | Reports  | Money      |
| MON-07 | 7    | Receptionist | Follow-up in free window     | Return visit           | Free or follow-up fee (checklist A4)    | [ ]       | Fees     | Money      |
| MON-08 | 8    | Receptionist | Refund > paid                | Request                | Refused                                 | [ ]       | Negative | Money      |

---

## PART F - PRINT AND VISUAL CHECKS

**What to do if this fails:** Look vs Security; for Billed by / mid line, re-choose design or `npm run dev:reset`.

### F1. Print

| ID     | Step | Role         | Path               | What to check     | Expected                       | PASS/FAIL | Feature   | If fails = |
| ------ | ---- | ------------ | ------------------ | ----------------- | ------------------------------ | --------- | --------- | ---------- |
| PRT-01 | 1    | Receptionist | Receipt            | Paper             | A5 default unless changed      | [ ]       | 2.1a      | Look       |
| PRT-02 | 2    | Doctor       | Rx vs report       | Compare           | Rx slim; report full           | [ ]       | 2.1a      | Look       |
| PRT-03 | 3    | Receptionist | Patient card       | Preview           | Label                          | [ ]       | 2.1a      | Look       |
| PRT-04 | 4    | Admin        | After amend        | Prints            | Amended mark                   | [ ]       | 2.1b      | Look       |
| PRT-05 | 5    | Receptionist | Receipt            | Footer            | Billed by after design refresh | [ ]       | 2.3       | Look       |
| PRT-06 | 6    | Receptionist | Receipt            | Name              | Receptionist name              | [ ]       | 2.1a      | Look       |
| PRT-07 | 7    | Any          | Header             | Logo              | Hospital logo                  | [ ]       | 2.1f/2.2b | Look       |
| PRT-08 | 8    | Doctor       | Rx                 | Signature         | If uploaded in profile         | [ ]       | 7e        | Look       |
| PRT-09 | 9    | Super Admin  | Printing test card | Print a test card | Opens                          | [ ]       | 2.1a      | Look       |

### F2. Visual

| ID     | Step | Where                        | What to do | Expected                       | PASS/FAIL | Feature | If fails = |
| ------ | ---- | ---------------------------- | ---------- | ------------------------------ | --------- | ------- | ---------- |
| VIS-01 | 1    | `/app`, `/app/opd`, `/admin` | Width 1920 | No sideways scroll; no cut-off | [ ]       | M       | Look       |
| VIS-02 | 2    | Same                         | 1366x768   | Same                           | [ ]       |         | Look       |
| VIS-03 | 3    | Same                         | 390        | Stacks; pop-ups fit            | [ ]       |         | Look       |
| VIS-04 | 4    | Console                      | Open       | No red; no hydration warning   | [ ]       |         | Look       |
| VIS-05 | 5    | Sidebar                      | Collapse   | Icons centred; badge on OPD    | [ ]       | N       | Look       |

---

## PART G - DATA-LEVEL CHECKS (optional, pgAdmin)

Optional. Prefer read-only. Run only SELECTs below. Do not DELETE by hand.

**What to do if this fails:** Security; compare migration `20261128090000_revoke_users_delete`.

### G1. App login cannot DELETE users

```sql
SELECT grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name = 'users'
  AND grantee = 'hospigo_app'
ORDER BY privilege_type;
```

**Expected:** SELECT/INSERT/UPDATE may appear; **DELETE must not**.

| ID    | Expected                           | PASS/FAIL | Feature   | If fails = |
| ----- | ---------------------------------- | --------- | --------- | ---------- |
| PG-01 | No DELETE for hospigo_app on users | [ ]       | Step 9 A1 | Security   |

### G2. Structure tables

```sql
SELECT table_name, privilege_type
FROM information_schema.role_table_grants
WHERE grantee = 'hospigo_app'
  AND privilege_type = 'DELETE'
  AND table_name IN (
    'users', 'hospitals', 'branches', 'roles',
    'role_permissions', 'role_assignments', 'role_assignment_branches', 'user_branches'
  );
```

**Expected:** zero rows.

| ID    | PASS/FAIL | Feature   |
| ----- | --------- | --------- |
| PG-02 | [ ]       | Step 9 A1 |

### G3. Migrations applied

```sql
SELECT migration_name
FROM _prisma_migrations
ORDER BY finished_at DESC
LIMIT 15;
```

**Expected:** includes through `20261129099000_hq_superadmin_reset`.

| ID    | PASS/FAIL | Feature |
| ----- | --------- | ------- |
| PG-03 | [ ]       | 2.2b    |

---

## PART H - RESULTS LOG AND FAILURE TEMPLATE

**What to do if this fails:** paste template into chat; screenshot file name only (no secrets).

### H1. Results log

| ID                                                                                                                 | PASS/FAIL | What you saw | Screenshot file name |
| ------------------------------------------------------------------------------------------------------------------ | --------- | ------------ | -------------------- |
| SMK-01                                                                                                             | [ ]       |              |                      |
| SMK-02                                                                                                             | [ ]       |              |                      |
| SMK-03                                                                                                             | [ ]       |              |                      |
| SMK-04                                                                                                             | [ ]       |              |                      |
| SMK-05                                                                                                             | [ ]       |              |                      |
| SMK-06                                                                                                             | [ ]       |              |                      |
| SMK-07                                                                                                             | [ ]       |              |                      |
| SMK-08                                                                                                             | [ ]       |              |                      |
| SMK-09                                                                                                             | [ ]       |              |                      |
| SMK-10                                                                                                             | [ ]       |              |                      |
| SMK-11                                                                                                             | [ ]       |              |                      |
| SMK-12                                                                                                             | [ ]       |              |                      |
| SMK-13                                                                                                             | [ ]       |              |                      |
| SMK-14                                                                                                             | [ ]       |              |                      |
| SMK-15                                                                                                             | [ ]       |              |                      |
| (add rows for HQA-_, HQS-_, SA-_, AD-_, AD1-_, RC-_, NU-_, DR-_, E2E-_, MON-_, PRT-_, VIS-_, PG-* as you run them) | [ ]       |              |                      |

### H2. Failure report template

```text
MANUAL TEST FAILURE
ID:
Role:
Page URL:
Steps I took:
Expected:
Actual:
Exact on-screen message:
Browser console error (if any):
Screenshot file name:
Env: feature/step-2-3-feedback, after npm run dev:reset: yes/no
Severity guess: Money / Security / Privacy / Look / Wording
```

### H3. After the full round

Record results in `docs/guides/phase-2-2-testing.md` (Results log still empty until you fill it).

---

## Docs vs code

| Topic                             | Docs                                          | Code                                                                                 | Use while testing                            |
| --------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------- |
| HQ Enter                          | Built 2.1; removed 2.2a                       | Enter gone                                                                           | No Enter                                     |
| Demo DB commands                  | 2.1f hospigo_demo                             | Removed; only `dev:reset`                                                            | `dev:reset` only                             |
| Reports All my branches           | Plan wanted toggle; decisions: no toggle link | Toggle on `/app`, `/app/opd`, `/app/opd/refunds`; reports use branch select with ALL | Toggle on three pages; select on reports     |
| Admin after seed                  | -                                             | Both branches for Shobha                                                             | Two-branch = Shobha; one-branch = edit ticks |
| Checklist A-E DEMO_NORTH          | Still listed                                  | hospigo after reset = Nandavana emails                                               | Use Part B                                   |
| Billed by / mid payment           | Re-choose or dev:reset                        | Sample designs updated 2.3                                                           | Re-choose before PRT-05                      |
| Doctor addenda                    | Checklist C3                                  | 2.1b amend versions                                                                  | Change this completed note                   |
| print.templates.manage Owner-only | Old comment                                   | HQ sets designs; hospital chooses                                                    | HQ sets; hospital chooses                    |

---

## UNVERIFIED (could not confirm fully by reading alone)

| Item                                           | Searched                                    | Mark                                                                    |
| ---------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------- |
| Exact toast text for every HQ Save/Done        | staff-copy `Set as active`; not every toast | UNVERIFIED: could not confirm exact toast wording - accept calm success |
| Sagarika Admin email slug `joseph.d.souza@...` | slugOf on Joseph D'Souza                    | Confirm in Staff if login fails                                         |
| Alternate nurse `mercy.thomas@...`             | Sister stripped in slugOf                   | Optional; guide uses Kavitha                                            |
| Mailpit folder on this PC                      | dev-commands example path                   | UNVERIFIED on this machine - use your install                           |
| Cross-branch approve auto test                 | decisions-2-2 hand-test only                | SA-08 mandatory by hand                                                 |

---

## Counts

| Group                    | Count        |
| ------------------------ | ------------ |
| Smoke SMK                | 15           |
| HQ Admin HQA (+neg)      | 16           |
| HQ Staff HQS (+neg)      | 6            |
| Super Admin SA (+neg)    | 32           |
| Admin 2-branch AD (+neg) | 16           |
| Admin 1-branch AD1       | 4            |
| Receptionist RC (+neg)   | 16           |
| Nurse NU (+neg)          | 8            |
| Doctor DR (+neg)         | 10           |
| E2E                      | 15           |
| Money MON                | 8            |
| Print PRT                | 9            |
| Visual VIS               | 5            |
| pgAdmin PG               | 3            |
| **Total**                | **163**      |
| **UNVERIFIED**           | **5**        |
| Smoke time               | ~30 min      |
| Full path                | ~3.5-5 hours |

---

End of guide. Do not commit passwords. Prefer `npm run dev:reset` when demo data is wrong.
