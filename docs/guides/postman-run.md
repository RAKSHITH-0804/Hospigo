# Running the Postman collections (exact steps)

All collections test the **API only**. The 11 Pharmacy collections run on **either** database with the same files: your development data (**Hospigo Local**, the defaults) or the isolated test stack (fresh `hospigo_test`, section 2, environment **Hospigo isolated**). The older OPD, HQ and settings collections still sign in as the test fixtures and must only run on the isolated stack.

## 1. One-time: the environment

**The rule (same as the OPD collections):** the environment holds only `baseUrl` and the passwords. Every collection carries its own login data as collection variables (`branchCode` and the emails) with the **Nandavana** values as defaults, so the environment **Hospigo Local** needs nothing else. The Pharmacy collections follow the OPD method: collection variables with defaults, the password from the environment. (The only difference: the OPD ones type the access code into each login body; the Pharmacy ones use the variable `branchCode`, so the isolated environment can switch the whole set at once.)

### Hospigo Local (the development data, hospital Nandavana)

Create the environment with exactly these three variables. Passwords go in **Current value** only, never in Initial value.

| Variable             | Value                                  |
| -------------------- | -------------------------------------- |
| `baseUrl`            | `http://127.0.0.1:3000`                |
| `staffPassword`      | `SEED_STAFF_PASSWORD` from `.env`      |
| `superadminPassword` | `SEED_SUPERADMIN_PASSWORD` from `.env` |

What the 11 Pharmacy collections carry inside (collection variables, default value = Nandavana). An environment value of the same name overrides it.

| Variable             | Default in the collection               | User it must hold                       | In which collections         |
| -------------------- | --------------------------------------- | --------------------------------------- | ---------------------------- |
| `baseUrl`            | `http://127.0.0.1:3000`                 | the dev API                             | all 11                       |
| `branchCode`         | `nandavana-hubballi`                    | the branch all logins sign in at        | all 11                       |
| `pharmacyAdminEmail` | `mahesh.shetty@nandavana.example.org`   | Pharmacy Admin (PA002, both branches)   | all 11                       |
| `pharmacistEmail`    | `lakshmi.prabhu@nandavana.example.org`  | Pharmacist (PH001, Hubballi Main only)  | all 11                       |
| `receptionEmail`     | `anitha.gowda@nandavana.example.org`    | Receptionist (RC001, no Pharmacy right) | all 11                       |
| `superEmail`         | `ramesh.kulkarni@nandavana.example.org` | Super Admin (SA001)                     | access, suppliers, medicines |

`staffPassword` is the password of the Pharmacy Admin, the Pharmacist and the Receptionist; `superadminPassword` of the Super Admin (read only by access, suppliers and medicines). A missing **password** stops the first request with "Missing in the Postman environment: ...". Nothing else is checked.

**Do not add variables named `...Access`, `...Token` or `...Refresh`** (for example `southAccess`, `recvAccess`, `rSuper`) and none of the run names the collections set (`runId`, `medCode`, `supCode`, `lot`, `invoice`, `profileId`, `shiftId`, ...): the collections store their tokens and run values in variables with those names while they run, and a value in the environment would override it and make every later request answer 401. (This one mistake made six collections look broken in December 2026.)

### Hospigo isolated (the test fixtures, hospital Lakeshore)

Import the ready-made file **`postman/environments/hospigo-isolated.postman_environment.json`** (Postman: Import). It overrides the defaults with the Lakeshore values and has `baseUrl` `http://127.0.0.1:3100`, `branchCode` `lakeshore-main`, the four Lakeshore emails (`priya.sharma@`, `arjun.reddy@`, `kavita.rao@`, `anil.kulkarni@lakeshore.example.org`) and empty secret slots for `staffPassword`, `superadminPassword`, `branchAdminPassword` and `indigoPassword`. After the import, type the four passwords in **Current value** (from `.env`). The file never holds a password, so it is safe to commit. For Newman, keep your own copy with the passwords filled in OUTSIDE the repository.

Select **Hospigo isolated** to run on the test stack, **Hospigo Local** to run on the dev data. Hospigo Local carries no Lakeshore value and Hospigo isolated carries no Nandavana value.

## 1b. The Pharmacy collections on the development data

Every code, name, lot, invoice, coupon and key made by the Pharmacy collections starts with `MT-` and is new on each run, so they can be run again on used data. They use the business profile that already bills (one is made only when the branch has none), put the expiring-soon days back, never touch a shift that was open before the run, and switch off the licence and close the shift they opened. They do leave `MT-` rows and real bills of their own (nothing can be deleted): run them after your manual checks, or run `npm run dev:reset` afterwards. Second-branch and module-off checks by hand: `docs/guides/manual-test-pharmacy-full.md` section 2.7.

## 2. Every time: a fresh database and the stack

```powershell
npm run e2e:fresh                    # rebuilds hospigo_test and seeds the demo hospitals
npm run build -w @hospigo/api
npm run e2e:stack                    # own terminal: API on 3100 (web on 3101)
```

Some collections leave state that hospital users cannot remove (a design chosen for one branch, a hospital logo, library logos). So **run the whole set in the order below on a fresh database**; running one collection a second time on a used database can fail on purpose-built checks such as "no logo yet" or "scope is hospital".

## 3. The order (file name order) and the spacing

`2-1f-library`, `2-2a-hq-without-entry`, `2-2b-hq-console`, `2-4-hq-fixes`, `2-4b-rules`, `3d-branch-switch`, `4a-opd-visit-billing`, `5a-doctor-queue`, `5a1-split-payment`, `6a-investigations-refunds`, `7-reports-print-templates`, `7b-settings`, `7c-doctor-profile`, `7d-staff-roles`, `7e-pictures`, `7f-audit-fixes`, `8b-availability`, `8b-masters-setup`, `8c-settings-and-gaps`.

The login routes allow about 20 requests a minute per address and every collection logs in several times. **Wait 65 seconds between collections.** Do not lower the rate limit and do not run two collections at the same time (they share one database).

Pharmacy P1-0 adds `p1-0-pharmacy-access` (health route, Pharmacist and PharmacyAdmin logins, no OPD access); its Pharmacist and PharmacyAdmin logins are made by `e2e:fresh` (`prisma:seed-browser-people`, `hospigo_test` only); it can be run on its own after `e2e:fresh`.

## 4. Newman (run from the repository root; the logo fixture path is relative to it)

```powershell
npx newman run postman/collections/hospigo-2-1f-library.postman_collection.json --environment path\to\env.json --timeout-request 60000
```

One collection per command, 65 seconds apart. Postman's own "Run collection" works the same way: set the working directory to the repository folder so `postman/fixtures/logo-64.png` (the tiny PNG used by 7e) is found.

The one-file alternative `hospigo-phase2-all.postman_collection.json` runs everything in the order above and throttles the logins itself. Rebuild it after any collection changes: `node scripts/build-postman-phase2.mjs`. It is frozen as Phase 2 (see section 7).

## 5. Results of the last full run (isolated stack, fresh database)

See `docs/plans/postman-repair-findings.md`.

## 6. A second developer on the same machine or the same Postgres

Two people must never share one test database or one port. The second developer adds these lines to his own `.env` (or sets them in his terminal) BEFORE he runs anything:

```powershell
$env:HOSPIGO_TEST_DB="hospigo_test_<suffix>"     # his own test database, for example hospigo_test_sam
$env:E2E_API_PORT="3200"; $env:E2E_WEB_PORT="3201"   # his own stack ports (defaults: 3100 and 3101)
```

Then, once: `node scripts/db/create-roles.mjs` (it creates his database and points his test URLs in `.env` at it), and use `http://127.0.0.1:3200` as `baseUrl` in his Postman environment and `E2E_BASE_URL=http://127.0.0.1:3201` for Playwright.

Only `hospigo_test` and `hospigo_test_<suffix>` (lower case letters and digits) are accepted. Every safety guard that refuses to rebuild or touch a database still refuses `hospigo`, `hospigo_dev`, `hospigo_testx` and `hospigo_test_` (empty suffix). With none of these variables set, everything works exactly as before.

## 7. Names for new tests, and the Phase 2 collection

- Playwright: `e2e/<module>-*.spec.ts` (for example `e2e/pharmacy-sale.spec.ts`).
- Postman: `postman/collections/hospigo-<module>-*.postman_collection.json` (for example `hospigo-radiology-orders.postman_collection.json`).
- `hospigo-phase2-all.postman_collection.json` is committed but **frozen as Phase 2**. `scripts/build-postman-phase2.mjs` only picks up files whose name starts with a step number. New modules are NOT added to it; run their collection on its own, in this order after the Phase 2 ones.

## 5. Radiology collection

`postman/collections/hospigo-radiology.postman_collection.json` runs on the development database (Nandavana) with only `baseUrl` and `staffPassword` in the environment: Run collection, one pass, about 47 requests. The report upload step builds a small real PDF as a multipart body in its pre-request script (Postman cannot ship a binary file). On the isolated stack the same collection works with these collection variables changed to the fixture people: `branchCode` `lakeshore-main`, `doctorEmail` `prakash.hegde@lakeshore.example.org`, `receptionEmail` `kavita.rao@...`, `counterEmail` `divya.kamath@...`, `technicianEmail` `suresh.pillai@...`, `radiologistEmail` `rohan.mehta@...`, `adminEmail` `anjali.nair@...` (all `@lakeshore.example.org`). Run it once per minute at most (logins are rate limited). Manual steps: `docs/modules/radiology/manual-test.md`.
