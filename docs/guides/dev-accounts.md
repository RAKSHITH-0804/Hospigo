# Dev accounts (local development only)

The development database `hospigo` is built by **`npm run dev:reset`** and holds two invented hospitals with Indian names, **Nandavana Multispeciality Hospital** (Hubballi) and **Sagarika Heart and Eye Centre** (Mangaluru), plus two Indigo people. Nobody in it is real. **Production gets reference data only: no hospitals, no users, no HQ account until a real HQ admin is created on the server.**

Passwords are never written in this repo. They come from `.env` (table below). The test fixtures (Demo-named clinics for Jest, Postman and the browser tests) live **only in `hospigo_test`** and are not described here; see the last section.

## Access codes (staff login only, never shown to patients)

| Hospital                           | Branch         | Access code          | Modules on                         |
| ---------------------------------- | -------------- | -------------------- | ---------------------------------- |
| Nandavana Multispeciality Hospital | Hubballi Main  | `nandavana-hubballi` | OPD, IPD, Lab, Radiology, Pharmacy |
| Nandavana Multispeciality Hospital | Dharwad Clinic | `nandavana-dharwad`  | the same                           |
| Sagarika Heart and Eye Centre      | Mangaluru Main | `sagarika-mangaluru` | OPD                                |
| Sagarika Heart and Eye Centre      | Udupi Clinic   | `sagarika-udupi`     | OPD                                |

A person can sign in only with the code of a branch they are assigned to. Any other code gives the same generic error as a wrong password.

## Passwords (names of the variables in `.env`)

| Who                                                           | Variable                                            |
| ------------------------------------------------------------- | --------------------------------------------------- |
| Super Admin of a hospital                                     | `SEED_SUPERADMIN_PASSWORD`                          |
| Admin (branch admin) of a hospital                            | `SEED_BRANCH_ADMIN_PASSWORD`                        |
| Every other staff member (doctor, nurse, reception, Pharmacy) | `SEED_STAFF_PASSWORD`                               |
| The two Indigo people                                         | `SEED_INDIGO_PASSWORD` (else `SEED_STAFF_PASSWORD`) |

Email convention: `firstname.lastname@<hospital>.example.org` (`nandavana`, `sagarika`, `indigo`). `example.org` is reserved for examples and can never receive mail.

## Nandavana Multispeciality Hospital (sign in at `/login`)

| Code  | Name                  | Email                                     | Role                                | Access code(s)                            |
| ----- | --------------------- | ----------------------------------------- | ----------------------------------- | ----------------------------------------- |
| SA001 | Ramesh Kulkarni       | `ramesh.kulkarni@nandavana.example.org`   | Super Admin (hospital)              | `nandavana-hubballi`                      |
| AD001 | Shobha Patil          | `shobha.patil@nandavana.example.org`      | Admin (branch admin, both branches) | `nandavana-hubballi`, `nandavana-dharwad` |
| RC001 | Anitha Gowda          | `anitha.gowda@nandavana.example.org`      | Receptionist                        | `nandavana-hubballi`                      |
| RC002 | Mohammed Irfan        | `mohammed.irfan@nandavana.example.org`    | Receptionist                        | `nandavana-hubballi`                      |
| NU001 | Sister Mercy Thomas   | `mercy.thomas@nandavana.example.org`      | Nurse                               | `nandavana-hubballi`                      |
| NU002 | Kavitha Nayak         | `kavitha.nayak@nandavana.example.org`     | Nurse                               | `nandavana-hubballi`                      |
| DR001 | Dr. Vinayak Hegde     | `vinayak.hegde@nandavana.example.org`     | Doctor, General Medicine            | `nandavana-hubballi`                      |
| DR002 | Dr. Meenakshi Iyer    | `meenakshi.iyer@nandavana.example.org`    | Doctor, Paediatrics                 | `nandavana-hubballi`                      |
| DR003 | Dr. Suresh Naik       | `suresh.naik@nandavana.example.org`       | Doctor, Orthopaedics                | `nandavana-hubballi`                      |
| DR004 | Dr. Farhana Sheikh    | `farhana.sheikh@nandavana.example.org`    | Doctor, Gynaecology                 | `nandavana-hubballi`                      |
| DR005 | Dr. Prakash Deshpande | `prakash.deshpande@nandavana.example.org` | Doctor, ENT                         | `nandavana-hubballi`                      |
| PH001 | Lakshmi Prabhu        | `lakshmi.prabhu@nandavana.example.org`    | **Pharmacist** (Pharmacy only)      | `nandavana-hubballi`                      |
| PA002 | Mahesh Shetty         | `mahesh.shetty@nandavana.example.org`     | **PharmacyAdmin** (Pharmacy only)   | `nandavana-hubballi`, `nandavana-dharwad` |

Radiology (Nandavana only, from the Radiology starting sets): Dr. Anand Joshi (Radiologist), Ganesh Hiremath (Radiology Technician) and Swati Kulkarni (Radiology Admin, both branches). There is no Radiology Counter: the Receptionist bills scans from Investigations. They hold only `radiology.*` permissions, use `SEED_STAFF_PASSWORD`, and land on `/app/radiology`. The Super Admin and the Admin receive every Radiology code except `radiology.report.replace`.

The Pharmacist and the PharmacyAdmin hold only `pharmacy.*` permissions (the Pharmacist and PharmacyAdmin starting sets of the Roles screen), so they land on `/app/pharmacy` after sign-in. The PharmacyAdmin may add and change medicines and suppliers; the Pharmacist may only read them. The Stock tab shows the stock of Nandavana (made by `npm run dev:reset`: eight supplier invoices, every medicine in one batch, a few low and a few expiring soon). The Pharmacist can see stock and correct a batch with a reason, but cannot receive goods, see receipts or cost prices; only the PharmacyAdmin can receive goods, see cost and receipts, and change the expiring-soon days. Nandavana also holds 30 medicines with strength, unit, pack size, maker, schedule and reorder level, and five suppliers.

## Sagarika Heart and Eye Centre

| Code  | Name                 | Email                                   | Role                                | Access code(s)                         |
| ----- | -------------------- | --------------------------------------- | ----------------------------------- | -------------------------------------- |
| SA001 | Lakshmi Prabhu       | `lakshmi.prabhu@sagarika.example.org`   | Super Admin (hospital)              | `sagarika-mangaluru`                   |
| AD001 | Joseph D'Souza       | `joseph.d.souza@sagarika.example.org`   | Admin (branch admin, both branches) | `sagarika-mangaluru`, `sagarika-udupi` |
| RC001 | Pooja Shetty         | `pooja.shetty@sagarika.example.org`     | Receptionist                        | `sagarika-mangaluru`                   |
| RC002 | Abdul Rahim          | `abdul.rahim@sagarika.example.org`      | Receptionist                        | `sagarika-mangaluru`                   |
| NU001 | Sister Reshma Pinto  | `reshma.pinto@sagarika.example.org`     | Nurse                               | `sagarika-mangaluru`                   |
| NU002 | Deepa Bhat           | `deepa.bhat@sagarika.example.org`       | Nurse                               | `sagarika-mangaluru`                   |
| DR001 | Dr. Narayan Rao      | `narayan.rao@sagarika.example.org`      | Doctor                              | `sagarika-mangaluru`                   |
| DR002 | Dr. Sunitha Kamath   | `sunitha.kamath@sagarika.example.org`   | Doctor                              | `sagarika-mangaluru`                   |
| DR003 | Dr. Anil Menon       | `anil.menon@sagarika.example.org`       | Doctor                              | `sagarika-mangaluru`                   |
| DR004 | Dr. Rukmini Bhandary | `rukmini.bhandary@sagarika.example.org` | Doctor                              | `sagarika-mangaluru`                   |

Sagarika has no Pharmacy, so it has no Pharmacy people. (The Super Admin of Sagarika and the Pharmacist of Nandavana happen to share a first and last name; they are different people in different hospitals.)

## Indigo HQ (Indigo HQ tab: email and password, no access code)

| Name          | Email                              | Role                                                                                             |
| ------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------ |
| Anil Deshmukh | `anil.deshmukh@indigo.example.org` | HQ Admin (owner): sees every hospital, creates hospitals, switches modules, makes HQ Staff       |
| Divya Menon   | `divya.menon@indigo.example.org`   | HQ Staff: sees only the hospitals an HQ Admin assigned (Nandavana and Sagarika), no access codes |

Sign in with the access code left empty. HQ never enters a hospital. To make one more HQ Admin on your own machine: `npm run create-hq-admin -w @hospigo/api -- <email>` (prints a one-time password once; copy it from the terminal, never into chat or Git).

## Useful to know

- **Open the web app at exactly the host in** `APP_URL` (`http://127.0.0.1:3001` in dev). Cookies are per host, and the Origin check compares against `APP_URL`.
- **Lockout:** 5 failed logins for the same code and email within 15 minutes lock that pair for 15 minutes, with the same generic error. All limits are in `apps/api/src/modules/auth/auth.config.ts`.
- **Rebuild:** `npm run dev:reset` drops and recreates the database, so every password goes back to its `.env` value. Read the checklist in `docs/guides/dev-commands.md` ("Before you reset") first.
- **Postman:** a "Hospigo Local" environment holds `baseUrl` and the passwords as current values. Never use Initial values for passwords. The 11 Pharmacy collections carry `branchCode` (`nandavana-hubballi`) and the emails of Mahesh Shetty, Lakshmi Prabhu, Anitha Gowda and Ramesh Kulkarni as collection variables with these defaults, so they run on this database with only `baseUrl`, `staffPassword` and `superadminPassword` in the environment (`docs/guides/postman-run.md` section 1). The older OPD, HQ and settings collections still sign in as the test fixtures (below): run those against the isolated test stack.

## Check the real data

Run in pgAdmin on the `hospigo` database:

```sql
SELECT h.name AS hospital, b.name AS branch, b.access_code, b.is_main
FROM branches b JOIN hospitals h ON h.id = b.tenant_id
ORDER BY h.name, b.is_main DESC;
```

If this differs from the tables above, the seed was changed, so update this file.

## The test fixtures live only in `hospigo_test`

The Jest, Postman and browser tests need fixed hospitals, logins and ids. They are made by `npm run prisma:seed-fixtures -w @hospigo/api` (called by `npm run e2e:fresh`), which **refuses any database except `hospigo_test`** (or `hospigo_test_<suffix>`), and the two Pharmacy logins of the browser tests by `npm run prisma:seed-browser-people -w @hospigo/api` (same guard). Never run them against `hospigo`; the development database is built only by `npm run dev:reset`. `npm run prisma:seed` writes reference data only (modules, permission codes, upload types, role templates) and no hospital, person or patient, in any database.

**Radiology (R6, R7):** the Doctor starting set carries `radiology.report.read`, so after `npm run dev:reset` (or `npm run roles:upgrade -w @hospigo/api -- --apply` on an existing database) a doctor sees the **Scan reports** block under their own patients' visits, and no Radiology menu. The Super Admin and the Admin receive every Radiology code except `radiology.report.replace`, including `radiology.reports.read` (the Totals page). Browser-test fixture people (hospital Lakeshore, code `lakeshore-main`, `SEED_STAFF_PASSWORD`): `rohan.mehta@` (Radiologist), `suresh.pillai@` (Technician), `anjali.nair@` (Radiology Admin), all `@lakeshore.example.org`.
