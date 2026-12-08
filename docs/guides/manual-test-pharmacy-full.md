# Manual test: the WHOLE Pharmacy module (web and Postman)

For Rakshith, who tests alone. One file, start to end. Documentation only: it changes no code and no test.

**How to use it**

1. Do the parts in the order written. Each part feeds the next one (stock made in part W5 is sold in part W9, and so on).
2. Tick the box of a step only when what you see matches the EXPECTED line. If it does not match, do not fix anything by hand. Write the step number in the Results Log (last part) and go on.
3. Money is in rupees with two decimals. Dates are DD/MM/YYYY. Expiry dates typed into forms are MM/YYYY.
4. Where a step changes stock or money, a line starts with **WRITE DOWN**. Write the number on paper. A later step tells you what it must become.
5. Everything you type below (codes, names, amounts) is made-up test data. It uses the prefix `MT-` in medicine and supplier codes so it never mixes with the data of `npm run dev:reset`.
6. Part 2 (Postman) is written first so you can read it, but on the dev data do the Postman runs **after** the web part and the cross-checks (section 5): Postman leaves bills and stock of its own in the same database. Part 2 says why.
7. Dates in the examples assume today is about **December 2026**. If today is a different month, move every "far" expiry the same distance (they are all at least 18 months away), and read the "near" and "expired" ones in the words of the step.

**Words used**: "tablet" is one single unit, "strip" (also "pack") is 10 tablets for the medicines below unless said otherwise, "box" is 10 strips (100 tablets).

---

## 1. SETUP

### 1.1 Start everything (Windows PowerShell, repository root `D:\Indigo\Hospigo Code`)

Check the branch first. The code under test is the tip of the Pharmacy stack (`feature/pharmacy-web-w11-hardening`) or any branch above it. The branch must contain the W11 commit: run `git --no-pager log --oneline -5` and look for the W11 commits (for example "Pharmacy W11: docs, manual checklist and Postman requests ...").

```powershell
git --no-pager branch --show-current
```

Check PostgreSQL and Redis (Memurai) are running. Redis answers PONG:

```powershell
memurai-cli -h 127.0.0.1 ping
```

If Postman (part 2) was already run on the dev data, run `npm run dev:reset` below before W1: Postman leaves bills and stock that change the worked numbers.

Stop any running dev servers, then rebuild the development data. This takes several minutes and drops the database `hospigo`:

```powershell
npm run dev:reset
```

Start the API (terminal 1) and the web (terminal 2). Each needs its own terminal and stays open:

```powershell
npm run dev -w @hospigo/api
```

```powershell
npm run dev -w @hospigo/web
```

Check the API is alive (terminal 3):

```powershell
curl http://127.0.0.1:3000/health
```

Open the web app at **http://127.0.0.1:3001** (never `localhost`; the cookies and the origin check need exactly this address).

Mailpit is only needed if you want to see staff emails. It is not needed for this file.

### 1.2 Accounts (development hospital, access code `nandavana-hubballi`)

The password is **never written here**. You type it yourself. It is in your `.env` under the variable named in the last column. Sign in at `/login` with the access code, the email and the password.

| Role in these tests                       | Person (dev-accounts.md)                    | Email                                   | Variable in `.env`           |
| ----------------------------------------- | ------------------------------------------- | --------------------------------------- | ---------------------------- |
| **Pharmacy Admin** (everything pharmacy)  | Mahesh Shetty (PA002); both branches        | `mahesh.shetty@nandavana.example.org`   | `SEED_STAFF_PASSWORD`        |
| **Pharmacist** (counter, no money rights) | Lakshmi Prabhu (PH001)                      | `lakshmi.prabhu@nandavana.example.org`  | `SEED_STAFF_PASSWORD`        |
| **Super Admin** (roles, staff)            | Ramesh Kulkarni (SA001)                     | `ramesh.kulkarni@nandavana.example.org` | `SEED_SUPERADMIN_PASSWORD`   |
| **Admin** (branch admin)                  | Shobha Patil (AD001); both branches         | `shobha.patil@nandavana.example.org`    | `SEED_BRANCH_ADMIN_PASSWORD` |
| **Receptionist**                          | Anitha Gowda (RC001)                        | `anitha.gowda@nandavana.example.org`    | `SEED_STAFF_PASSWORD`        |
| **Doctor**                                | Dr. Vinayak Hegde (DR001), General Medicine | `vinayak.hegde@nandavana.example.org`   | `SEED_STAFF_PASSWORD`        |
| **Nurse**                                 | Sister Mercy Thomas (NU001)                 | `mercy.thomas@nandavana.example.org`    | `SEED_STAFF_PASSWORD`        |

- Two branches of the hospital run the Pharmacy: **Hubballi Main** (access code `nandavana-hubballi`) and **Dharwad Clinic** (`nandavana-dharwad`). Mahesh Shetty and Shobha Patil work in both. Everything is done in Hubballi Main unless a step says "Dharwad".
- To be two people at once, use a normal browser window for one and a **private (incognito) window** for the other. Cookies are per window. Never sign in as two people in the same window.
- The Sagarika hospital has no Pharmacy: it is only used to check that it shows nothing.
- The ready-made **Doctor** role already holds the Pharmacy stock-quantity permission (`pharmacy.stock.check`), so every doctor sees "In stock here" while writing a prescription. Nothing to set up. (If your dev data was built before this change and you did not run `npm run dev:reset`, run `npm run roles:upgrade -w @hospigo/api -- --hospital NANDAVANA --apply` once, then restart the API.)
- If a login is refused five times in 15 minutes for the same code and email, that pair is locked for 15 minutes. Wait.

### 1.3 Starting again when a test goes wrong

- A single wrong value: do not fix it in the database. Note it in the Results Log and carry on if the next steps do not depend on it.
- To go back to the clean start (everything you made in these tests is lost):
  1. Stop both dev servers (Ctrl+C in their terminals).
  2. Run `npm run dev:reset` again (several minutes).
  3. Start the servers again.
- Postman (part 2) runs on the dev data (**Hospigo Local**) and leaves `MT-` rows behind; the same collections also run on the isolated test database (`hospigo_test`, rebuilt by `npm run e2e:fresh`). Read the box at the top of part 2 first.

---

## 2. POSTMAN PART

The Postman collections test the **API only**. They now run on **two databases**, with the same files:

- **Hospigo Local** = your development data (`npm run dev:reset`): API on port **3000**, hospital Nandavana, branches `nandavana-hubballi` and `nandavana-dharwad`. This is the one used in this file.
- **Hospigo isolated** = the test fixtures (`hospigo_test`, rebuilt by `npm run e2e:fresh`): API on port **3100**, fixture hospital Lakeshore. Still works exactly as before.

Each collection carries its own login data as **collection variables** (`branchCode` and the emails) with the **Nandavana** values as defaults, the same method as the OPD collections. The environment **Hospigo Local** therefore holds only `baseUrl` and the passwords: you add **no other variable**. The isolated stack has its own ready-made environment file (2.2.4) that overrides the defaults with the Lakeshore values. A missing password stops the first request with "Missing in the Postman environment: ...".

**Read this before you run anything on Hospigo Local**

- Every collection makes only rows that start with `MT-` (medicines, suppliers, lots, invoices, coupons, counters, customers, licences) with a number that is new on each run. Nothing is compared with a fixed count or an old row: counts and amounts are compared with what the same run sent or read.
- They do **not** change your dev data: the business profile that already bills is used as it is (a profile is made only when the branch has none), the expiring-soon days are put back, a shift that was already open is never touched, and the licence and the shift that a run opens are closed or switched off again.
- They **do** leave `MT-` rows behind (medicines, suppliers, a batch of stock, bills, a switched-off offer, a counter). Nothing can be deleted by design. Bills made by Postman are real bills in the Reports of the branch.
- **So: do the Postman part on Hospigo Local AFTER the web part and the cross-checks (section 5).** The worked numbers of section 5 assume that no other bill exists. If you run Postman first, run `npm run dev:reset` again before the web part, or add the extra bills to the totals yourself.
- Collection 11 (billing) signs in as the Pharmacy Admin and may open a shift. If Mahesh Shetty already has a shift open (opened through the API: the screens no longer open shifts), it does not touch it and ends early on purpose; close that shift through the API first if you want the shift requests to run.

### 2.1 The collections that exist (folder `postman/collections/`)

| #   | File                                                          | Requests | What it proves                                                                                                                           |
| --- | ------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `hospigo-p1-0-pharmacy-access.postman_collection.json`        | 14       | Pharmacist and Pharmacy Admin logins, health route, a pharmacist reaches nothing of OPD                                                  |
| 2   | `hospigo-pharmacy-suppliers.postman_collection.json`          | 40       | Suppliers: add, bad input, change, search, switch off, Excel                                                                             |
| 3   | `hospigo-pharmacy-medicines.postman_collection.json`          | 54       | Medicine master: add, bad input, search, branch subset, Excel, pack structure                                                            |
| 4   | `hospigo-pharmacy-stock.postman_collection.json`              | 38       | Preview, receive goods, stock lists, batch correction, expiring-soon setting, locked pack                                                |
| 5   | `hospigo-pharmacy-opening-import.postman_collection.json`     | 16       | Opening stock import: who may call, template, preview, approve, undo                                                                     |
| 6   | `hospigo-pharmacy-purchase-orders.postman_collection.json`    | 26       | Purchase orders, receiving against an order, settings                                                                                    |
| 7   | `hospigo-pharmacy-transfers.postman_collection.json`          | 22       | Branch transfers, shortfall, notices                                                                                                     |
| 8   | `hospigo-pharmacy-stock-changes.postman_collection.json`      | 32       | Write-off, expired disposal, supplier returns, stock audit                                                                               |
| 9   | `hospigo-pharmacy-stock-check.postman_collection.json`        | 12       | The doctor's stock-quantity check                                                                                                        |
| 10  | `hospigo-pharmacy-prescription-inbox.postman_collection.json` | 25       | Prescription inbox, validity days, print data, view log, marking lines                                                                   |
| 11  | `hospigo-pharmacy-billing.postman_collection.json`            | 64       | Profile, counter sale, replay, print, returns, offers, reports, dashboard, day collection, counters and shifts (API), new counter routes |

Total 343 requests. (`hospigo-phase2-all.postman_collection.json` and the other `hospigo-*` files are OPD, HQ and settings, not the Pharmacy. Do not run them here.)

### 2.2 One-time: import and the environment

- [ ] **2.2.1** In Postman: **Import**, select the 11 files above (drag them in from `D:\Indigo\Hospigo Code\postman\collections`). EXPECTED: 11 collections appear. (If you imported the old files before, delete them first: the new files carry the same names.)
- [ ] **2.2.2** Open the environment **Hospigo Local** (made earlier). It must hold exactly these three variables and nothing else. The passwords go in **Current value** only, never in Initial value, and never in this file or in chat:

  | Variable             | Value                                  |
  | -------------------- | -------------------------------------- |
  | `baseUrl`            | `http://127.0.0.1:3000`                |
  | `staffPassword`      | `SEED_STAFF_PASSWORD` from `.env`      |
  | `superadminPassword` | `SEED_SUPERADMIN_PASSWORD` from `.env` |

  Everything else is inside the collections as collection variables. The defaults are the Nandavana values; each user must exist in the dev data (the three passwords above open all of them):

  | Variable (inside the collection) | Default                                 | The user it must hold                                      | Which collections |
  | -------------------------------- | --------------------------------------- | ---------------------------------------------------------- | ----------------- |
  | `branchCode`                     | `nandavana-hubballi`                    | the branch every login signs in at (access code)           | all 11            |
  | `pharmacyAdminEmail`             | `mahesh.shetty@nandavana.example.org`   | **Pharmacy Admin** (Mahesh Shetty, PA002; both branches)   | all 11            |
  | `pharmacistEmail`                | `lakshmi.prabhu@nandavana.example.org`  | **Pharmacist** (Lakshmi Prabhu, PH001; Hubballi Main only) | all 11            |
  | `receptionEmail`                 | `anitha.gowda@nandavana.example.org`    | **Receptionist** (Anitha Gowda, RC001; no Pharmacy right)  | all 11            |
  | `superEmail`                     | `ramesh.kulkarni@nandavana.example.org` | **Super Admin** (Ramesh Kulkarni, SA001)                   | 1, 2, 3 only      |

  `staffPassword` opens the Pharmacy Admin, the Pharmacist and the Receptionist. `superadminPassword` opens the Super Admin and is read only by collections 1 (access), 2 (suppliers) and 3 (medicines).

  Do **not** add any variable whose name ends in `Access`, `Token` or `Refresh`, or is named `runId`, `medCode`, `supCode`, `lot`, `invoice`, `profileId`, `shiftId` and so on. The collections store their tokens and run values in such names while they run, and a value in the environment would override it and break every later request.

- [ ] **2.2.3** Select the environment **Hospigo Local** (top right) before every run. Check that the API of the dev data is up: `curl http://127.0.0.1:3000/health`.
- [ ] **2.2.4** Only for 2.3 (the isolated stack): in Postman **Import** the file `postman/environments/hospigo-isolated.postman_environment.json` (drag it in from `D:\Indigo\Hospigo Code\postman\environments`). EXPECTED: an environment **Hospigo isolated** with `baseUrl` `http://127.0.0.1:3100`, `branchCode` `lakeshore-main`, the four Lakeshore emails and four empty secret slots. Type the passwords (`staffPassword`, `superadminPassword`, and for the OPD collections `branchAdminPassword`, `indigoPassword`) in **Current value** from `.env`. The file holds no password, so it can stay in the repository.

### 2.3 Optional: the same 11 collections on the isolated test stack

This still works and is what you use for a first, fully clean run of the files themselves. It needs a fresh test database and the test stack (the stack uses API port 3100 and web port 3101, and can run next to your dev servers on 3000 and 3001). Run in PowerShell from the repository root:

```powershell
npm run e2e:fresh
```

```powershell
npm run build -w @hospigo/api
```

```powershell
npm run e2e:stack
```

The last command stays open in its own terminal. Wait until it says the API and web are up. Then select **Hospigo isolated** (not Hospigo Local) and run the same order as 2.4, with that environment kept selected. On the isolated database, the Pharmacist and Pharmacy Admin of Lakeshore are the ones made by `e2e:fresh`.

### 2.4 The order to run (Run collection > Run all)

Run **one collection at a time, in this order**. After each one wait **65 seconds** (the login routes allow about 20 requests a minute; a 429 on a login request means you were too fast, it is not a bug). Never run two at the same time.

For each collection: click the collection, press **Run**, keep **all requests ticked** ("Run all"), keep the environment you chose (**Hospigo Local** on the dev data), press the orange **Run** button.

| Order | Collection                    | Wait 65 s, then |
| ----- | ----------------------------- | --------------- |
| 1     | `p1-0-pharmacy-access`        | next            |
| 2     | `pharmacy-suppliers`          | next            |
| 3     | `pharmacy-medicines`          | next            |
| 4     | `pharmacy-stock`              | next            |
| 5     | `pharmacy-opening-import`     | next            |
| 6     | `pharmacy-purchase-orders`    | next            |
| 7     | `pharmacy-transfers`          | next            |
| 8     | `pharmacy-stock-changes`      | next            |
| 9     | `pharmacy-stock-check`        | next            |
| 10    | `pharmacy-prescription-inbox` | next            |
| 11    | `pharmacy-billing`            | done            |

On **Hospigo Local** a collection can be run again without a rebuild: every code, name, invoice, lot, coupon and key is new on each run. (This is the difference to the isolated database, where some OPD collections leave things that cannot be removed.)

### 2.5 What a pass looks like, and how to note a failure

- [ ] **2.5.1 Pass:** at the end of each run the summary shows **Failed: 0** and every request is green. Write the numbers (requests, tests passed) in the Results Log, row `P1` to `P11`.
- [ ] **2.5.2 Failure:** for every red request write in the Results Log: the collection name, the request name (as it is shown in the runner), the HTTP status, and the message of the failed check (click the request, tab "Test Results"). Also paste the response body if it is short. Do not rerun the whole collection to "see if it goes away": run it once, note everything, and carry on with the next collection.
- [ ] **2.5.3** If **every** request of a collection fails with 401 or 429: check the environment (2.2.2: the right password, no stray `...Access` variable; on the isolated stack the right environment is selected) and wait 65 seconds, then run that collection once more. That is the only allowed rerun. A first request that names a missing password means the environment lacks it: fill it and run again.
- [ ] **2.5.4** After the 11 runs on Hospigo Local, open the web app as Mahesh Shetty, page **Pharmacy > Stock** and search `MT-`: the medicines of the runs are there. Open **Reports** (From and To = today): the bills of collection 11 are counted. Also check **Settings** of the Pharmacy: the business profile and the expiring-soon days are what they were before the run. EXPECTED: nothing of your own data changed.

### 2.6 What each collection still needs a second hospital for

None of the 11 collections **needs** a second hospital to run: every "another hospital or branch" check uses an id that does not exist (`nosuchbranch1`, `tenantId: other`), so it passes on one hospital. A **real** cross-hospital check (a real id of the other hospital, answer must be "not found") does not exist in Postman yet. Where it would belong, and how to do it by hand on Nandavana:

| Collection                                                            | The real check that is still missing                                             | How to run it on Nandavana                                                                                                                                                     |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2 suppliers, 3 medicines, 4 stock, 6 purchase orders, 8 stock changes | A supplier, medicine, batch or order id of **another hospital** gives 404        | Needs Sagarika (hospital 2) but Sagarika has no Pharmacy and so no such ids: not possible on dev data; covered by the Jest suites on `hospigo_test` (Lakeshore and Greenfield) |
| 7 transfers                                                           | Send a transfer to a branch of **another hospital**; it must be refused          | Same limit. The **second branch of the same hospital** can be done: see 2.7                                                                                                    |
| 5 opening import, 10 prescription inbox, 11 billing                   | An id of another hospital (import, prescription, bill) gives 404                 | Same limit: run on the isolated stack with Lakeshore and Greenfield, or rely on the Jest suites                                                                                |
| 1 access                                                              | **Module off**: a hospital without the Pharmacy gets 403 on every Pharmacy route | Use **Sagarika** (see 2.7, second table)                                                                                                                                       |

### 2.7 Second branch and "module off" by hand on Nandavana and Sagarika

These are one-off requests you make yourself in Postman (a new request tab, no collection). They change nothing.

**Second branch (Dharwad Clinic)**: Mahesh Shetty works in both branches. Sign in with the same body, only the code differs (`nandavana-dharwad` is typed in the body; do not add it to the environment):

- [ ] **2.7.1** `POST {{baseUrl}}/auth/hospital/login`, body `{"accessCode":"nandavana-dharwad","email":"mahesh.shetty@nandavana.example.org","password":"{{staffPassword}}"}`. EXPECTED: 200 and an access token. Then `GET {{baseUrl}}/pharmacy/stock/overview` with `Authorization: Bearer <that token>`: 200, and the stock is **Dharwad's**, not Hubballi's (different items and numbers than at Hubballi Main).
- [ ] **2.7.2** Same login with the **Pharmacist** (`lakshmi.prabhu@nandavana.example.org`) and `nandavana-dharwad`. EXPECTED: the generic login error (400/401), because Lakshmi Prabhu is assigned to Hubballi Main only.
- [ ] **2.7.3** With the Hubballi token of Mahesh: `GET {{baseUrl}}/pharmacy/transfers/branches`. EXPECTED: 200, and the list holds **Dharwad Clinic** (the other branch that runs the Pharmacy), not Hubballi Main itself.

**Module off (Sagarika Heart and Eye Centre has no Pharmacy)**: Sagarika's Super Admin (Lakshmi Prabhu, `lakshmi.prabhu@sagarika.example.org`, password `SEED_SUPERADMIN_PASSWORD`) must reach nothing of the Pharmacy. Type the values straight into the request (no variable is added to the environment):

- [ ] **2.7.4** `POST {{baseUrl}}/auth/hospital/login`, body `{"accessCode":"sagarika-mangaluru","email":"lakshmi.prabhu@sagarika.example.org","password":"{{superadminPassword}}"}`. EXPECTED: 200 (the person is real, the hospital has OPD).
- [ ] **2.7.5** With that token: `GET {{baseUrl}}/pharmacy/health`, then `GET {{baseUrl}}/pharmacy/stock/overview`, then `GET {{baseUrl}}/pharmacy/medicines`. EXPECTED: **403 on all three**, with no hint that a module exists (the same answer as for the Receptionist of Nandavana). Note any 200 as a serious failure.
- [ ] **2.7.6** With the Nandavana Pharmacy Admin token, `GET {{baseUrl}}/pharmacy/medicines/<any medicine id of Sagarika>` cannot be tried (Sagarika has none). Skip it and note "needs two hospitals with Pharmacy: use the isolated stack or the Jest suites".

### 2.8 Missing (not created, listed only)

These parts of the Pharmacy have **no Postman collection**. Their API is tested by the Jest suites and, on screen, by this file:

- **Customers, credit and dues** (customers, staff search, credit limit, dues, settle, receipt, dues Excel): only the staff-search requests sit in the billing collection.
- **Department supply**: only "A pharmacist is refused department supply" exists; there is no request that makes one or reads the summary.
- **Schedule H1 and X register**: no request.
- **Old-data import refusals** (PDF, Word, old .xls): no request.
- **Billing rate limits** ("Wait N seconds"): no request.
- **Billing settings, licences per branch, shifts require-open rule**: only partly in "Counters and shifts".
- **A real transfer between two branches** (send, receive, shortfall): collection 7 checks the refusals and the lists only; the full flow is in the browser tests and in W16 of this file.
- **A real cross-hospital refusal** (2.6) and the **module-off** check (2.7, by hand).

---

## 3. THE TEST DATA YOU WILL MAKE (read once)

These are the medicines, the supplier and the persons used by the web steps. You create them in W3 and W5. All amounts are what the screens must show.

| Code        | Name                             | Unit and pack                                      | GST                             | MRP per strip | Notes                                  |
| ----------- | -------------------------------- | -------------------------------------------------- | ------------------------------- | ------------- | -------------------------------------- |
| `MT-PCM650` | Paracetamol 650 mg Tablet        | Tablet, strip of 10, box of 10 strips, sold loose  | 5%                              | 100.00        | Main medicine. Reorder level 50.       |
| `MT-AZT500` | Azithromycin 500 mg Tablet       | Tablet, strip of 6, no box, NOT sold loose         | 12%                             | 120.00        | Reorder level 10                       |
| `MT-CTZ10`  | Cetirizine 10 mg Tablet          | Tablet, strip of 10, box of 10, sold loose         | blank at first, then 12%        | 40.00         | Reorder level 60 (so it is LOW)        |
| `MT-DOM10`  | Domperidone 10 mg Tablet         | Tablet, strip of 10, sold loose                    | blank (stays blank for a while) | 45.00         | Used to see "GST not set"              |
| `MT-ALZ025` | Alprazolam 0.25 mg Tablet        | Tablet, strip of 10, NOT sold loose, Schedule H1   | 12%                             | 60.00         | Register at the counter                |
| `MT-MOR10`  | Morphine Sulfate 10 mg Injection | Ampoule, pack of 5 ampoules, Schedule X / Narcotic | 5%                              | 250.00        | Register at the counter                |
| `MT-PAN40`  | Pantoprazole 40 mg Tablet        | Tablet, strip of 10, NOT sold loose                | 12%                             | 150.00        | Used for stock changes and transfers   |
| `MT-VITD`   | Vitamin D3 60000 IU Capsule      | Capsule, pack of 4, NOT sold loose                 | 12%                             | 130.00        | Has a near-expiry and an expired batch |

Supplier: `MT-SUP1` "Karnataka Medico Distributors" (contact Ravi Kumar, phone 9845011122). Second supplier by Excel: `MT-SUP2` "Deccan Pharma Agencies".

Staff customer with credit: **Kavitha Nayak** (Nurse, `kavitha.nayak@nandavana.example.org`), limit 150.00.
Patient for the prescription: **Savitha Hiremath**, age 46, phone 9845012345.

---

## 4. WEB PART

Open the Pharmacy: sign in, then click **Pharmacy** in the left menu. The sidebar switches to **Pharmacy mode**: the hospital menu is replaced by the Pharmacy menu, and a link **← Hospital menu** at the top takes you back (a person who has only Pharmacy rights, such as the Pharmacist, has no such link and stays in Pharmacy mode). Settings are not part of Pharmacy mode: opening Settings shows the hospital menu again. Only the item you are on is highlighted, and the sidebar of the Pharmacy Admin needs no scrolling on a 1920 x 1080 screen. The first item is **Dashboard** (`/app/pharmacy`); then small labels with the items under them: **SELL** (Prescriptions with a red badge, New sale, Bills, Returns), **STOCK** (Stock, Opening stock, Purchase orders, Transfers, Stock changes, To departments), **LISTS** (Medicines, Suppliers, Customers, Offers), **MONEY** (Dues) and **REPORTS** (Reports). A person sees only the items their role may use (part W1). In this file **Pharmacy > Stock** means "open the Pharmacy menu, press the item **Stock**". All set-up (business profile, licences, number formats, rules, days, order settings) is under **Settings > Pharmacy**, never on the working pages.

### W1. Access and roles (the sidebar by role)

Use one normal window and one private window.

- [ ] **W1.1** Sign in as **Mahesh Shetty** (Pharmacy Admin). EXPECTED: you land on the **Pharmacy dashboard** (title "Pharmacy dashboard"). The Pharmacy sub-menu holds, under their labels: Dashboard; **SELL** Prescriptions, New sale, Bills, Returns; **STOCK** Stock, Opening stock, Purchase orders, Transfers, Stock changes, To departments; **LISTS** Medicines, Suppliers, Customers, Offers; **MONEY** Dues; **REPORTS** Reports. Write down how many items you count (17, Dashboard included). The active item is blue. There is a **New sale** button on the page.
- [ ] **W1.2** In the top bar find **Active branch**: it says Hubballi Main. Open it. EXPECTED: you can also choose Dharwad Clinic. Do not switch yet.
- [ ] **W1.3** Press **← Hospital menu** (top of the sidebar). EXPECTED: the main menu of Mahesh: **Dashboard**, **Pharmacy** (one plain item) and **Settings**. Press **Pharmacy** to go back into Pharmacy mode. There is **no IPD wards, no Lab and radiology and no Online booking** (his role is Pharmacy only).
- [ ] **W1.4** In the private window sign in as **Lakshmi Prabhu** (Pharmacist). EXPECTED: you land on the Pharmacy dashboard (a greeting such as "Good evening, Lakshmi"). The sub-menu holds exactly: Dashboard; **SELL** Prescriptions, New sale, Bills; **STOCK** Stock, Transfers, Stock changes; **LISTS** Medicines, Suppliers, Customers; **MONEY** Dues. That is 11 items. **Not** seen: Returns, Opening stock, Purchase orders, To departments, Offers, Reports. There is **no ← Hospital menu** link for her; if she opens Settings by typing the address she is refused. The main menu has Dashboard and Pharmacy only: **no Settings, no IPD wards, no Lab and radiology, no Online booking**.
- [ ] **W1.5** As the Pharmacist, open Stock > Batches. EXPECTED: no "Cost per pack" column (cost prices are for people who may receive goods).
- [ ] **W1.6** Sign out the Pharmacist. Sign in as **Anitha Gowda** (Receptionist). EXPECTED: no Pharmacy in the left menu (Dashboard, Patients, OPD queue and the shared entries only). Type `http://127.0.0.1:3001/app/pharmacy` in the address bar: you are sent away with a notice that you have no permission. (Known and recorded: IPD wards, Lab and radiology and Online booking still show to the Receptionist and the Doctor until those modules get their own permission codes. It is NOT a failure.)
- [ ] **W1.7** Sign out. Sign in as **Dr. Vinayak Hegde** (the doctor, ready-made Doctor role). EXPECTED: no Pharmacy in the left menu and `/app/pharmacy` refused (the stock-quantity permission opens no Pharmacy screen).
- [ ] **W1.8** Sign out. Sign in as **Ramesh Kulkarni** (Super Admin). EXPECTED: **Pharmacy** is in the menu with all 17 items, and **Settings** is there (Super Admin and Admin get every Pharmacy permission automatically).
- [ ] **W1.9** Sign in with the Sagarika Super Admin (`lakshmi.prabhu@sagarika.example.org`, access code `sagarika-mangaluru`, password variable `SEED_SUPERADMIN_PASSWORD`). EXPECTED: no Pharmacy in the menu (the module is not on for that hospital).

### W2. Pharmacy settings (as Mahesh Shetty)

Go to **Settings > Pharmacy** (the **Settings** item of the left menu). The list on the left of the page has: **Business profile**, **Drug licences**, **Bills and numbering**, **Billing rules**, **Prescriptions**, **Stock and expiry**, **Purchase orders**. Only the Pharmacy Admin, Admin and Super Admin see Settings > Pharmacy.

- [ ] **W2.1 Hospital default profile.** Open **Business profile**. Set "Profile of" to **Hospital default**. Type: Legal name `Nandavana Pharmacy`, Address `12 Gokul Road`, City `Hubballi`, State `Karnataka`, PIN code `580030`, Phone `0836-2255000`, GST number `29ABCDE1234F1Z5`, Footer text `Goods once sold can be returned within 30 days with the bill.` Press **Save profile**. EXPECTED: "Saved." and the card says "Used for bills at this branch" (this changes after step W2.3). Then open **Bills and numbering**, "Profile of" **Hospital default**: Bill number format `PB/{FY}/{SEQ:5}`, Credit note number format `CN/{FY}/{SEQ:5}`, Dues receipt number format `PR/{FY}/{SEQ:5}`. Press **Save profile**. EXPECTED: "Saved."
- [ ] **W2.2 Show examples.** On **Bills and numbering** press **Show examples**. EXPECTED: "The next numbers would look like": Bill `PB/2026-27/00001`, Credit note `CN/2026-27/00001`, Receipt `PR/2026-27/00001` (financial year 2026-27; April to March).
- [ ] **W2.3 Branch profile wins.** On **Business profile** set "Profile of" to **This branch**. Type Legal name `Hubballi Health Pharmacy`, Address `Plot 7, Deshpande Nagar`, City `Hubballi`, State `Karnataka`, PIN code `580029`, Phone `0836-2244000`, GST number `29FGHIJ5678K1Z2`, Footer `Thank you. Get well soon.` Press **Save profile**. EXPECTED: "Saved." The branch profile says "Used for bills at this branch". Switch back to Hospital default: it now says "Not used at this branch (the branch has its own profile)". Then open **Bills and numbering**, choose **This branch**, type the same three formats as in W2.1 (`PB/{FY}/{SEQ:5}`, `CN/{FY}/{SEQ:5}`, `PR/{FY}/{SEQ:5}`) and **Save profile**.
- [ ] **W2.4 A format that changes.** On **Bills and numbering**, branch profile: change the Bill number format to `PB/{FY}/{SEQ:6}` and press **Show examples** without saving. EXPECTED: Bill example `PB/2026-27/000001`. Change it back to `PB/{FY}/{SEQ:5}` and **Save profile**. (Keep five digits: every number in this file assumes 00001 style.)
- [ ] **W2.5 Licences.** Open **Drug licences**. Add: Kind `Retail`, Licence number `KA-HBL-20-1234`, Valid until `31/03/2030`, press **Add licence**. Add a second: Kind `Wholesale`, number `KA-HBL-21-5678`, Valid until `31/03/2030`. EXPECTED: both listed as "In use". Press **Switch off** on the Wholesale one: it shows "Switched off" and the button becomes **Switch on**. Press **Switch on** again. EXPECTED: both "In use" again. (A licence is never deleted.)
- [ ] **W2.6 Rules.** Open **Billing rules**. Set: Round the bill total `Do not round`, Work out GST on the price after a discount **ticked**, Paper `A4`, Characters in a line `80`, Months before expiry when a batch stops being sold `3`, Take returns only within `30` days, "A return needs an approver" **off**, "Allow a discount on top of an offer" **off**. EXPECTED: there is **no** "Sell only inside an open shift" switch (shifts are hidden). Press **Save rules**. Reload the page. EXPECTED: all values are still there.
- [ ] **W2.7 Rounding changes the total (then back).** Set Round the bill total to `To the nearest rupee`, **Save rules**. Do not sell anything. Set it back to `Do not round`, **Save rules**. EXPECTED: saved both times; the final state is "Do not round" (all numbers in this file need it).
- [ ] **W2.8 Settings leave the working pages.** Open **Pharmacy > Stock**, **Pharmacy > Prescriptions** and **Pharmacy > Purchase orders**. EXPECTED: none shows a setting at the bottom (no "Days before expiry", no "Days a prescription stays open", no order settings). Each shows only a small link **Change in Settings** (Mahesh may change them). Pressing it opens the right page of Settings > Pharmacy. The Pharmacist sees no such link. There is no Counters section anywhere and no **Shifts** item in the Pharmacy menu.
- [ ] **W2.9 The set-up checklist.** Open **Pharmacy > Dashboard**. EXPECTED: a **compact** card **Set up your pharmacy** on ONE header line: the title, "n of 6 done", a thin progress bar, a **Show steps / Hide steps** button and **Dismiss for now**. With 3 or more steps done it is closed; with fewer it is open by itself. Open it: the steps are in two columns on a wide screen, one short line each (a small tick or number, the step name, a small **Start** link), and the card is never taller than a small block (it scrolls inside if it ever is). The steps: Add the pharmacy business profile (ticked, W2.1), Add drug licences (ticked, W2.5), Add suppliers, Add medicines and set GST, Load opening stock, Give pharmacists their access. **Start** opens the right page. Press **Dismiss for now**: the card disappears and stays away after a reload on this computer, until a step changes (for example a new step becomes done): then it comes back. When all six are done it is gone for good. The dev data already has suppliers, stock and the two pharmacy people, so the card may be small or gone; it comes back with "Add medicines and set GST" open as soon as W3 adds `MT-DOM10` without a GST rate. Write down what you see.

### W3. Medicines master and suppliers (as Mahesh Shetty)

#### W3A. Suppliers

- [ ] **W3.1** Open **Pharmacy > Suppliers > Add a supplier**. Code `MT-SUP1`, Name `Karnataka Medico Distributors`, Contact person `Ravi Kumar`, Phone `9845011122`, Email `ravi.kumar@kmd.example.org`, Address `Station Road, Hubballi`, GSTIN `29KMDXX1234A1Z9`, Drug licence no `KA-HBL-W-4411`. Press **Save**. EXPECTED: "The supplier was added." Search `Karnataka` finds it.
- [ ] **W3.2** Add a second supplier with the same code `MT-SUP1` and name `Other`. EXPECTED: refused with "Another supplier already uses this code."
- [ ] **W3.3** Add a supplier with Email `ravi.kumar` (no @). EXPECTED: "That is not an email address (for example name@company.com)."
- [ ] **W3.4** **Edit** `MT-SUP1`: change the phone to `9845011199`, **Save**. EXPECTED: "Saved." and the new phone is shown. Open Edit again: the Code field cannot be changed.

#### W3B. Medicines

Open **Pharmacy > Medicines**. For each medicine press **Add a medicine** and type the values. "Units per pack" is the tablets in a strip. Press **Save** each time. EXPECTED each time: "The medicine was added." and the row appears (search by the code).

- [ ] **W3.5** `MT-PCM650`, Name `Paracetamol 650 mg Tablet`, Strength `650 mg`, Unit `Tablet`, Units per pack `10`, Pack name `Strip`, Packs per box `10`, **Can be sold loose** ticked, Manufacturer `Micro Labs`, Schedule `None`, HSN `3004`, **GST (percent) `5`**, Expiry stop (months) empty, Reorder level `50`. EXPECTED: the row shows GST `5%`, "Pack of 10", "Box of 10 packs", "sold loose".
- [ ] **W3.6** `MT-AZT500`, `Azithromycin 500 mg Tablet`, Unit Tablet, Units per pack `6`, Pack name Strip, Packs per box empty, loose **not** ticked, Schedule `Schedule H`, GST `12`, Reorder level `10`.
- [ ] **W3.7** `MT-CTZ10`, `Cetirizine 10 mg Tablet`, Unit Tablet, Units per pack `10`, Strip, Packs per box `10`, loose ticked, Schedule None, **GST left EMPTY**, Reorder level `60`. EXPECTED: the row shows **GST not set** (amber).
- [ ] **W3.8** `MT-DOM10`, `Domperidone 10 mg Tablet`, Tablet, `10`, Strip, loose ticked, Schedule None, **GST left EMPTY**, Reorder level `20`. EXPECTED: **GST not set**.
- [ ] **W3.9** `MT-ALZ025`, `Alprazolam 0.25 mg Tablet`, Tablet, `10`, Strip, loose **not** ticked, Schedule **Schedule H1**, GST `12`, Reorder level `10`.
- [ ] **W3.10** `MT-MOR10`, `Morphine Sulfate 10 mg Injection`, Unit **Ampoule**, Units per pack `5`, Pack name **Ampoule**, loose not ticked, Schedule **X / Narcotic**, GST `5`, Reorder level `5`.
- [ ] **W3.11** `MT-PAN40`, `Pantoprazole 40 mg Tablet`, Tablet, `10`, Strip, loose not ticked, Schedule `Schedule H`, GST `12`, Reorder level `20`.
- [ ] **W3.12** `MT-VITD`, `Vitamin D3 60000 IU Capsule`, Unit **Capsule**, Units per pack `4`, Pack name Strip, loose not ticked, Schedule None, GST `12`, Reorder level `10`.
- [ ] **W3.13 Bad values.** Add a medicine with Code `MT-BAD`, Name empty. EXPECTED: "Type a name." Add Code `MT PCM` (with a space). EXPECTED: the code rule message (letters, digits, dot, dash, underscore only). Add Code `MT-PCM650` again. EXPECTED: "Another medicine already uses this code."
- [ ] **W3.14 Loose rule.** Press **Add a medicine**: Code `MT-ONE`, Name `Single Unit Item`, Units per pack `1`, tick **Can be sold loose**, press **Save**. EXPECTED: "A pack of one unit cannot be sold loose." Press **Cancel** (do not keep it).
- [ ] **W3.15 Edit.** Edit `MT-PCM650`: change Manufacturer to `Micro Labs Ltd`, **Save**. EXPECTED: "Saved." The Code field is read-only.
- [ ] **W3.16 Switch off and on.** Edit `MT-DOM10`, untick **Active**, Save. Set the filter **Show** to `Switched off`: it is listed with "Switched off". Edit it again, tick Active, Save. EXPECTED: back in the Active list.
- [ ] **W3.17 Branch switch.** Edit `MT-VITD`: under "Available in these branches" untick Hubballi Main, Save. EXPECTED: "Branch availability saved." The row says "Off in 1 branch(es)". Tick it again, Save. (The Dharwad branch is not ticked/changed: you can change only the branches you work in.)

#### W3C. GST: blank is not the same as 0%

- [ ] **W3.18** Below the medicines table find **Medicines without a GST rate**. EXPECTED: it lists `MT-CTZ10` and `MT-DOM10` and also the **three medicines the dev data leaves without a rate on purpose**: Clobetasol cream (`CLOBET`), Folic acid 5 mg (`FOLIC5`) and Iron and Folic acid (`IRON`) (all other dev medicines have 5% or 12%, so the counter works right after `npm run dev:reset`). That is 5 rows (and no medicine that has a rate). Leave the three dev ones blank for the whole test. The hint says the counter will not sell them until a rate is set; 0 is a real rate.
- [ ] **W3.19** Tick **only** `MT-CTZ10` (its checkbox "Select Cetirizine 10 mg Tablet"). EXPECTED: a button **Set GST for 1 selected**. Press it, type `12`, press **Set GST**. EXPECTED: "GST set for 1 medicine." and `MT-CTZ10` leaves the list; `MT-DOM10` and the three dev ones stay (4 rows).
- [ ] **W3.20** In the Medicines table `MT-CTZ10` now shows `12%`. `MT-DOM10` still shows **GST not set**.
- [ ] **W3.21 0% is a real rate.** Edit `MT-DOM10`: type `0` in GST (percent), Save. EXPECTED: the row shows **`0%`** (not "GST not set") and it leaves the missing list. Edit it again, **clear** the box, Save. EXPECTED: back to **GST not set** and back in the missing list. (Leave it blank for now: W9 uses it.)

### W4. Excel uploads (as Mahesh Shetty)

Open **Pharmacy > Medicines > Upload a list**. You reach the page "Upload lists" with a "List" choice (Medicines, Suppliers). You need Excel on your PC.

#### W4A. Medicines upload with one bad row

- [ ] **W4.1** Choose List `Medicines`. Press **Download the sample file** and open it in Excel. Keep the heading row. Fill three rows (keep the headings exactly as in the sample; typical columns: Code, Name, Strength, Unit, Units per pack, GST %):
  1. `MT-IBU400`, `Ibuprofen 400 mg Tablet`, `400 mg`, `Tablet`, `10`, `12`
  2. `MT-DCF50`, `Diclofenac 50 mg Tablet`, `50 mg`, `Tablet`, `10`, `12`
  3. `MT-MET500`, `Metformin 500 mg Tablet`, `500 mg`, `Tablet`, `10`, `twelve` (a bad GST on purpose)

  Save as `medicines-mt.xlsx`.

- [ ] **W4.2** Choose the file, press **Upload and check**. EXPECTED: "Checked. Look at the problems, then approve." and the counts line: **3 rows: 2 can be saved (0 are already as the file says), 1 have problems and are left out.** Under "Rows with problems" row 3 appears with a reason in words that mentions the GST column. Under "Rows that will be saved" the two good rows show "New".
- [ ] **W4.3** Press **Approve**, then **Save to hospital**. EXPECTED: "Saved to the hospital." and "2 rows saved." Open the Medicines page: `MT-IBU400` and `MT-DCF50` are there with GST `12%`; `MT-MET500` is not.
- [ ] **W4.4 Nothing saved before approving.** Upload the same file again, then press **Cancel this upload** instead of approving. EXPECTED: "Cancelled. Nothing was saved."
- [ ] **W4.5 Wrong kind of file.** Try to upload a `.docx` or `.pdf` file. EXPECTED: refused with a calm sentence (not an error page).

#### W4B. Suppliers upload

- [ ] **W4.6** Choose List `Suppliers`, download the sample, fill two rows: `MT-SUP2`, `Deccan Pharma Agencies`, contact `Suresh Naik`, phone `9886033344`, email `suresh@deccan.example.org`; and `MT-SUP3`, `Bad Mail Traders`, email `not-an-email`. Upload and check. EXPECTED: "2 rows: 1 can be saved ..., 1 have problems". Approve and Save. EXPECTED: "1 rows saved." `MT-SUP2` is in the Suppliers tab; `MT-SUP3` is not.
- [ ] **W4.7** Press **Download the list** on Medicines and on Suppliers. EXPECTED: an Excel file downloads each time and contains the rows you made.

### W5. Opening stock import (Dharwad Clinic)

Opening stock is posted once per branch per financial year. Use the second branch so Hubballi stays clean.

- [ ] **W5.1 First-time page.** In the top bar change **Active branch** to **Dharwad Clinic**. Open **Pharmacy > Opening stock**. EXPECTED: the title **Opening stock** and one line: "Use this once, when you start. Tell Hospigo what is already on your shelves so the stock on screen matches the real shelf. It can be done once per branch and financial year." A card **How it works** with three numbered steps (Download the Excel template; Fill it in; Upload and check: "You see a preview first. Nothing is saved until you approve."); the button **Download the Excel template**; the file chooser; **Check the file**; the note "Before you start: add your medicines and suppliers, and set GST on each medicine, so the file can be matched." (the words _medicines_ and _suppliers_ are links); and **Past imports** saying "No opening stock has been loaded for this branch yet."
- [ ] **W5.2** Press **Download the Excel template**. Open it. Fill four rows (use the headings of the template; units are PACK by default):
  1. `MT-PCM650`, batch `DWD-PCM01`, expiry `30/09/2028`, quantity `10`, unit `PACK`, cost `60.00`, MRP `100.00`
  2. `MT-AZT500`, batch `DWD-AZT01`, expiry `31/08/2028`, quantity `4`, unit `PACK`, cost `85.00`, MRP `120.00`
  3. `MT-PCM650`, batch `DWD-PCM00`, expiry **`31/10/2026`** (already past), quantity `5`, unit `PACK`, cost `60.00`, MRP `100.00`
  4. `MT-NOPE`, batch `DWD-X1`, expiry `31/08/2028`, quantity `1`, unit `PACK`, cost `10.00`, MRP `20.00`

  Save as `opening-dharwad.xlsx`.

- [ ] **W5.3** Choose the file, press **Check the file**. EXPECTED: a preview of the file: **2 of 4 rows are ready**, and "2 rows have a problem". Row 3 says "Expired: remove it from the sheet and dispose of it." Row 4 says "No medicine with this code in the medicine list." The approve button is not usable while there are problems. A button **Download only the rows with a problem** is there; press it and check the Excel has rows 3 and 4.
- [ ] **W5.4** Delete rows 3 and 4 from the Excel, save, upload again. EXPECTED: "2 of 2 rows are ready" and "Every row is fine. Approving posts the stock; nothing is posted until you do."
- [ ] **W5.5** Before approving, open **Stock** (same branch). WRITE DOWN: `MT-PCM650` and `MT-AZT500` are not on the shelf (zero or absent).
- [ ] **W5.6** Back in Opening stock press **Approve and post the stock**. EXPECTED: status **Posted**. Open Stock: **`MT-PCM650` 100 tablets** (batch `DWD-PCM01`, expiry 30/09/2028) and **`MT-AZT500` 24 tablets** (batch `DWD-AZT01`, 4 strips of 6).
- [ ] **W5.7** Press **Undo this import** and confirm. EXPECTED: status **Undone**, "The stock it added has been removed." Stock: both medicines are 0 again.
- [ ] **W5.8** Upload the clean file again and **Approve and post the stock** again (allowed after an undo). EXPECTED: Posted; PCM650 100 and AZT500 24 again. **Keep this import** (Dharwad needs this stock in W16).
- [ ] **W5.9** Try to post a second import in this branch and financial year: upload the clean file again and look at the preview. EXPECTED: the message "This branch has already posted its opening stock for this financial year. Undo that import first to post another." Do not undo.
- [ ] **W5.10** Switch **Active branch** back to **Hubballi Main**. Open Opening stock. EXPECTED: no past imports (it is per branch).

### W6. Receiving goods (Hubballi Main, as Mahesh Shetty)

Open **Pharmacy > Stock > Receive goods**. Stock is kept in single units. WRITE DOWN every "Receipt total".

- [ ] **W6.1 Box, strip and the check of totals.** Supplier: search `Karnataka`, choose it. Supplier invoice number `INV-2026-1001`. Received on: today. Add item 1: medicine `MT-PCM650`, Batch number `PCM650A`, Expiry `12/2028`, Received as **Box**, Quantity `2`, Free `0`, Price per box `600`, MRP per pack `100`. Add item 2: `MT-PCM650`, Batch `PCM650B`, Expiry `06/2029`, Received as **Pack**, Quantity `10`, Free `0`, Price per pack `62`, MRP per pack `100`. EXPECTED under the items: item 1 "cost 60.00 per pack, line total 1,200.00"; item 2 "line total 620.00"; **Receipt total 1,820.00**. Press **Save receipt**. EXPECTED: "Goods received. Invoice INV-2026-1001, total ₹1,820.00."
- [ ] **W6.2** Open Stock > On the shelf. EXPECTED: `MT-PCM650` shows **300 tablets in all** (200 in batch A, 100 in batch B). WRITE DOWN: 300.
- [ ] **W6.3 Same invoice twice.** Receive again with supplier `MT-SUP1`, invoice `INV-2026-1001`, any item. EXPECTED: refused (the same number from the same supplier cannot be entered twice in a financial year). Cancel.
- [ ] **W6.4 Strip level.** New receipt: `MT-SUP1`, invoice `INV-2026-1002`. Items: `MT-AZT500`, batch `AZT500A`, expiry `10/2028`, Received as **Pack**, quantity `10`, price per pack `85`, MRP `120`. `MT-ALZ025`, batch `ALZ025A`, expiry `10/2028`, **Pack**, quantity `5`, price `36`, MRP `60`. `MT-MOR10`, batch `MOR10A`, expiry `09/2028`, **Pack**, quantity `4`, price `150`, MRP `250`. `MT-PAN40`, batch `PAN40A`, expiry `10/2028`, **Pack**, quantity `3`, price `90`, MRP `150`. EXPECTED totals: AZT500 850.00, ALZ025 180.00, MOR10 600.00, PAN40 270.00; **Receipt total 1,900.00**. Save. EXPECTED: "Goods received. Invoice INV-2026-1002, total ₹1,900.00."
- [ ] **W6.5** Stock shows: AZT500 **60** tablets, ALZ025 **50**, MOR10 **20** ampoules, PAN40 **30**. WRITE DOWN all four.
- [ ] **W6.6 Single-unit level.** New receipt: `MT-SUP1`, invoice `INV-2026-1003`. Item: `MT-CTZ10`, batch `CTZ10A`, expiry `11/2028`, Received as **Unit**, quantity `50`, price per unit `3`, MRP per pack `40`. EXPECTED: "cost 30.00 per pack, line total 150.00", Receipt total 150.00. Save. Stock: `MT-CTZ10` **50** tablets.
- [ ] **W6.7** Another receipt: invoice `INV-2026-1004`, `MT-DOM10`, batch `DOM10A`, expiry `11/2028`, **Pack**, quantity `2`, price per pack `25`, MRP per pack `45`. EXPECTED: total 50.00. Save. Stock: `MT-DOM10` **20**.
- [ ] **W6.8 A near-expiry and an expired batch.** New receipt `INV-2026-1005`: `MT-VITD`, batch `VITD01`, expiry `12/2028`, **Pack**, quantity `5`, price per pack `80`, MRP `130`; then a second item `MT-VITD`, batch `VITD02`, expiry = **about two months from today** (for example `02/2027` if today is December 2026), **Pack**, quantity `2`, price `80`, MRP `130`; then a third item `MT-VITD`, batch `VITD00`, expiry = **last month** (for example `11/2026`), Pack, quantity `1`, price `80`, MRP `130`. EXPECTED while typing: the third item shows the warning "This expiry date has passed." Total **640.00** (8 packs x 80). Press **Save receipt**. If the screen refuses an expired date, write that in the Results Log, remove the third item, save, and use an expired batch from the showcase stock (filter Expired) for W15.
- [ ] **W6.9** Stock for `MT-VITD`: on hand **32** capsules in all (20 + 8 + 4). WRITE DOWN: 32.
- [ ] **W6.10 Warnings.** Start a receipt, medicine `MT-PCM650`, batch `PCM650A`, expiry `12/2028`, Pack, quantity `1`, price `60`, MRP `100`. EXPECTED: the warning "This batch is already in stock; the quantity is added to it." Change MRP to `110`. EXPECTED: "The MRP is not the same as the existing batch." Change MRP to `50` and price `60`: "The MRP is below the cost. Check the prices." Cancel the receipt (do not save).
- [ ] **W6.11 Batch history.** Stock > Batches: open batch `PCM650A`. EXPECTED: facts (Expiry 31/12/2028, On the shelf 200, MRP 100.00, Cost per pack 60.00) and a History row for the receipt with +200 and balance 200.
- [ ] **W6.12 Correct a batch.** In that batch window, "Correct this batch": Direction **Take out**, quantity `0`, reason empty, press **Save correction**. EXPECTED: "Type a whole number above zero." Quantity `1`, reason empty: "Type the reason." Then Direction **Add**, quantity `1`, reason `Counting error` and save: EXPECTED "Correction saved." and the batch shows 201. Now correct it back: **Take out**, quantity `1`, reason `Counting error reversed`. EXPECTED: batch back to 200, history has both rows.

### W7. Stock overview, low stock, near expiry, doctor hint

- [ ] **W7.1** Stock > filter **Low stock** (Filter box on the shelf view). EXPECTED: `MT-CTZ10` (50 on the shelf, reorder level 60) is listed as **Low**; `MT-PCM650` (300 against 50) is not.
- [ ] **W7.2** On the Medicines page the **Missing GST** panel still lists `MT-DOM10`. On **Pharmacy > Dashboard** (Mahesh): the card "Low stock" counts `MT-CTZ10` among others (write down the number; the showcase stock may add more) and "Needs attention" says "4 medicines have no GST rate" (`MT-DOM10` and the three dev ones: Clobetasol cream, Folic acid 5 mg, Iron and Folic acid) with a **Set GST** button that opens the Medicines list at the box "Medicines without a GST rate".
- [ ] **W7.3** Stock filter **Expiring soon**. EXPECTED: `MT-VITD` batch `VITD02` (about 80 days left) is listed with "N days left" (N is about 80). Filter **Expired**: batch `VITD00` shows "expired ... days ago".
- [ ] **W7.4** Open **Settings > Pharmacy > Stock and expiry**. Find "Days before expiry". Change `90` to `30`, Save. EXPECTED: "Saved." Filter Expiring soon: `VITD02` is gone from the list (more than 30 days left). Set it back to `90` (in Settings > Pharmacy > Stock and expiry), Save: it returns.
- [ ] **W7.5** On the Pharmacy dashboard press the card **Expiring soon**. EXPECTED: the Stock page opens.
- [ ] **W7.6 Doctor hint (the ready-made Doctor role, nothing extra to set up).** The hint needs a visit in consultation, so do steps **W8.1, W8.2 and W8.3** now (register the patient, take the visit, the doctor presses **Start consultation**), then come back here. As **Dr. Vinayak Hegde**, in the Prescription box press **Add medicine**, search `Paracetamol 650`, pick it. EXPECTED under it: **"In stock here: ..."** with the quantity (**300** tablets at this moment). It shows a quantity only, never a price or a batch.
- [ ] **W7.7** Pick `Domperidone 10`. EXPECTED: "In stock here: ..." **20** tablets. Pick `Ibuprofen 400` (made by the upload, no stock): **"Not in stock here"**. Press **Remove** on all the rows so W8.4 starts with an empty box.
- [ ] **W7.7b Same medicine in stock.** The medicine master has a field **Composition** (the generic name). As **Mahesh Shetty** open **Pharmacy > Medicines**, find `Paracetamol 650` and note its **Composition** and **Strength** exactly. Edit `Ibuprofen 400 mg Tablet` (no stock): type the same text in **Composition** and the same in **Strength**, Save. As the doctor open the consultation page, **Add medicine**, pick `Ibuprofen 400 mg Tablet`. EXPECTED: **"Not in stock here"** and under it **"Same medicine in stock: ..."** naming `Paracetamol 650` (brand names only, no quantity, no price, no batch). Pick `Domperidone 10` or any in-stock medicine: no "Same medicine" line. Then, as Mahesh, empty the **Composition** of `Ibuprofen 400 mg Tablet` again and Save. (If `Paracetamol 650` has no Composition text, write down "no composition" in the Results Log and skip the rest of this step.) Remove the rows.
- [ ] **W7.8 Taking the permission off hides the hint.** The Doctor role is an ordinary role that can be edited. As **Ramesh Kulkarni**: **Settings > Roles**, open the role **Doctor**, press **Edit**, untick **`pharmacy.stock.check`**, **Save**. (If the screen refuses to change the ready-made Doctor role, instead press **Add role**, start from **Doctor**, untick the same permission, Save, and give that role to Dr. Vinayak Hegde in place of **Doctor** under **Settings > Staff > Edit**.) As the doctor reload the consultation page, press **Add medicine**, pick a medicine: EXPECTED no "In stock here" line (and no "Same medicine" line). Then, as Ramesh, **tick it back** (or give the doctor the **Doctor** role again) and Save: the doctor needs it in W8. Reload as the doctor: the hint is back. Remove the row again.

### W8. Prescription flow

#### W8A. Doctor writes a prescription

(If you already did W8.1 to W8.3 inside W7.6, tick them here and go on with W8.4.)

- [ ] **W8.1** As **Anitha Gowda** (Receptionist) open **Patients > Register** (new patient). Full name `Savitha Hiremath`, press **Age**, Age in years `46`, Phone `9845012345`, press **Register**. EXPECTED: the patient page opens.
- [ ] **W8.2** On the patient page press **New visit**, choose the doctor **Vinayak Hegde**, press **Take cash**. EXPECTED: a receipt page with a token (T and a number) and "Paid".
- [ ] **W8.3** As **Dr. Vinayak Hegde** open **OPD > Queue**, open the visit of Savitha Hiremath, press **Start consultation**. Symptoms `Fever and cough for three days`, Diagnosis `Viral fever`.
- [ ] **W8.4** In the Prescription box press **Add medicine** four times and fill (pick each from the list; each shows "In stock here"):
  1. `Paracetamol 650 mg Tablet`: Dose `1 tablet`, Frequency `Three times a day`, Duration `5 days` (15 tablets)
  2. `Cetirizine 10 mg Tablet`: Dose `1 tablet`, Frequency `At night`, Duration `5 days` (5 tablets)
  3. `Azithromycin 500 mg Tablet`: Dose `1 tablet`, Frequency `Once a day`, Duration `3 days` (3 tablets)
  4. `Vitamin D3 60000 IU Capsule`: Dose `1 capsule`, Frequency `Once a week`, Duration `8 weeks` (the frequency cannot be read as a number a day)

  Then press **Not in the list? Type the name** on a fifth row: `Herbal cough syrup`, Dose `10 ml`, Frequency `Twice a day`, Duration `5 days`.

- [ ] **W8.5** Press **Review and complete**, then **Complete**. EXPECTED: "This consultation is completed." and a link **Print prescription**.
- [ ] **W8.6** Press **Print prescription**. EXPECTED: a slim prescription with the patient name and the five medicines, no diagnosis (the pharmacy copy has no diagnosis). Close it.

#### W8B. The pharmacy inbox

- [ ] **W8.7** As **Mahesh Shetty** open **Pharmacy > Prescriptions**. EXPECTED: a card for **Savitha Hiremath** with the token, "Dr. Vinayak Hegde", "5 of 5 medicines still to give", **Expires in 3 days** (the window is 3 days).
- [ ] **W8.8** Search `Savitha`, then search her phone `9845012345`, then search her token. EXPECTED: found each time. Search `zzzz`: "No prescription matches. Change the search or the filter."
- [ ] **W8.9** Press **Open prescription**. EXPECTED: patient, UHID, phone, doctor, "Stays open 3 days (an admin setting)", and the five lines. The unlisted one says "Not in the medicine list". A note says opening or printing is recorded.
- [ ] **W8.10** Press **Print prescription**. EXPECTED: the print page opens with the patient and the medicines. Close it.
- [ ] **W8.11** Mark the `Herbal cough syrup` line with the Mark box as **Bought outside** (use the Mark choice on that line). EXPECTED: the line status changes; the card now says "4 of 5 medicines still to give". Mark it back to Pending.
- [ ] **W8.12** Switch the view **Show** to **Who opened what** (needs the settings right: Mahesh has it). EXPECTED: rows for "Opened" and "Printed" with your name and the patient.
- [ ] **W8.13 The 3-day window.** Open **Settings > Pharmacy > Prescriptions**: the setting **Days a prescription stays open** is `3`. Type `0`: EXPECTED "Type a whole number of days from 1 to 30." Type `31`: same message. Leave `3`.
- [ ] **W8.14** Set the filter to **All, with expired**. EXPECTED: old prescriptions of the showcase history (about 3 days old or more) appear with the status **Expired**; today's one shows "Expires in 3 days". Set the filter back to Open: the expired ones are gone.

#### W8C. Bill this

- [ ] **W8.15** Open Savitha's prescription again and press **Bill this**. EXPECTED: the Counter opens with a blue banner "Prescription of Savitha Hiremath, doctor Vinayak Hegde. Check the quantities and make the bill." The basket holds **four** lines:
  1. Paracetamol 650 mg Tablet: unit **tablet**, quantity **15**
  2. Cetirizine 10 mg Tablet: unit **tablet**, quantity **5**
  3. Azithromycin 500 mg Tablet: unit **strip**, quantity **1** (3 tablets are asked, the medicine is not sold loose, so one whole strip)
  4. Vitamin D3 60000 IU Capsule: unit **strip**, quantity **1**

  The banner also says: "The prescription does not say how many for: Vitamin D3 60000 IU Capsule. They start at one; set the quantity." and, under it, a box **Not on this bill:** with one line: "Herbal cough syrup: not in the medicine list." Each line under the medicine name says what the doctor wrote, for example "Prescribed: 1 tablet, Three times a day, 5 days = 15 tablets".

- [ ] **W8.16** Change the Paracetamol quantity to `16`, then back to `15`. EXPECTED: the pharmacist can change it; the bill is worked out again each time.
- [ ] **W8.17** Check the lines before paying. EXPECTED: Paracetamol Amount **150.00** (Rate 9.52, GST 5%); Cetirizine Amount **20.00** (Rate 3.57, GST 12%); Azithromycin Amount **120.00** (Rate 107.14, GST 12%); Vitamin D3 Amount **130.00** (Rate 116.07, GST 12%). Totals: "Amount before GST **383.93**", "GST **36.07**", "To pay **420.00**". (A difference of one paisa: write both numbers.)
- [ ] **W8.18** Press **Full amount** under Cash. Press **Make the bill**. EXPECTED: "Bill made", a bill number (WRITE DOWN: first bill of the pharmacy, probably `PB/2026-27/00001`), Total 420.00, Paid 420.00.
- [ ] **W8.7b The doctor's title shows once.** On that card, and on the dashboard list "Prescriptions waiting", and on the counter banner of the prescription, the doctor is written **Dr. Vinayak Hegde**. EXPECTED: never "Dr Dr. Vinayak Hegde". (A name that is stored without the title would show it added once.)
- [ ] **W8.19** Open **Pharmacy > Prescriptions** and open Savitha's prescription. EXPECTED: the lines for Paracetamol, Cetirizine, Azithromycin and Vitamin D3 show **Given** (or "Partly given"); the card says "1 of 5 medicines still to give" (the unlisted syrup).
- [ ] **W8.20** Stock now (WRITE DOWN and compare): `MT-PCM650` **285** (300 - 15), `MT-CTZ10` **45**, `MT-AZT500` **54**, `MT-VITD` on hand **28** (32 - 4; the sellable batch VITD01 has 16 left).
- [ ] **W8.21** Open **Pharmacy > Bills** and find this bill by its number. Keep it: it is the first bill of the day (called **P1** in the cross-checks).

- [ ] **W8.21 Bill this on the ready-made prescription (dev data).** Sign in as **Lakshmi Prabhu**. Open **Pharmacy > Prescriptions** and open the prescription of **Vasanthi Bhat** (made by `npm run dev:reset`: Glimepiride 1 mg, Atorvastatin 10 mg, Domperidone 10 mg). EXPECTED: the lines read "1 tablet", "Once a day", "15 days", then a column **Whole course** "15 tablets", the same for Atorvastatin, and for Domperidone "1 tablet", "Three times a day", "10 days", "30 tablets". Press **Bill this**. EXPECTED: the counter opens with **three lines**: Glimepiride 1 mg **15** tablets, Atorvastatin 10 mg **15** tablets, Domperidone 10 mg **30** tablets, each with "Prescribed: ..." under its name, and **no** "Not on this bill" box. Change one quantity and change it back. **Do not make this bill** (it would change the worked totals of section 5): press **Clear the basket**.
- [ ] **W8.22 Units and the words of the screens.** In the same prescription list a card for a prescription with ONE medicine reads "1 of 1 medicine still to give" (not "medicines"); "All 1 medicine dealt with" when it is done. Anywhere in Pharmacy a count of exactly 1 uses the singular ("1 day left", "1 credit note", "1 prescription waiting").
- [ ] **W8.23 What the dev prescriptions look like.** Look at a few other prescriptions of the dev data: tablets and capsules say "1 tablet" or "1 capsule", a syrup is in ml ("5 ml" or "10 ml"), an inhaler in puffs, drops in drops. Never "5 ml" for a tablet. Frequencies are ones a pharmacy can count (Once a day, Twice a day, Three times a day, At night).

### W9. The counter

Use **Lakshmi Prabhu** (Pharmacist, private window) for all bills called B1 to B10 and C1 (credit, W12). No shift is needed: shifts are hidden from the screens (the rule "sell only inside an open shift" is off).

- [ ] **W9.1 The counter opens.** On **Pharmacy > New sale** (the page title is **New sale**) the counter opens with no "Your shift" strip and no "Open shift" form. EXPECTED: you can search a medicine at once. The Customer box has a three-way switch **Walk-in | Saved customer | Staff or IPD** (Walk-in is chosen: only the name and phone boxes show). Press **Saved customer**: the walk-in boxes go and a search box shows. Press **Staff or IPD**: the same search box lists people who may buy on credit. Switching clears a chosen customer. Doctor, Coupon and Discount stay in every mode. Go back to **Walk-in**. The "Bill on a department" tick sits on the same line as its label.
- [ ] **W9.2 Search.** In "Find a medicine" type `par`. EXPECTED: a list with Paracetamol 650 mg Tablet showing "285 in stock" (or the units) and "MRP 100.00 a pack". Press Enter: the first match is added to the basket as 1 **strip**.
- [ ] **W9.3 B1: one strip, cash.** The line shows Rate **95.24**, GST **5%**, Amount **100.00**; "Amount before GST 95.24", "GST 4.76", "To pay 100.00". Cash: press **Full amount**. Press **Make the bill**. EXPECTED: "Bill made", total 100.00, Paid 100.00. WRITE DOWN the bill number (B1) and stock: `MT-PCM650` **275**.
- [ ] **W9.4** Press **Print the bill** on the done screen. EXPECTED: a print page opens in a new tab (checked in W10). Close it. Press **New sale**.
- [ ] **W9.5 B2: loose tablets (the Sukshema line).** Search `par`, add Paracetamol. Change **Unit** to `tablet`, **Quantity** to `5`. EXPECTED: Rate **9.52**, GST **5%**, Amount **50.00**; "Amount before GST 47.62", "GST 2.38", "To pay 50.00". Pay cash full, Make the bill. WRITE DOWN: bill number (B2), stock **270**.
- [ ] **W9.6 B3: strips and tablets, split payment.** New sale. Search `par`, press Enter (1 strip). Change **Unit** to `tablet` and **Quantity** to `3`. Search `par` again and press Enter: a **second line** appears (1 strip). Set its Quantity to `2`. EXPECTED: 3 tablets Amount **30.00** and 2 strips Amount **200.00**; "Amount before GST 219.05", "GST 10.95", "To pay **230.00**". In Payment type Cash `130` and UPI `100`. A "Reference for UPI" box shows: type `UPI2026120801`. EXPECTED: Paid 230.00, nothing left on credit. Make the bill. WRITE DOWN: the bill number (B3) and stock **247** (270 - 23).
- [ ] **W9.7 UPI without reference.** New sale, one strip of Paracetamol, UPI `100` and **no** reference, Make the bill. EXPECTED: refused with a sentence asking for the reference. Clear the basket.
- [ ] **W9.8 Paying too little as a walk-in.** One strip, Cash `50`. EXPECTED: "Left on credit 50.00 - Needs a customer with credit allowed." and Make the bill is refused with a sentence that a walk-in cannot owe. Paying more than the bill (Cash `150`): "The payments are more than the bill." Clear the basket.
- [ ] **W9.9 B4: price change with a reason.** New sale, one strip Paracetamol. Press **Price and discount** under the line. Type "New price for one strip" `90`. EXPECTED: a box "Why the price is changed" appears. Press Make the bill without a reason: "A reason is needed for the price change or discount." Type reason `Damaged outer carton`. EXPECTED: the line shows the badge **Price changed**, Amount **90.00** ("Amount before GST 85.71", "GST 4.29", "To pay 90.00"). Try a price **above** the MRP (`120`): EXPECTED refusal (a price above the printed MRP is not allowed). Back to `90`, pay cash, Make the bill. WRITE DOWN bill number (B4), stock **237**.
- [ ] **W9.10 The pharmacist has no bill discount.** In the Customer box there is no "Discount on the whole bill" box, no department tick and (check) no way to type a discount on a line: "Price and discount" shows only the price. EXPECTED (that is the pharmacist's role).
- [ ] **W9.11 B5: UPI, 12% GST.** New sale: Azithromycin 500 mg Tablet, 1 strip. EXPECTED: Rate **107.14**, GST **12%**, Amount **120.00**; "Amount before GST 107.14", "GST 12.86". UPI `120`, reference `UPI2026120802`. Make the bill. WRITE DOWN B5, stock `MT-AZT500` **48** (54 - 6).
- [ ] **W9.12 B6: Schedule H1 needs the register.** New sale: Alprazolam 0.25 mg Tablet, 1 strip (the line shows the badge **Register**). Cash full. Make the bill. EXPECTED: the dialog **Register of Schedule H1 and X medicines**. Press **Save and make the bill** with empty boxes: "Enter the patient name and address, the doctor name and registration number, and the date of the prescription." Fill: Patient name `Rajesh Kamath`, Age `52`, Address `45 Vidyanagar, Hubballi`, Phone `9886012345`, Doctor name `Dr Prakash Hegde`, Doctor registration number `KMC41234`, Date of the prescription = today. Press **Save and make the bill**. EXPECTED: Bill made, total **60.00** ("Amount before GST 53.57", "GST 6.43"). WRITE DOWN B6, stock `MT-ALZ025` **40**.
- [ ] **W9.13 B7: Schedule X.** New sale: Morphine Sulfate 10 mg Injection, 1 pack (5 ampoules). EXPECTED: badge **Register**, Amount **250.00** ("Amount before GST 238.10", "GST 11.90"). Fill the register for patient `Gangamma Naik`, age `67`, address `2 Station Road, Dharwad`, doctor `Dr Meenakshi Iyer`, registration `KMC50077`, date today. Pay cash full. WRITE DOWN B7, stock `MT-MOR10` **15** ampoules.
- [ ] **W9.14 Missing GST is refused.** New sale: search `domp`. EXPECTED: the result for `MT-DOM10` is greyed out with **GST not set** (it has 20 tablets in stock); you cannot add it. Search `vita` and `ceti`: they can be added. Search `ibu` (Ibuprofen 400 mg Tablet, made by the upload, no stock): greyed with **Out of stock**. **Press** each greyed result (or press Enter on it): nothing is added, and a red sentence says why: "... its GST rate is not set." (as Mahesh, with a **Set GST** link to the Medicines list; as Lakshmi: "Ask your pharmacy admin to set the GST rate.") or "... is out of stock at this branch." Also try `folic`: greyed with **GST not set** (a dev medicine that is left without a rate on purpose).
- [ ] **W9.15 B8: change batch.** New sale: Paracetamol, 1 strip. Under the line press **Change batch**. EXPECTED: a list "Batch" with: "Automatic (earliest expiry first)", "PCM650A, expires 31/12/2028, N in stock", "PCM650B, expires 30/06/2029, 100 in stock" (N is 137 at this point: 200 - 63). No batch inside the 3-month stop window is listed. Choose **PCM650B**. EXPECTED: the line now says "Batch PCM650B · Expires 30/06/2029". Pay cash full, Make the bill. EXPECTED: Bill made 100.00. WRITE DOWN B8. Stock: batch A **137**, batch B **90**, total **227**.
- [ ] **W9.16 Expiry stop window.** New sale: `Vitamin D3`. In the basket press **Change batch**. EXPECTED: only `VITD01` is listed (the near-expiry `VITD02` and the expired `VITD00` are not offered). Set quantity `6` strips. EXPECTED: the line refuses it with a sentence about stock (only 4 packs, 16 capsules, can be sold although 28 are on hand). Clear the basket.
- [ ] **W9.17 B9: two quick clicks = one bill.** New sale: Azithromycin, 1 strip, Cash full. Double-click **Make the bill** quickly. EXPECTED: one "Bill made". Bills list later shows one bill (check in W10). WRITE DOWN B9. Stock `MT-AZT500` **42**.
- [ ] **W9.18 B10: lost answer, Check again.** New sale: Azithromycin, 1 strip, Cash full. Open the browser developer tools (F12) > Network, set throttling to **Offline** right after you press **Make the bill** (press the button, then at once switch Offline), then switch back to **No throttling**. EXPECTED: the message "No answer came back, so the bill may already be made. Do not close this page..." The basket is **locked** (search, lines, customer and payment boxes cannot be edited; Clear the basket is disabled) and the button now says **Check again**. Press **Check again**. EXPECTED: "Bill made" and the line "This bill was already made; nothing was added twice." (or the first press succeeded). WRITE DOWN B10. Then open **Bills / My bills**: exactly **one** new bill for this sale. Stock `MT-AZT500` **36**.
      If your timing fails (the bill went through normally), just note it and repeat once with Offline set a little earlier.
- [ ] **W9.19** WRITE DOWN: bills made so far by Lakshmi: B1 to B10 = 10 bills (C1 comes in W12). They are used by the Day collection (W18 and 5.2.7).
- [ ] **W9.20 Stock after the counter (compare with what you wrote).** `MT-PCM650` **227** (137 + 90), `MT-CTZ10` **45**, `MT-AZT500` **36**, `MT-ALZ025` **40**, `MT-MOR10` **15**, `MT-PAN40` **30**, `MT-VITD` on hand **28**, `MT-DOM10` **20**.

### W10. Bills and printing

- [ ] **W10.1** As **Mahesh Shetty** open **Pharmacy > Bills**. EXPECTED: all bills of today, newest first: P1 and B1 to B10 (11 bills so far). Search the number of B3 in "Search by bill number": one bill.
- [ ] **W10.2** Open **B3**. EXPECTED: made by Lakshmi Prabhu with the date as DD/MM/YYYY; lines: "2 strips" Amount 200.00 and "3 tablets" Amount 30.00 with Rate 95.24 per strip (per strip rate before GST) and 9.52 per tablet; Payments: Cash 130.00, UPI 100.00 (Ref UPI2026120801); totals: Amount before GST 219.05, GST 10.95, Total 230.00, Paid 230.00, Left to pay 0.00.
- [ ] **W10.3** On B3 press **Print**, then **A4**. EXPECTED: the print page shows the header of the **branch** profile (Hubballi Health Pharmacy, address, phone, GST number 29FGHIJ5678K1Z2, both licences), never the hospital name; the bill number, the date, the table Qty, Particulars, Batch, Exp, Rate, GST%, Amount; the totals; the footer `Thank you. Get well soon.`; "Billed by Lakshmi Prabhu". B3 was never printed before, so there is **no DUPLICATE** mark.
- [ ] **W10.4** Go back and print B3 again (A4). EXPECTED: the word **DUPLICATE** appears on the sheet. B1 was printed once at W9.4: printing it now also shows DUPLICATE.
- [ ] **W10.5** On B3 choose **A5**: the same bill in the narrower layout. Choose **Plain text**: monospace text, never wider than its box, columns lined up (80 characters per line), DUPLICATE shown.
- [ ] **W10.6** Open **P1**. EXPECTED: "Made by Mahesh Shetty", Doctor `Dr Vinayak Hegde`, Patient **Savitha Hiremath** (the prescription brought the patient).
- [ ] **W10.7 My bills.** As **Lakshmi Prabhu** open **Pharmacy > Bills**. EXPECTED: the title is **My bills**, only B1 to B10 (10 bills), not P1. She cannot open P1 by address (try the bill link of P1 if you copied it: "not found").
- [ ] **W10.8** In the Bills filters use From/To = today, Payment `All`; press **Clear filters**. EXPECTED: works, list returns.

### W11. Returns

Do these as Lakshmi Prabhu (she has the right to return). The three credit notes are hers (they appear under her name in the Day collection).

- [ ] **W11.1 R1: return one strip, back on the shelf.** Open bill **B1** and press **Return**. EXPECTED: page "Return items of a bill" with the bill line "Sold 1 strip". Return in `strip`, Quantity `1`, What happens: **Back on the shelf**, Why `Customer changed the mind`. Press **Continue**. EXPECTED: "The refund is 100.00. Say how it is given." Cash: **Full amount** (100.00). Press **Make the return**. EXPECTED: "Return made", "Credit note CN/2026-27/00001", "Value of the return: 100.00", "Refunded: 100.00". WRITE DOWN the credit note number (R1). Stock `MT-PCM650` **237** (227 + 10); batch A 147.
- [ ] **W11.2** Press **Print the credit note**. EXPECTED: header of the branch profile, "Against bill" = B1, lines, "Credit note value 100.00", "Refunded 100.00".
- [ ] **W11.3 Return more than was sold.** Open B1 again, Return. EXPECTED: "Everything on this bill has been returned." (nothing left). Open B2 (5 tablets) instead: Quantity `6` tablets, reason `Test`, Continue. EXPECTED: refused with a sentence saying how many are left (5).
- [ ] **W11.4 R2: damaged tablets are written off.** Open **B3**, Return. Return in `tablet`, Quantity `3`, What happens **Damaged: written off**, Why `Strips arrived wet`. Continue. EXPECTED: "The refund is 30.00". Refund in Cash `30`. Make the return. EXPECTED: Credit note value 30.00, Refunded 30.00. WRITE DOWN R2. Stock `MT-PCM650` stays **237** (the damaged tablets do not go back on the shelf).
- [ ] **W11.5 R3: a wrong refund is refused.** Open **B2**, Return. Return in `tablet`, Quantity `1`, **Back on the shelf**, Why `Wrong strength`, Continue. EXPECTED: the refund is **10.00**. Type Cash `8` and press **Make the return**. EXPECTED: refused: "The refund must be exactly 10.00." Change it to `10` and **Make the return**. EXPECTED: credit note value 10.00. WRITE DOWN R3. Stock `MT-PCM650` **238**.
- [ ] **W11.6** As **Mahesh Shetty** open **Pharmacy > Returns**. EXPECTED: three credit notes (R1 100.00, R2 30.00, R3 10.00) with date, bill number, reason, total, refunded, each with **Print**. Search by one credit note number: one found.

### W12. Credit and dues

- [ ] **W12.1** As **Mahesh Shetty** open **Pharmacy > Customers > Add a customer**. Type of customer **Staff**. In "Find the staff member" type `Kav`. (The label says "name or staff code": the search matches those two.) The person list is a search made for the pharmacy: it needs only the customer right, not the staff-list right. EXPECTED: the list shows `Kavitha Nayak` with her **staff code** beside the name (for example NU002) and **no email and no phone**. Choose her. Tick **Credit allowed**, Credit limit `150`. Press **Save**. EXPECTED: "Saved." The list shows Kavitha Nayak, Staff, credit **Allowed, limit 150.00**.
      (The admin does not need the staff-list right for this search.)
- [ ] **W12.2** Add an **IPD** customer: Name `Mr Basavaraj Patil`, IPD admission number `ADM-2026-0142`, Credit allowed ticked, limit empty. EXPECTED: saved; credit shows "hospital limit". Add a **Walk-in** customer `Ramya Shetty` phone `9845077777`: the Credit allowed box is not available for walk-in or OPD patients.
- [ ] **W12.3 C1: sale on credit.** As **Lakshmi Prabhu**: New sale, one strip Paracetamol. In "Find a customer" type `Kav` and choose Kavitha Nayak (the box says Credit allowed, limit 150.00). Leave payments empty. EXPECTED: "Left on credit 100.00". Make the bill. EXPECTED: "Bill made", Paid 0.00, **"Left on credit 100.00"**. WRITE DOWN C1. Stock `MT-PCM650` **228**.
- [ ] **W12.4 The limit stops the second sale.** New sale, one strip Paracetamol, customer Kavitha Nayak again, no payment, Make the bill. EXPECTED: refused with a sentence that shows the amounts, including **150.00** (limit) and **100.00** (already owed). No bill is made. Clear the basket.
- [ ] **W12.5** Same sale but pay **60 in cash** and leave the rest on credit (100 owed + 40 new = 140, under the limit 150). EXPECTED: "Left on credit 40.00". Make the bill. EXPECTED: Bill made, Paid 60.00, left on credit 40.00. **C2.** WRITE DOWN C2. Kavitha now owes **140.00**. Stock `MT-PCM650` **218**.
- [ ] **W12.6 Dues.** Open **Pharmacy > Dues**. EXPECTED: Kavitha Nayak, Owes **140.00**, 2 bills, columns for ageing: Up to 30 days **140.00**. Press **Download as Excel**: a file downloads and holds the same.
- [ ] **W12.7 Take a payment.** Open Kavitha's dues. EXPECTED: "Open bills" listing C1 (owes 100.00) and C2 (owes 40.00). Press **Take a payment**. Cash `20`, UPI `40` with reference `UPI2026120803` (taking 60.00). EXPECTED under "This payment goes to" (oldest bill first): C1 `60.00` "part paid". Press **Take the payment**. EXPECTED: "Payment taken. Receipt PR/2026-27/00001". She now owes **80.00** (C1 40.00, C2 40.00). WRITE DOWN: 20.00 in cash and 40.00 in UPI.
- [ ] **W12.8** Press **Print** on the receipt. EXPECTED: the receipt page with the profile header, "Received from Kavitha Nayak", the rows Cash 20.00 and UPI 40.00 and **Total received 60.00**.
- [ ] **W12.9** Pay more than owed: Take a payment, Cash `500`. EXPECTED: "More than what is owed." Cancel.
- [ ] **W12.10** Customers > Kavitha > **Purchases**. EXPECTED: C1 and C2 with payment status "Part paid"; "Owes 80.00".

### W13. Offers and discounts (as Mahesh Shetty)

- [ ] **W13.1 Automatic offer.** **Pharmacy > Offers > Add an offer**. Name `Monsoon cold relief`, Kind **Percent of the price**, Percent `10`, First day = today, Last day = 30 days from today, The offer is for **Chosen medicines**, add `Cetirizine 10 mg Tablet`, How it is given **Automatically at the counter**. Save. EXPECTED: listed "10% off", "Automatic", "On".
- [ ] **W13.2** At the counter (admin: **New sale**): Cetirizine 10 mg Tablet, 1 strip. EXPECTED: "Offer: Monsoon cold relief", Discount **4.00**, Amount before discount 40.00, "To pay **36.00**" ("Amount before GST 32.14", "GST 3.86"). Pay cash full, Make the bill. WRITE DOWN **A1** (admin bill 1) = 36.00. Stock `MT-CTZ10` **35**.
- [ ] **W13.3 Coupon offer.** Add an offer: Name `Festive five`, Kind **Fixed amount off the bill**, Amount `5`, dates as before, For **Every medicine**, How **When a coupon code is typed**, Coupon code `FEST5`, Most times it can be used `1`. Save. EXPECTED: listed "5.00 off", "Coupon FEST5".
- [ ] **W13.4** New sale: Paracetamol 1 strip, Coupon code `FEST5`. EXPECTED: "Offer: Festive five", discount **5.00**, "To pay **95.00**" ("Amount before GST 90.48", "GST 4.52"). Pay cash, Make the bill. WRITE DOWN **A2** = 95.00. Stock `MT-PCM650` **208** (218 - 10).
- [ ] **W13.5 The coupon is used up.** New sale: Paracetamol 1 strip, Coupon code `FEST5`. EXPECTED: a sentence that the coupon has been used up; no discount. Wrong code `ABC123`: a sentence that the coupon was not found. Clear.
- [ ] **W13.6 The offer is locked after use.** Edit `Monsoon cold relief`. EXPECTED: a note "This offer has been used 1 times (discount given 4.00). The kind, amount, medicines and coupon cannot change any more; the name, dates, limits and on/off can." The percent box is read-only.
- [ ] **W13.7 Switch off.** Switch `Monsoon cold relief` **off** (untick **On** in Edit, Save). New sale with Cetirizine 1 strip: no offer, To pay **40.00** (do not bill it: Clear the basket). Switch it **on** again.
- [ ] **W13.8 Ad-hoc discounts.** New sale as admin: Paracetamol 2 strips (200.00). "Discount on the whole bill (rupees)" `20`, "Why the discount is given" `Regular customer`. EXPECTED: To pay **180.00** ("Amount before GST 171.43", "GST 8.57"). Make the bill with cash. WRITE DOWN **A3** = 180.00. Stock `MT-PCM650` **188**.
- [ ] **W13.9 A reason is needed.** New sale, one strip, discount `10` and no reason, Make the bill. EXPECTED: "A reason is needed for the price change or discount." Clear.
- [ ] **W13.10 Line discount.** In "Price and discount" on a line there is also "Discount on this line (rupees)". Type `5` and reason: it works; do not bill it. Clear.
- [ ] **W13.11 The pharmacist.** As **Lakshmi Prabhu** open the counter: the **Coupon code** box is there (she may apply a coupon) but there is no "Discount on the whole bill" box, and the **Offers** item does not exist in her menu.

### W14. Department supply (as Mahesh Shetty)

- [ ] **W14.1** New sale: Azithromycin 500 mg Tablet, 1 strip. In the Customer box tick **Medicines go to a hospital department**. EXPECTED: the text "The patient pays this bill. The medicines are given to the department named here." Department `Operation Theatre`. Pay cash full (120.00), Make the bill. WRITE DOWN **A4** = 120.00. Stock `MT-AZT500` **30**.
- [ ] **W14.2** Open the bill. EXPECTED: "Given to department: Operation Theatre". Print it: the sheet says "Paid by patient, given to hospital department Operation Theatre". In the Bills list the kind says "Given to department".
- [ ] **W14.3** New sale, department box ticked, department name **empty**, Make the bill: "Enter the department name." Clear.
- [ ] **W14.4** Open **Pharmacy > To departments**. EXPECTED: "Given to departments": Operation Theatre, Bills **1**, Units **6**, "Billed to patients 120.00", Medicines "Azithromycin 500 mg Tablet: 6".
- [ ] **W14.5** As Lakshmi: the department tick is not in the Customer box and the **To departments** item is not in her menu.

### W15. Stock changes (as Mahesh Shetty, Hubballi Main)

Open **Pharmacy > Stock changes**. Three parts: "Write-off and expired stock", "Supplier returns", "Stock audit". WRITE DOWN `MT-PAN40` is **30** and `MT-VITD` on hand **28**.

- [ ] **W15.1 Write-off.** Part "Write-off and expired stock", search `PAN40`, press **Write off** on batch `PAN40A`. Units to take out `0`: "Type a whole number of units above zero." Units `5`, reason empty: "Write the reason." Reason `Strips damaged in storage`, press **Write off**. EXPECTED: "Done. Pantoprazole 40 mg Tablet, batch PAN40A: 25 units left." Stock `MT-PAN40` **25**.
- [ ] **W15.2 Expired disposal.** Filter **Expired**. EXPECTED: batch `VITD00` is listed with the badge **Expired** and the button **Dispose**. Press **Dispose**, leave Units empty (it takes all that is left), reason `Expired stock removed`, press **Dispose**. EXPECTED: "Done. Vitamin D3 60000 IU Capsule, batch VITD00: 0 units left." `MT-VITD` on hand is now **24** (28 - 4). WRITE DOWN: 24.
- [ ] **W15.3 Write-off is recorded.** Stock > Batches > open `PAN40A`. EXPECTED: History row "Write-off" -5 with your name and the reason.
- [ ] **W15.4 Supplier return.** Part "Supplier returns" > **New supplier return**. Supplier `Karnataka Medico Distributors`, Credit note number `CRN-KMD-0042`. Add batch `PAN40A`, Units `5`, reason `Damaged on arrival`. Press **Save return**. EXPECTED: the return is listed; stock `MT-PAN40` **20**. Open it: the batch, units, reason, credit note.
- [ ] **W15.5** Supplier return with Units `0` or empty reason: "Type a whole number of units above zero for every batch." / "Write a reason for every batch."
- [ ] **W15.6 Stock audit.** Part "Stock audit". Under "What to count" type `MT-PAN40` in "Medicine name or code" (so the audit counts only your Pantoprazole), press **Start an audit**. EXPECTED: "Audit in progress", a count sheet with one batch `PAN40A` ("System said 20"). Type counted **18**, press **Save counts**. EXPECTED: "Counts saved." and "1 of 1 batches counted, 1 with a difference".
- [ ] **W15.7 Moved since count.** Before approving, make a sale of one strip of Pantoprazole at the counter (as Mahesh: Pantoprazole 40 mg Tablet 1 strip, cash 150.00; this is bill **A5**, 150.00, "Amount before GST 133.93", "GST 16.07"). Stock `MT-PAN40` **10**. Back in the audit: the line shows "Moved since count: recount". Press **Approve and post differences**. EXPECTED: refused: "A batch moved after it was counted... Count the marked batches again, then approve. Nothing was posted." Type recount **8** (counted after the sale: system says 10, shelf has 8). **Save counts**, then **Approve and post differences**. EXPECTED: approved; difference **-2** posted; `MT-PAN40` **8**. A notice appears: "A stock audit was approved: 1 batches corrected, 0 units added, 2 units removed."
- [ ] **W15.8** Earlier audits lists this audit as **Approved**, "1 batches, +0 / -2 units". Start and **Cancel audit** another one: status Cancelled, nothing posted.
- [ ] **W15.9 The pharmacist.** As Lakshmi open **Stock changes**. EXPECTED: no **Write off** and no **Dispose** button (she may correct a batch from Stock, but may not write off). In "Stock audit" she cannot start or approve one: the screen says "You may read audits but not start or count one."

### W16. Branch transfers

Hubballi Main has `MT-PAN40` **8**. Dharwad has `MT-PCM650` 100 and `MT-AZT500` 24 (from W5). Send PAN40 from Hubballi to Dharwad. First **buy** more PAN40 so a pack can be sent: receive in Hubballi a pack.

- [ ] **W16.1** In Hubballi: Stock > Receive goods: supplier `MT-SUP1`, invoice `INV-2026-1006`, `MT-PAN40`, batch `PAN40B`, expiry `11/2028`, Pack, quantity `2`, price `90`, MRP `150`. Save (total 180.00). Stock `MT-PAN40` **28** (A 8, B 20).
- [ ] **W16.2 New transfer.** **Pharmacy > Transfers > New transfer**. Send to **Dharwad Clinic**. Search `Pantoprazole`, item: Send as **Pack**, Quantity `1`. Note `Pantoprazole for Dharwad`. Press **Send**. EXPECTED: the transfer is listed "In transit", from Hubballi Main to Dharwad Clinic, **10 units**. The earliest expiry goes first: the batch sent is `PAN40A` (8 units) and `PAN40B` (2 units). Stock in Hubballi `MT-PAN40` **18** (the stock left at once).
- [ ] **W16.3 Not enough stock.** New transfer: Pantoprazole **Pack** quantity `20`. EXPECTED: "There is not enough unexpired stock of a medicine on the list." Cancel.
- [ ] **W16.4 Same branch.** The "Send to" list does not offer Hubballi Main (it is your own branch).
- [ ] **W16.5 Dharwad confirms with a shortfall.** Switch **Active branch** to **Dharwad Clinic**. Open **Transfers**. EXPECTED: "Coming to this branch": the transfer "In transit". Open it. Under "Confirm what arrived" there is one row per batch (`PAN40A` sent 8, `PAN40B` sent 2). Type arrived `11` for `PAN40A`. EXPECTED: "Type a whole number from 0 to the number sent for every batch." (More than sent is refused; the screen also stops it.) Type `PAN40A` `6` and `PAN40B` `2`. Press **Confirm arrival**. EXPECTED: status **Received with a difference**; `PAN40A` "2 short". Dharwad stock `MT-PAN40` **8**.
- [ ] **W16.6** Switch back to **Hubballi Main**. EXPECTED: a notice at the top "A transfer arrived with a difference: 1 batches short, 2 units in all." with **Open the transfer** and **Mark as read**. Press **Mark as read**: it goes.
- [ ] **W16.7 Reverse.** A confirmed transfer cannot be edited or cancelled; a mistake is corrected by a transfer the other way. In **Dharwad Clinic**: **New transfer**, Send to **Hubballi Main**, Pantoprazole, Send as **Unit**, Quantity `5`, **Send**. Switch to Hubballi Main, open the transfer, type arrived `5`, **Confirm arrival**. EXPECTED: Hubballi `MT-PAN40` **23** (18 + 5), Dharwad **3**.
- [ ] **W16.8 Pharmacist can see transfers** (stock.adjust): she may open the Transfers page. The Receptionist and the doctor have no access (W1).

### W17. Purchase orders (as Mahesh Shetty, Hubballi Main)

- [ ] **W17.1** **Pharmacy > Purchase orders > New purchase order**. Supplier `Karnataka Medico Distributors`. Expected on (optional): 7 days from today. Press **Add all low-stock medicines**. EXPECTED: a message "N low-stock medicines were added. Type the quantity for each." (includes `MT-CTZ10` and `MT-PAN40` is not low any more: 23 > 20). Remove all except Cetirizine; then add by search: `MT-PAN40` and `MT-AZT500`. Quantities as **Pack**: Cetirizine `10`, Pantoprazole `10`, Azithromycin `5`. Expected price per unit: leave empty. Press **Save the order**. EXPECTED: the order appears as **Draft** with an order number (WRITE DOWN: PO number).
- [ ] **W17.2 Change.** Open the order, **Change the order**, set Cetirizine to `8`, **Save the order**. EXPECTED: saved; quantities Ordered 8 / 10 / 5 packs.
- [ ] **W17.3 Send.** Press **Send the order**. EXPECTED: status **Sent**. (Approval is off by default.)
- [ ] **W17.4 Print.** Press **Print the order**. EXPECTED: the page "Purchase order <number>" with To (supplier), Date, Expected on, a table No., Medicine, Quantity, Expected price.
- [ ] **W17.5 First part of the delivery.** Open the order, **Receive a delivery**. Invoice `INV-2026-2001`, Received on today. For Pantoprazole: batch `PAN40C`, expiry `12/2028`, Received as **Pack**, quantity `6`, price `90`, MRP `150`. Leave Cetirizine and Azithromycin without a batch (they did not come). Save the delivery. EXPECTED: "The delivery was saved." Status **Partly received**; Pantoprazole "Received 6, Still to come 4 packs"; others still to come in full. Stock `MT-PAN40` **83** (23 + 60).
- [ ] **W17.6 Second part.** Receive a delivery again: invoice `INV-2026-2002`, Pantoprazole batch `PAN40D`, expiry `12/2028`, Pack `4`, price `90`, MRP `150`; Azithromycin batch `AZT500B`, expiry `11/2028`, Pack `5`, price `85`, MRP `120`. Save. EXPECTED: Pantoprazole fully received (10 of 10), Azithromycin 5 of 5; Cetirizine 0 of 8 still to come; status stays **Partly received**. Stock `MT-PAN40` **123**, `MT-AZT500` **60** (30 + 30).
- [ ] **W17.7 Close.** Press **Close the order (nothing more is coming)** and confirm. EXPECTED: the order is closed (no more deliveries); Cetirizine is no longer expected.
- [ ] **W17.8** Receiving against a closed order: the **Receive a delivery** button is gone, or the action says "This order is not open for deliveries".
- [ ] **W17.9 Cancel a new order.** Make a new order (any item), Send it, then **Cancel the order**: EXPECTED works (no goods yet). Make another, receive one pack against it, then try **Cancel the order**: refused ("Goods were already received against this order, so it cannot be cancelled. Close it instead.").
- [ ] **W17.10 Price history.** In the order detail press **Price history** on a medicine: lists each receipt: date, supplier, invoice, batch, cost per pack and MRP.
- [ ] **W17.11 Approval setting.** Purchase order settings: tick "An order must be approved before it is sent", Save. New order: the button becomes **Send for approval**; status "Waiting for approval"; as Mahesh (may change pharmacy settings) **Approve and send**. Untick the setting again.

- [ ] **W17.12 The window is aligned.** Open **New purchase order** and, from a sent order, **Receive a delivery**. EXPECTED: the item rows are a grid with the column headings shown ONCE at the top (Medicine, Quantity, Unit, ...), every row's boxes sit under their heading with the same height, Save and Cancel are at the bottom right in one row, and at 390 wide each box shows its own heading instead.

### W18. Reports and the dashboard

Do this after all bills. As Mahesh Shetty open **Pharmacy > Reports**, pick From and To = **today**. All the checks of numbers are in part 5; here you check that every report opens.

- [ ] **W18.1 Dashboard of the admin.** As Mahesh open **Pharmacy > Dashboard**. EXPECTED: cards **Sales today 2,441.00** ("18 bills", dark card), **Cash 2,081.00**, **UPI 220.00**, **On credit 140.00**, **Returned today 140.00** ("3 credit notes"), **Owed to the pharmacy 80.00** ("1 customer"), **Stock value** (at cost price: write it down; `MT-PCM650` alone is 1,146.00 at the end of the stock arithmetic in 5.1), **Prescriptions waiting**. No card says anything about a shift. Under "Needs attention": "1 medicine has no GST rate" (`MT-DOM10`) with **Set GST**, the low-stock line with **Create purchase order**, the expiring line with **Review batches**. A chart "Sales, last 7 days" with seven bars, today's bar in the darker navy and the others lighter, and "Top selling today" with Paracetamol 650 first. Write down each number. EXPECTED: no invented numbers.
- [ ] **W18.1b Dashboard of the pharmacist.** As Lakshmi open **Pharmacy > Dashboard**. EXPECTED: "Good <morning/afternoon/evening>, Lakshmi", the box **Is a medicine in stock?** (type `par`, pick Paracetamol 650: "In stock here: ..." with the quantity only), cards Prescriptions waiting, Low stock, Expiring soon, Owed to the pharmacy (80.00, 1 customer), a blue banner "4 medicines have no GST rate and cannot be sold yet. Ask your pharmacy admin to set it.", and the lists Prescriptions waiting (patient, token, "Dr. ...", "N medicines to give", expiry in red when today, **Open**), Low stock, Expiring soon. EXPECTED: **no** Sales today, Cash, UPI, Stock value, set-up box, chart or top-selling list, and no shift card.
- [ ] **W18.1c Empty states.** Sign in on the Dharwad Clinic branch as Mahesh (Active branch **Dharwad Clinic**, W5): the dashboard says "No sales yet today" with a sentence, not a row of zeros, and the lists say in words that nothing is waiting. Change the branch back to Hubballi Main.
- [ ] **W18.2** Reports: pick **Daily sales**: a table with a day row for today, a small bar chart, a totals row. Pick **Day collection** (the first report: checked in W18.6), **By payment mode**, **GST summary** (press **Download GST summary as Excel**: a file `pharmacy-gst-summary.xlsx` downloads), **Returns**, **Discounts**, **Price changes**, **Stock value**, **Schedule H1 and X register**. EXPECTED each opens without an error.
- [ ] **W18.3** Pick a range of more than a year (From `01/01/2025`, To today). EXPECTED: "Choose at most one year."
- [ ] **W18.4** Price changes: B4 listed with Original price 100.00, New price 90.00, reason `Damaged outer carton`, Changed by Lakshmi Prabhu. Discounts: A1, A2, A3 with the offer name or the reason and "Billed by". Register: B6 (`Rajesh Kamath`, `Dr Prakash Hegde`, `KMC41234`) and B7 (`Gangamma Naik`) with Schedule H1 and X.
- [ ] **W18.5** The Pharmacist (Lakshmi) has no Reports item in her menu.
- [ ] **W18.6 Day collection.** Pharmacy > Reports: the first report is **Day collection** ("Money taken at the counter, by person. At closing time, count the drawer and compare it with Cash, then check UPI against the bank app."). Filters: Date (today), Branch (Hubballi Main, read only), Person. EXPECTED with all the worked bills made today:
  - Cards: **Cash 2,081.00** ("count this in the drawer"), **UPI 220.00** ("match with the bank app"), **On credit 140.00**, **Net after returns 2,301.00** ("Sold 2,441.00 − Returns 140.00").
  - A line under the cards: "Also today: dues paid in cash 20.00 and by UPI 40.00; refunds paid in cash 140.00 and by UPI 0.00. Cash to count in the drawer: 1,961.00 (Cash + dues in cash − refunds in cash)."
  - The table (Person, Bills, Cash, UPI, On credit, Sold, Returns, Net): **Lakshmi Prabhu** 12 bills, Cash 1,080.00, UPI 220.00, On credit 140.00, Sold 1,440.00, Returns 140.00, Net 1,300.00; **Mahesh Shetty** 6 bills, Cash 1,001.00, UPI 0.00, On credit 0.00, Sold 1,001.00, Returns 0.00, Net 1,001.00; **Total** 18 bills, Cash 2,081.00, UPI 220.00, On credit 140.00, Sold 2,441.00, Returns 140.00, Net 2,301.00.
  - Choose **Person** = Lakshmi Prabhu: only her row and her total; the line under the cards says dues in cash 0.00 (the dues payment was taken by Mahesh) and refunds in cash 140.00. Choose Mahesh: his row, and dues in cash 20.00, by UPI 40.00.
  - Press **Download Excel**: `pharmacy-day-collection.xlsx` downloads with the same rows and a Total row. Choose another date with no bills: "No bills or returns were made on this date."
    If the screen differs, write the screen numbers in the Results Log. (If you made B11 in W20.4, add 100.00 cash to Mahesh's row.)

### W19. Permission matrix: what each role must NOT be able to do

For each line sign in as the person and try the action. EXPECTED: not possible (no button, or a refusal sentence). Use the typed address when a menu item is hidden.

- [ ] **W19.1 Pharmacist (Lakshmi Prabhu) must NOT**: see Opening stock, Purchase orders, Offers, Returns, To departments, Reports in the menu, or Settings (typed address `http://127.0.0.1:3001/app/pharmacy?tab=reports` shows the dashboard instead of Reports; `http://127.0.0.1:3001/app/settings/pharmacy-profile` sends her away with a notice); add or edit a medicine or supplier (the Medicines page has no **Add a medicine** or **Edit**); receive goods (Stock has no **Receive goods**); see cost prices; write off or dispose of stock; start or approve an audit; give a whole-bill discount; supply to a department; see bills of other people (only My bills); change the "Expiring soon" days; approve a purchase order.
- [ ] **W19.2 Pharmacist CAN**: sell, apply a coupon, change a price with a reason (lowering only), sell on credit to a customer who has credit, take a dues payment, make a return, correct a batch with a reason, send a transfer.
- [ ] **W19.3 Receptionist** must NOT: see Pharmacy in the menu; open `/app/pharmacy` or `/app/pharmacy/counter` (sent away with a notice).
- [ ] **W19.4 Doctor (the ready-made Doctor role, which already holds the stock-quantity permission)** must NOT: open any Pharmacy page; see prices, costs, batches or expiry dates (the hint shows only a quantity, and under "Not in stock here" at most the brand names of the same medicine). It must see the quantity hint with no setup.
- [ ] **W19.5 Nurse** must NOT: see Pharmacy.
- [ ] **W19.6 Sagarika** staff must NOT see Pharmacy (W1.9).
- [ ] **W19.7 Hospital isolation.** Nothing of Nandavana's pharmacy (medicines, stock, bills) is visible to Sagarika. (Covered by the API tests; here only W1.9.)
- [ ] **W19.8 No token or patient data in the browser.** Open the browser developer tools > Application > Local Storage and Session Storage for `127.0.0.1:3001` while on the counter with a customer chosen. EXPECTED: no patient name, no bill data, no token stored there.
- [ ] **W19.9 Signed-out page.** Sign out, then press the browser Back button to a Pharmacy page. EXPECTED: you are sent to the login page; no pharmacy data is shown.

### W20. Screen sizes

Use the browser developer tools device toolbar (F12, then Ctrl+Shift+M) and set the size, or resize the window. Check **1366 x 768** and **390 x 844** (phone) on each page below.

- [ ] **W20.1** Pharmacy dashboard (both views): no sideways scrolling; cards wrap; at phone width the sidebar becomes the menu button and the cards and lists stack; a wide table scrolls inside its own box.
- [ ] **W20.2** Medicines, Stock, Bills, Reports tables: at 390 wide the lists become cards or scroll inside the table; the page itself never scrolls sideways.
- [ ] **W20.3** **Counter at 1366 x 768**: the totals, the payment boxes and the **Make the bill** button are visible on the right **without scrolling**.
- [ ] **W20.4** **Counter at 390 wide**: with a line in the basket, a bar sticks to the bottom: "To pay 100.00" and **Make the bill**. As Mahesh Shetty make one more bill of one strip of Paracetamol, cash (WRITE DOWN it as **B11**, 100.00; stock `MT-PCM650` becomes **178**). Press **Make the bill** from the bottom bar: the bill is made.
- [ ] **W20.5** Print pages (bill A4) at 390 wide: no sideways scroll beyond the print sheet.
- [ ] **W20.6** At 1920 x 1080 (large screen) the dashboard blocks and lists use the width (blocks side by side), no huge empty areas.
- [ ] **W20.7 Layout check, every screen (as Mahesh Shetty, 1366 x 768 then 390 wide).** Open each of these and look for the same things: inputs and buttons all one height, labels above the boxes in one style, columns equal and wrapping instead of overflowing, Save/Cancel at the bottom right, a list inside a white card, no sideways scrolling. Dashboard (both views) · Prescriptions (list and open one) · New sale · Bills (list and one bill) · Returns · Dues · Stock · Opening stock · Purchase orders (list, New window, Receive a delivery) · Transfers (list and window) · Stock changes · To departments · Medicines (list and Add medicine form) · Suppliers · Customers · Offers · Reports and Day collection · every page of **Settings > Pharmacy**.
- [ ] **W20.8 Settings pages.** Open **Settings > Pharmacy > Business profile**. EXPECTED: the form is inside ONE white card; the title is at the top left of the card and **Show help** at its top right (not floating above). Press it: the help opens inside the card and the button says **Hide help**. In the list on the left only the group you are in is open (press another heading: it opens and the first closes; the arrow points down on the open one, right on the closed ones). The page you are on is clearly marked (coloured background and a bar at its left) and the other items are dark enough to read. On **Purchase orders** the tick "An order must be approved before it is sent" is on the same line as its words.

---

## 5. CROSS-CHECKS (the numbers must agree)

Fill the "Your number" column. Where your number differs from the worked one, find the first step that differs and write it in the Results Log. The worked numbers assume you made every bill as written (P1, B1 to B10, C1, C2, A1 to A5) and the three returns R1 to R3, and **no other bill**. If you made B11 (W20.4), the last line of each part tells you what to add.

### 5.1 Stock arithmetic (`MT-PCM650`, tablets)

A sale takes units out. A return of "back on the shelf" puts them back in the same batch. A "damaged" return puts nothing back.

| After                                        | Change  | Worked stock | Your number |
| -------------------------------------------- | ------- | ------------ | ----------- |
| Receiving (W6.1)                             | +300    | 300          |             |
| P1 (15 tablets, from the prescription)       | -15     | 285          |             |
| B1 (1 strip)                                 | -10     | 275          |             |
| B2 (5 tablets)                               | -5      | 270          |             |
| B3 (2 strips and 3 tablets)                  | -23     | 247          |             |
| B4 (1 strip at the changed price)            | -10     | 237          |             |
| B8 (1 strip, taken from batch PCM650B)       | -10     | 227          |             |
| **R1** (1 strip returned, back on the shelf) | **+10** | **237**      |             |
| **R2** (3 tablets returned, damaged)         | **0**   | **237**      |             |
| R3 (1 tablet returned, back on the shelf)    | +1      | 238          |             |
| C1 (1 strip, on credit)                      | -10     | 228          |             |
| C2 (1 strip, 60 paid)                        | -10     | 218          |             |
| A2 (1 strip, coupon)                         | -10     | 208          |             |
| A3 (2 strips, whole-bill discount)           | -20     | 188          |             |

Batches at the end (Stock > Batches): `PCM650A` = 200 - (P1 15 + B1 10 + B2 5 + B3 23 + B4 10 + C1 10 + C2 10 + A2 10 + A3 20 = 113) + R1 10 + R3 1 = **98**. `PCM650B` = 100 - 10 (B8) = **90**. Total **188**. With B11: **178**.

Before B1 the stock was 285; after B1 it was 275; after R1 it is 10 higher. That is the sale-and-return check: a returned strip must raise the stock by exactly 10, a damaged return by 0.

Other medicines at the end of all parts: `MT-AZT500` **60** (60 - 6 - 6 - 6 - 6 - 6 + 30 = 60: P1, B5, B9, B10, A4 take 6 each, the purchase order W17.6 adds 30); `MT-CTZ10` **35**; `MT-ALZ025` **40**; `MT-MOR10` **15** ampoules; `MT-VITD` **24**; `MT-DOM10` **20**; `MT-PAN40` **123** (30 - 5 - 5 - 10 - 2 + 20 - 10 + 5 + 60 + 40).

### 5.2 Bills minus returns equal the Reports

| Bill | Total  | Cash   | UPI    | Left on credit | GST rate   | Before GST | GST   |
| ---- | ------ | ------ | ------ | -------------- | ---------- | ---------- | ----- |
| P1   | 420.00 | 420.00 |        |                | 5% and 12% | 383.93     | 36.07 |
| B1   | 100.00 | 100.00 |        |                | 5%         | 95.24      | 4.76  |
| B2   | 50.00  | 50.00  |        |                | 5%         | 47.62      | 2.38  |
| B3   | 230.00 | 130.00 | 100.00 |                | 5%         | 219.05     | 10.95 |
| B4   | 90.00  | 90.00  |        |                | 5%         | 85.71      | 4.29  |
| B5   | 120.00 |        | 120.00 |                | 12%        | 107.14     | 12.86 |
| B6   | 60.00  | 60.00  |        |                | 12%        | 53.57      | 6.43  |
| B7   | 250.00 | 250.00 |        |                | 5%         | 238.10     | 11.90 |
| B8   | 100.00 | 100.00 |        |                | 5%         | 95.24      | 4.76  |
| B9   | 120.00 | 120.00 |        |                | 12%        | 107.14     | 12.86 |
| B10  | 120.00 | 120.00 |        |                | 12%        | 107.14     | 12.86 |
| C1   | 100.00 |        |        | 100.00         | 5%         | 95.24      | 4.76  |
| C2   | 100.00 | 60.00  |        | 40.00          | 5%         | 95.24      | 4.76  |
| A1   | 36.00  | 36.00  |        |                | 12%        | 32.14      | 3.86  |
| A2   | 95.00  | 95.00  |        |                | 5%         | 90.48      | 4.52  |
| A3   | 180.00 | 180.00 |        |                | 5%         | 171.43     | 8.57  |
| A4   | 120.00 | 120.00 |        |                | 12%        | 107.14     | 12.86 |
| A5   | 150.00 | 150.00 |        |                | 12%        | 133.93     | 16.07 |

Add up and compare with the screens (Reports with From and To = today):

- [ ] **5.2.1 Bills:** **18**. (Dashboard card "Sales today" and the Daily sales report.)
- [ ] **5.2.2 Sold:** 420 + 100 + 50 + 230 + 90 + 120 + 60 + 250 + 100 + 120 + 120 + 100 + 100 + 36 + 95 + 180 + 120 + 150 = **2,441.00**.
- [ ] **5.2.3 Returned:** 100.00 + 30.00 + 10.00 = **140.00** (3 credit notes). **Net = 2,441.00 - 140.00 = 2,301.00.** The Daily sales report must show Sold 2,441.00, Returned 140.00, Net 2,301.00.
- [ ] **5.2.4 By payment mode:** Cash on bills **2,081.00** (420 + 1,020 [B1, B2, B3 cash, B4, B6, B7, B8, B9, B10] + 60 [C2] + 581 [A1 to A5]); UPI on bills **220.00** (B3 100 + B5 120); dues paid: Cash **20.00**, UPI **40.00**; refunds: Cash **140.00**. Net cash = 2,081 + 20 - 140 = **1,961.00**; net UPI = 220 + 40 = **260.00**. Check: Sold 2,441 = cash 2,081 + UPI 220 + left on credit 140 (C1 100 + C2 40).
- [ ] **5.2.5 Owed to the pharmacy:** 140.00 - 60.00 = **80.00** (dashboard card, Dues, Kavitha Nayak's purchases).
- [ ] **5.2.6 GST summary** (Reports > GST summary; line by line rounding, so allow one paisa per bill):

  | Rate | Sold, with GST | Sold, before GST | Sold GST | Returned before GST | Returned GST | Net before GST | Net GST |
  | ---- | -------------- | ---------------- | -------- | ------------------- | ------------ | -------------- | ------- |
  | 5%   | 1,445.00       | 1,376.21         | 68.79    | 133.33              | 6.67         | 1,242.88       | 62.12   |
  | 12%  | 996.00         | 889.27           | 106.73   | 0.00                | 0.00         | 889.27         | 106.73  |
  | All  | 2,441.00       | 2,265.48         | 175.52   | 133.33              | 6.67         | 2,132.15       | 168.85  |

  Net before GST + net GST = 2,132.15 + 168.85 = **2,301.00** = the net of 5.2.3. CGST and SGST are each half of the GST of a rate.

- [ ] **5.2.7 The Day collection (Reports > Day collection, today):** by person. **Lakshmi Prabhu**: 12 bills, Cash 1,080.00 (1,020 on bills + 60 of C2), UPI 220.00 (B3 100 + B5 120), On credit 140.00 (C1 100 + C2 40), Sold 1,440.00, Returns 140.00, Net 1,300.00. **Mahesh Shetty**: 6 bills (P1 and A1 to A5), Cash 1,001.00 (420 + 581), UPI 0.00, Sold 1,001.00, Net 1,001.00. **Total**: Cash **2,081.00**, UPI **220.00**, On credit **140.00**, Sold **2,441.00**, Returns **140.00**, Net **2,301.00**. The dues payment of W12.7 (cash 20.00, UPI 40.00) and the cash refunds (140.00) are shown apart under the cards; the cash to count in the drawer is 2,081 + 20 - 140 = **1,961.00** and the UPI to check in the bank app is 220 + 40 = **260.00** (see 5.2.4).
- [ ] **5.2.8 Stock value report** (Reports > Stock value): for `MT-PCM650` the units are **188**; At cost = units x cost per pack ÷ 10 (batch A 98 x 6.00 = 588.00, batch B 90 x 6.20 = 558.00: total **1,146.00**); At MRP 188 x 10.00 = **1,880.00**.
- If you made B11 (W20.4): bills 19, Sold 2,541.00, Net 2,401.00, cash on bills 2,181.00.

### 5.3 Recreate the Sukshema bill to the paisa

The Sukshema line is **Qty 5, Rate 9.52, GST 5%, Amount 50.00**. You made exactly this line as **B2** (W9.5). The worked numbers:

1. MRP of one strip: 100.00. One tablet at MRP: 100.00 ÷ 10 = **10.00** (the GST is inside the MRP).
2. Five tablets: 5 x 10.00 = **50.00**. This is the **Amount** the customer pays.
3. Price of one tablet without GST: 10.00 ÷ 1.05 = 9.5238... printed as **9.52**. This is the **Rate**.
4. Taxable value of the line: 50.00 ÷ 1.05 = 47.619... = **47.62**.
5. GST at 5%: 50.00 - 47.62 = **2.38**.
6. Five times 9.52 is 47.60, two paise less than 47.62. This is expected: the Rate is rounded to the paisa for printing, the taxable value is worked on the whole line. The **Amount 50.00** must match to the paisa.

- [ ] **5.3.1** Open B2 > Print > A4. Compare with the Sukshema paper bill: Qty `5 tablets`, Rate `9.52`, GST% `5`, Amount `50.00`; Amount before GST `47.62`, GST `2.38`, Total `50.00`. Write down any difference, even one paisa.
- [ ] **5.3.2** Compare also B1 (one strip): Rate `95.24`, Amount `100.00`, Amount before GST 95.24, GST 4.76.

---

## 6. THINGS THAT CANNOT BE CHECKED ON SCREEN (keep for the Sukshema visit)

- [ ] The **look of the bill on paper**: A4 and A5 margins, the header position, the logo and the DUPLICATE stamp when really printed, font size, page breaks of a long bill.
- [ ] The **plain-text bill on a dot-matrix printer with continuous paper**: that 80 characters really fit a line, the page feed after the last line, the columns line up on the printer's own font.
- [ ] A **thermal (roll) printer** and a **barcode scanner** (the search box accepts a scanned code as typed text; the real scanner is not built or tested; camera scanning is not built).
- [ ] The **cash drawer**: counting real money against the Day collection (Cash, then the dues and refunds line).
- [ ] **Real WhatsApp or SMS** messages (bill, refill reminders): not built.
- [ ] **GST return filing**: whether the GST summary Excel and the H1/X register are accepted by the accountant and the drug inspector's format.
- [ ] **Old software import** of real files from the old pharmacy software (the real headings and real data volume).
- [ ] **Speed on the real hospital network and PCs** (the counter with 20,000 medicines and many batches).
- [ ] **Staff habits**: whether the pharmacist finds "Make the bill", "Check again" and "Change batch" without help; whether the printed `Paid by patient, given to hospital department` wording is right for the hospital's accounts.

---

## 7. RESULTS LOG

Copy this table into a note, one row per step that FAILED (and one row per Postman collection). Send the failed rows to Claude for one fix prompt. Keep the step number exactly as written (for example `W9.15`). Screenshot name: save the screenshot as `step-number.png`, for example `W9.15.png`.

| Step number                       | Pass or Fail | What I did         | What I expected | What happened | Screenshot name |
| --------------------------------- | ------------ | ------------------ | --------------- | ------------- | --------------- |
| P1 (postman: access)              |              | ran the collection | Failed 0        |               |                 |
| P2 (postman: suppliers)           |              |                    |                 |               |                 |
| P3 (postman: medicines)           |              |                    |                 |               |                 |
| P4 (postman: stock)               |              |                    |                 |               |                 |
| P5 (postman: opening import)      |              |                    |                 |               |                 |
| P6 (postman: purchase orders)     |              |                    |                 |               |                 |
| P7 (postman: transfers)           |              |                    |                 |               |                 |
| P8 (postman: stock changes)       |              |                    |                 |               |                 |
| P9 (postman: stock check)         |              |                    |                 |               |                 |
| P10 (postman: prescription inbox) |              |                    |                 |               |                 |
| P11 (postman: billing)            |              |                    |                 |               |                 |
|                                   |              |                    |                 |               |                 |
|                                   |              |                    |                 |               |                 |
|                                   |              |                    |                 |               |                 |
