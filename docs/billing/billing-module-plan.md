# Plan: a Billing area that shows the money screens together

24 December 2026. **Plan only: nothing is built, no migration is written.** Read "Answer these first", then say
"approved" or what to change.

## Answer these first

1. **The name.** Settings already has a group called "Billing" (prices, payment modes, bill numbers). Call the new menu
   item **Billing** and rename that group "Prices and numbers"? (recommended: yes)
2. **A menu item made from the rights people already have,** or a module Indigo switches on per branch?
   (recommended: the menu item; see the table below)
3. **A branch with OPD switched off** cannot see any collection report today. Should the daily collection open whenever
   OPD, IPD, Radiology or Pharmacy is on? It loosens a check. (recommended: yes)
4. **One daily collection** with these lines: consultation; lab and scans together (they are paid on one bill); IPD
   deposits; pharmacy. The total includes deposits, as today, and says "of which deposits held". (recommended: yes)
5. **Someone without the pharmacy report right** sees the total without pharmacy, and it says so. (recommended: yes)
6. **Money by cashier** (who received, who paid back) as a later step? (recommended: yes)
7. **Move OPD refund requests** under one "Refunds and approvals" tab, with the old address redirecting?
   (recommended: yes)
8. **Keep IPD Approvals where it is** and also show its refunds in Billing? (recommended: yes)
9. **The main dashboard says "after refunds" but never takes refunds off.** Take them off? (recommended: yes; the other
   choice is to change the words)
10. **Visits with a filter.** With a bill type, test or payment mode filter, hide the Visits card, the visit columns and
    the rows that have only visits, on screen, CSV and Excel? (recommended: yes)

## Options for the menu

|        | **Menu item from existing rights (recommended)**  | **A module switched on per branch**                                |
| ------ | ------------------------------------------------- | ------------------------------------------------------------------ |
| Work   | Web and two or three read APIs.                   | Also a module row and rows for every existing hospital and branch. |
| Effect | Shows to whoever may already see something in it. | Indigo can switch it off; it has no permissions of its own.        |

## How it works today

| Screen                                        | Address                           | Needs                                                                           | In Billing                  |
| --------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------- | --------------------------- |
| Collection report (CSV, Excel)                | `/app/opd/reports`                | `opd.reports.read`, OPD                                                         | **moves**                   |
| OPD refund requests                           | `/app/opd/refunds`                | ask `opd.refunds.request`; see `opd.billing.read`; decide `opd.refunds.approve` | moves (question 7)          |
| Investigations: bill and receipts (scans too) | `/app/investigations`             | billing or radiology bill rights                                                | list linked                 |
| Radiology bills (own list)                    | none; the API has one             | `radiology.bills.read`                                                          | scan bills show in receipts |
| IPD charges, discounts, deposits              | patient file, "Charges" tab       | `ipd.charges.read`; each action its own right                                   | stays                       |
| IPD approvals (refunds)                       | `/app/ipd/refunds`                | `ipd.refunds.approve`                                                           | also shown (question 8)     |
| Pharmacy bills, returns, dues                 | `/app/pharmacy?tab=…`             | `pharmacy.sales.read`, `returns.*`, `credit.settle`                             | shown                       |
| Pharmacy reports (day collection etc)         | `/app/pharmacy?tab=reports`       | `pharmacy.reports.read`                                                         | stays; sums reused          |
| Main dashboard "Collected today"              | `/app`                            | `opd.billing.read`                                                              | stays                       |
| IPD dashboard "money today"                   | `/app/ipd`                        | `ipd.charges.read`                                                              | stays                       |
| Pharmacy and Radiology dashboard money cards  | `/app/pharmacy`, `/app/radiology` | their report rights                                                             | stay                        |
| Patient record: bills paid and IPD deposits   | `/app/patients/[id]`              | the money rights                                                                | stays                       |
| Radiology totals                              | `/app/radiology/totals`           | `radiology.reports.read`                                                        | stays                       |
| Price and number set-up                       | `/app/settings/…`                 | set-up rights                                                                   | stays                       |

Facts that shape the design:

- The collection report already counts consultation, lab, scan and **IPD deposit** money and refunds. **Pharmacy money
  is in separate tables** and is not in it.
- A page at `/app/billing` already exists as a hidden "coming later" placeholder. No `billing` permission or module
  exists.
- Only pharmacy has dues. OPD bills are paid in full. IPD has no bill yet.
- There is **no list of consultation bills** and no list of IPD deposit receipts across patients.
- **Known fault:** the report's **Visits card ignores the bill type, test and payment mode filters.** With "IPD deposit"
  chosen it still shows every OPD visit. The exports and the "by doctor" rows carry the same number, and the bill count
  ignores the payment mode.

## The tabs

| Tab                       | Shows                                                           | Reused                                 | New                                                  | Who sees it                                                     |
| ------------------------- | --------------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------- |
| **Daily collection**      | money in and out by day and mode, by module                     | the whole collection report            | a separate pharmacy block and a combined total       | `opd.reports.read`; pharmacy block also `pharmacy.reports.read` |
| **Refunds and approvals** | OPD and IPD refund requests; pharmacy returns (read only, done) | both lists and both approve APIs       | one page with a section for each                     | each section by its own rights                                  |
| **Bills**                 | consultation, lab and scan, pharmacy, IPD deposit receipts      | investigation receipts, pharmacy bills | consultation bills and IPD receipts lists, with APIs | each list by its own rights (below)                             |
| **Dues**                  | pharmacy dues                                                   | the dues screen                        | nothing at first; inpatient balances later           | `pharmacy.credit.settle` or `pharmacy.sales.read`               |

- The IPD receipts list needs **both** `ipd.admissions.read` (it names inpatients) and `ipd.charges.read`; its print
  button needs `ipd.deposits.collect`, as today.
- The menu item counts only tabs that are built. People who work only in Pharmacy or only in Radiology do not get it:
  their own menus already show their money, and a second menu entry would break their simple menu.
- Set-up stays in Settings. Radiology totals stay in Radiology: they count billed amounts by scan date, not money
  received.

**Menu and addresses**

- `/app/billing/collection`, `/app/billing/refunds`, `/app/billing/bills`, `/app/billing/dues`.
- `/app/opd/reports` (and `/app/opd/refunds`, question 7) **redirect, passing the whole query string on**. The existing
  redirect pages drop it.
- Admins have no queue right, so once these two tabs leave OPD their "OPD queue" menu item would lead to "no access".
  Hide it, or send them to Billing.
- Links to update: the OPD tabs, dashboard cards, quick links, report links, the bell, the IPD dashboard.

## The daily collection

- **Pharmacy is its own block**, never merged into the report's mode rows or its totals (the report checks itself
  against the OPD and IPD ledger). The API works out the combined total.
- Take pharmacy from **payments less refunds by payment mode** (sales and dues paid). Not the pharmacy day collection's
  "net" (it includes credit sales), and do not add due receipts on top.
- Pharmacy sums are for one branch with no doctor or bill type filters. Add them **only** when the chosen branch is your
  signed-in branch and no doctor, department, bill type or test filter is set; the payment mode filter applies to them
  too. Otherwise show "Pharmacy money is not in this total".
- CSV and Excel do not include pharmacy at first, and the button says so.
- Consultation, lab, scan and deposit money need only `opd.reports.read`, as today.
- IPD charges are not money received. When a final bill uses a deposit, that money must not be counted again.

## Rules that must not change

- Money rows are only added, never edited or deleted; the ledger is written by the database.
- A refund is decided by someone other than the person who asked (except the marked one-person refund of the approvals
  plan).
- A payment counts on the day it was taken, a refund on the day it was approved, in the hospital's time zone.
- Every existing API address, permission code and module switch (except question 3); an activity line for every view
  and export.
- **Doctors and nurses see no amounts.** The API leaves amounts out without the right; hiding a tab is not enough. Every
  new list and the combined total check the right for **each part**. The ready-made Doctor and Nurse hold none of these
  rights, but `opd.billing.read` and `ipd.charges.read` can be given to a custom role.

## Tables, migrations, permissions

None for the recommended path: no table, migration, permission code or module. New read APIs use existing codes, row
security and branch scope, and log each view. Web parts use existing components and `tokens.css` colours only.

## Risks to the money rules

| Risk                                                   | Guard                                                                         |
| ------------------------------------------------------ | ----------------------------------------------------------------------------- |
| One branch's pharmacy money added to another's total   | The "only when it matches" rule; a test for each filter and branch choice.    |
| Money counted twice, or credit sales counted as money  | One source per module; a test with a sale, a due payment and a return.        |
| Amounts or names reach someone without the right       | API checks for each part; tests as Doctor, Nurse and a custom role.           |
| Dashboard and report disagree                          | Question 9; compare the dashboard with the report **without** pharmacy.       |
| A redirect loses a filter and shows another day's sums | Redirect test with every filter.                                              |
| The report's ledger check ignores pharmacy             | Check pharmacy's ledger for its block, or say plainly that it is not checked. |

## Tests

API: each new list and the combined total (per role, per branch, each filter, module off, activity lines); the Visits
card with each filter. Web: menu and tabs for each role (Admin and Pharmacist included), redirects with filters, empty
states. Change on purpose: `dashboard-insights.spec.tsx`, `report-toolbar.spec.tsx`, `lib/opd/reports.spec.ts`,
`reports-page.spec.tsx`, `opd-tabs.spec.tsx`, the approvals and notification specs, and the e2e sweep and screenshot
scripts that open `/app/opd/reports`. A Postman collection for the new read APIs.

## Order of small steps (one branch and PR each; 2 to 5 stop for your review)

1. Fix the Visits card and the bill count with filters.
2. Dashboard: take refunds off "Collected today" and the 14-day chart (question 9).
3. Billing menu, the collection report moved, redirect, links, and the module check of question 3.
4. Refunds and approvals tab, and the OPD menu item for people with no queue right.
5. Bills tab: the two existing lists first, then consultation bills and IPD receipts. Then pharmacy in the collection.
6. Cashier breakdown and inpatient balances, if you want them.

## Build order across the plans

This plan can go at any time, but its steps 1 and 3 come before step 6 of the procedure items plan (both change the
collection report). The security fixes in the approvals plan (step 0) and the money guards plan (step 1) come first.
