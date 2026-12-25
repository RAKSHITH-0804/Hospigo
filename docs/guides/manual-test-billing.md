# Manual test: the Billing area

On your development data. No migration. Start the API and the web, open `http://127.0.0.1:3001`. Passwords: the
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
| Under the ledger line            | "The net includes ... of deposits (taken less returned)"                                  |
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
