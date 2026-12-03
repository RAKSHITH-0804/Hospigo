# Hospigo: dev commands (Git Bash, repo root `D:\Indigo\Hospigo Code`)

Keep this file somewhere handy. You can also save it in the repo as `docs/guides/dev-commands.md`.
Everything below comes from the Phase 2 handoff and what we used while building Step 3c.

## 1. Start order (each server in its own terminal)

1. PostgreSQL running (database `hospigo` on `127.0.0.1:5432`).
2. Redis (Memurai) running. Check with the ping command below.
3. Mailpit, only if you need staff emails (OTP, invites, password reset).
4. API.
5. Web.

## 2. Redis (Memurai)

```
memurai-cli -h 127.0.0.1 ping
```

Expected answer: `PONG`. If it does not answer, start the Memurai service from the Windows Services app (I have not seen how you installed it, so I can't give the exact service command).

## 3. Mailpit (only for staff emails)

Run it from PowerShell (not Git Bash) in `D:\Indigo\Tools\mailpit`, or double-click `mailpit.exe`:

```
.\mailpit.exe --listen 127.0.0.1:8025 --smtp 127.0.0.1:1025
```

- Inbox in the browser: http://127.0.0.1:8025
- SMTP port for the API: 1025

## 4. API (port 3000)

```
npm run dev -w @hospigo/api
```

## 5. Web (port 3001)

```
npm run dev -w @hospigo/web
```

Open the app at **http://127.0.0.1:3001** (never `localhost`).

## 6. Health check

```
curl http://127.0.0.1:3000/health
```

Or in Postman: the `Health` request (`GET {{baseUrl}}/health`).

## 7. Database

```
npm run prisma:migrate -w @hospigo/api
npm run prisma:seed -w @hospigo/api
```

- The migrate command applies pending migrations (it prints "No pending migrations to apply" when up to date).
- `prisma:seed` writes REFERENCE data only (modules, permission codes, upload types, role templates). It creates no hospital, person or patient, in any database, and is safe to run twice. Development data comes from `npm run dev:reset` (below); the test fixtures from `npm run prisma:seed-fixtures`, which only ever writes to `hospigo_test`.

### Dev database: `npm run dev:reset` (Phase 2.2)

The dev database `hospigo` holds ONLY the two realistic hospitals (Nandavana Multispeciality Hospital and Sagarika Heart and Eye Centre, fictional) and the HQ Admin and HQ Staff. One command rebuilds it (stop the dev servers first; it takes several minutes because the history goes through the real routes):

```powershell
npm run dev:reset
```

It drops and recreates `hospigo` (and drops the old `hospigo_demo` if it is still there), migrates it, runs the reference seed and the showcase seed. It never touches `hospigo_test` (Jest, Newman and the browser tests keep their test fixtures there; `npm run e2e:fresh` rebuilds that one). Then start `npm run dev -w @hospigo/api` and `npm run dev -w @hospigo/web`. Logins: `docs/guides/demo-script.md`. You can delete the `DATABASE_URL_DEMO` and `DATABASE_URL_OWNER_DEMO` lines from your `.env`; nothing reads them any more.

### Before you reset (checklist)

`npm run dev:reset` DROPS the database `hospigo`. Everything in it is gone, including what you typed by hand. Before you run it:

1. **Stop** `npm run dev -w @hospigo/api` and `npm run dev -w @hospigo/web` (a running API holds the database open).
2. **Check the name:** the command works on `hospigo` only. Look at `DATABASE_URL_OWNER` in `.env` (`/hospigo`, not another name).
3. **Anything you want to keep?** A hospital made by hand in HQ (for example a real client you onboarded), staff or settings you changed, medicines and suppliers you typed. Write them down; they are not coming back. Modules you switched on or off by hand return to what `showcase-data.ts` says.
4. **Passwords:** `SEED_SUPERADMIN_PASSWORD`, `SEED_BRANCH_ADMIN_PASSWORD`, `SEED_STAFF_PASSWORD` and `SEED_INDIGO_PASSWORD` must be set in `.env`; every login goes back to those values.
5. **Test data is separate:** `hospigo_test` is never touched by the reset (and the fixtures are never written to `hospigo`).
6. **Time:** several minutes (the 60-day history goes through the real routes). Do not interrupt it.
7. **After it:** start both servers and sign in with a login of `docs/guides/dev-accounts.md`. Run `npm run roles:upgrade -w @hospigo/api` (dry run) only if you later pull new permission codes.

### The database must match the code

When the API starts it compares the migrations applied in the database with the folders in `apps/api/prisma/migrations`. If the database is behind, it prints one loud error naming the missing migrations and the command, and in development it refuses to start; `/health/details` shows `migrations: ok` or `behind`. Nothing is applied automatically. The command:

```powershell
npm run prisma:migrate -w @hospigo/api
```

## 8. Tests, lint, format

```
npm test -w @hospigo/api
npm test -w @hospigo/web
npm run lint
npm run format:check
```

## 9. Production-mode web (to check real page speed)

Stop the web dev server first (the build and the dev server share the same `.next` folder), keep the API running, then:

```
npm run build -w @hospigo/web
npm run start -w @hospigo/web
```

The start command may use a different port. Read the terminal output for the address.

## 10. Ports: what is using one?

```
netstat -ano | grep ":3000"
netstat -ano | grep ":3001"
taskkill //PID <number> //F
```

The last number on a `LISTENING` line is the process id (PID). In Git Bash the double slashes in `taskkill` are needed.

## 11. Postman collections (import once, then Run collection with `Hospigo Local`)

| File                     | What it proves                                                               | Needs                                      |
| ------------------------ | ---------------------------------------------------------------------------- | ------------------------------------------ |
| Hospigo-uhid-3c          | Next UHID number read and raise, both hospitals (57 checks)                  | API                                        |
| Hospigo-patients-list-3c | List, sorts, filters, error messages, form-config, registration (101 checks) | API, dev seed                              |
| Hospigo-patients-q-3c    | Free-text `q` search (34 checks)                                             | API, dev seed                              |
| Hospigo-route-safety-3c  | The API refuses missing and wrong tokens and missing permissions             | API, `patientPhone` for the patient checks |

More collections (committed in `postman/collections/`, no secrets inside; the environment file stays on your PC): `hospigo-3d-branch-switch`, `hospigo-4a-opd-visit-billing`, `hospigo-5a-doctor-queue`, `hospigo-5a1-split-payment`, `hospigo-6a-investigations-refunds`, `hospigo-7-reports-print-templates` (report, CSV, print templates; its Setup removes leftover branch and hospital receipt templates) and `hospigo-7b-settings` (OPD rules, registration fields, patient number format; it restores what it changes and registers one patient) and `hospigo-7c-doctor-profile` (doctor profile, Admin corrections, the copy kept on a completed prescription; restores the profile; makes one paid visit) and `hospigo-7e-pictures` (hospital logo and doctor signature: refusals, upload of a 30-byte WebP written as text, who may look, removal; accepts a demo hospital that already has a logo (logos cannot be deleted), removes what it makes; pictures stay on record by design) and `hospigo-7d-staff-roles` (staff list, add, change, switch off and on, roles, staff code format, My profile refusals; makes ONE test role and ONE test person that stay switched off, reused by later runs; puts the code format back). They need the `Hospigo Local` environment (`staffPassword`, `superadminPassword`).

After a pull that adds permission codes, run `npm run prisma:seed -w @hospigo/api` (reference data) and then `npm run roles:upgrade -w @hospigo/api -- --apply` (dry run first, without `--apply`): that gives the Super Admin and Admin of the hospitals you already have the new codes. Then restart both servers. The Postman collections sign in as the test fixtures, so run them against the isolated test stack.

Access tokens last 15 minutes. Each collection logs in by itself. Exact steps for the isolated test stack (fresh database, order, spacing): `docs/guides/postman-run.md`.

## 12. Dev logins

- Access codes: `nandavana-hubballi`, `nandavana-dharwad`, `sagarika-mangaluru`, `sagarika-udupi`.
- Accounts and roles: `docs/guides/dev-accounts.md`.
- Passwords come from `.env` (`SEED_SUPERADMIN_PASSWORD`, `SEED_BRANCH_ADMIN_PASSWORD`, `SEED_STAFF_PASSWORD`). Never paste them into chats.

## 13. Before every commit

```
git checkout -- apps/web/next-env.d.ts
npm run format:check
git status --short
```

Check that `.env` is not listed. Never run `npm audit fix --force`. Stop the dev servers before `npm ci`. Use `git --no-pager` for log and diff output.
