# Manual test: the Billing area

On your development data. Apply the migration `20261231200000_billing_module` first (`npm run prisma:migrate -w @hospigo/api`). Start the API and the web, open `http://127.0.0.1:3001`. Passwords: the
variables named in [dev-accounts.md](dev-accounts.md). Before you start, have today: one paid OPD visit, one inpatient
deposit and one pharmacy sale.

## 1. Postman

Import `postman/collections/hospigo-billing-area.postman_collection.json`, choose "Hospigo Local"
(`superadminPassword`, `staffPassword`) and press **Run collection**. All green. It only reads.

## 2. The menu (Super Admin)

| Do                                       | You should see                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------- |
| Look at the sidebar                      | **Billing** is there; no **OPD queue** (no queue right)                     |
| Open Billing                             | Daily collection; tabs Daily collection, Refunds and approvals, Bills, Dues |
| Open Settings                            | The group once called Billing is **Prices and numbers**                     |
| Type `/app/opd/reports?paymentMode=CASH` | You land on the daily collection with **Cash** still chosen                 |
| Type `/app/opd/refunds?status=APPROVED`  | You land on Refunds and approvals, **Approved** chosen                      |

## 3. Daily collection (Super Admin)

| Do                               | You should see                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| No filter                        | Visits tile; a **Pharmacy** table; **All money of the day** with a total                  |
| Under the tables                 | **Deposits taken**, **Deposits returned** (the day) and **Held now** (as of now)          |
| Choose an earlier day            | Taken and returned change; **Held now** stays the same                                    |
| Choose payment mode Cash         | No Visits tile or column; pharmacy shows its cash only                                    |
| Choose a doctor or a bill type   | "Pharmacy money is not in this total: it cannot be split…"                                |
| Choose the other branch          | "…added only for the branch you are signed in to"                                         |
| Print and download               | "Download CSV (without pharmacy)" and the same for Excel; the CSV with Cash has no visits |
| Home dashboard, after one refund | "Collected today" is lower by the refund and equals the report's Net (without pharmacy)   |

## 4. Refunds, bills, dues

| Do                    | You should see                                                                       |
| --------------------- | ------------------------------------------------------------------------------------ |
| Refunds and approvals | OPD requests (decide as before), inpatient deposit refunds, pharmacy returns         |
| Bills                 | Buttons Consultation, Tests and scans, Pharmacy, IPD deposits; search and print work |
| Dues                  | The pharmacy dues screen                                                             |

## 5. Other people

| Sign in as           | You should see                                                            |
| -------------------- | ------------------------------------------------------------------------- |
| Receptionist         | OPD queue and Billing (Refunds and approvals, Bills). No Daily collection |
| Doctor, then a Nurse | No Billing item. `/app/billing` sends you home with "no permission"       |
| Pharmacist           | Only the Pharmacy menu, as before                                         |
| Radiology Technician | Only the Radiology menu, as before                                        |

Check the daily collection, Bills and Refunds at a phone, a tablet and a wide width.

## 6. Billing as a module

Import `postman/collections/hospigo-billing-module.postman_collection.json` (`superadminPassword`) and run it: all
green with Billing on.

| Do                                                                 | You should see                                                               |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Indigo console, the hospital, Modules                              | A **Billing** row, already on for every branch that had a money module       |
| Before you switch it off, ask for one OPD refund as a Receptionist | A request that waits                                                         |
| Switch Billing off for one branch, sign in again as Super Admin    | No **Billing** item; a **Refunds** item instead, with the waiting number     |
| Open Refunds and reject or approve the request                     | It works as it did                                                           |
| Click the bell item for the refunds                                | The same OPD refund requests page                                            |
| Type `/app/billing/collection`                                     | You are sent home: this area is not available                                |
| Home dashboard                                                     | No link to the daily collection                                              |
| Investigations, IPD Approvals, Pharmacy bills and dues             | All open as before                                                           |
| Daily collection on the other branch, All branches                 | The branch without Billing is left out                                       |
| Run the Postman collection again                                   | Green: the Billing reads are refused (`MODULE_OFF`), refund lists still work |
| Switch Billing on again                                            | The Billing item is back; `/app/opd/refund-requests` goes to Billing         |
