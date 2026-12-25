# Decisions: the Billing area (25 Dec 2026, branch feature/billing-module)

Plan: [../billing/billing-module-plan.md](../billing/billing-module-plan.md), steps 1 to 5. All ten questions took the
recommended answer (recorded in `docs/overnight/decisions.md`). Step 6 (money by cashier, inpatient balances) is not
built.

No table, migration, permission code, module, grant or role change. Money is only read. (Billing became a module
later the same day: see the last section.)

## One check was loosened, on purpose (question 3)

The daily collection (`/opd/reports/filters`, `daily-collection`, `.csv`, `.xlsx`) asked for **OPD** to be on for the
branch. It now asks for **any of OPD, IPD, Radiology or Pharmacy**. The web page asks the same.

Unchanged: the permission `opd.reports.read`, the branch of the token, a named branch only where the person holds the
right, "all branches" only with hospital-wide access, row level security, the activity line. A branch with none of the
four on is refused (`MODULE_OFF`), and "all branches" leaves it out. Tests: each module alone, each pair, all four,
none (with another module on), with and without the right, two branches with different modules.

## Who sees what

A tab, section or list shows to who may already see what is in it; the API decides again on every call.

| Part                      | Module           | Right                                             |
| ------------------------- | ---------------- | ------------------------------------------------- |
| Daily collection          | any of the four  | `opd.reports.read`                                |
| Its pharmacy block        | Pharmacy         | also `pharmacy.reports.read` on that branch       |
| Refunds: OPD              | OPD              | `opd.billing.read` (deciding: as before)          |
| Refunds: inpatient        | IPD              | `ipd.refunds.approve`                             |
| Refunds: pharmacy returns | Pharmacy         | `pharmacy.sales.read`                             |
| Bills: consultation       | OPD              | `opd.billing.read` (print: `opd.visits.read`)     |
| Bills: tests and scans    | OPD or Radiology | `opd.billing.read` or `radiology.bills.read`      |
| Bills: pharmacy           | Pharmacy         | `pharmacy.sales.read`                             |
| Bills: IPD deposits       | IPD              | `ipd.admissions.read` **and** `ipd.charges.read`  |
| Dues                      | Pharmacy         | `pharmacy.credit.settle` or `pharmacy.sales.read` |

## Choices the plan left open

- **Menu item:** hidden when every right a person holds is `pharmacy.*`, or every one is `radiology.*`. A person who
  holds rights of both, and of nothing else, gets it.
- **Old addresses:** redirects in `next.config.ts`, so they run before any page or module check and Next passes the
  whole query string on. Checked on a running Next server.
- **OPD menu item** for who has no queue right: hidden. `/app/opd` itself still says "no access" if typed.
- **Waiting refunds badge:** moved from the OPD menu item to Billing and its Refunds tab.
- **Visit numbers** are sent as `null` (not zero) with a bill type, test or payment mode filter; the CSV then has no
  `visits` column and the workbook no Visits lines.
- **Bill count with a payment mode:** bills of the day that have a payment in that mode.
- **Pharmacy left out, the reason shown:** no pharmacy report right anywhere; then another branch or all branches;
  then a doctor, department, bill type or test filter. No pharmacy on in the report's branches: nothing is said.
  With no pharmacy money, the combined table is titled "Money of the day without pharmacy" and the reason sits inside
  it, never "All money of the day".
- **Deposit line:** the figure is the day's deposits taken less returned (negative when an earlier day's deposit is
  given back), so the screen says that, and not the approved "of which deposits held".
- **Pharmacy ledger:** checked (payments and refunds of the day against `pharmacy_ledger_entries`), not only stated as
  unchecked. With a payment mode filter it is not compared.
- **Dashboard:** "Collected today" and the 14-day chart take refunds off on the day of the refund. A day can be below
  zero: the number says so and the chart draws it on the baseline. The **payment mix** card was left as money taken.
- **Bills tab:** one kind at a time (`?list=`), so only the open list is read.
- **Two new reads:** `GET /opd/consultation-bills`, `GET /ipd/deposit-receipts`, each with an activity line
  (`CONSULTATION_BILLS_VIEW`, `IPD_DEPOSIT_RECEIPTS_VIEW`) that holds no name, search word or amount.

## Self-review (money, permissions)

| Attack or break                                  | Result                                                       |
| ------------------------------------------------ | ------------------------------------------------------------ |
| Another branch's or hospital's bills or receipts | Empty (tested)                                               |
| Pharmacy money added to another branch or to ALL | Left out (tested)                                            |
| Pharmacy right held only on another branch       | Left out; the test fails without the check                   |
| No pharmacy right: amounts in the answer         | None, only the reason (tested)                               |
| Doctor or Nurse reads a list                     | 403 (tested)                                                 |
| Only one of the two deposit rights               | 403 (tested, each way)                                       |
| Module off                                       | `MODULE_OFF` or nothing shown (tested)                       |
| Address asks for a list the person may not see   | The first allowed list opens; the other is not read (tested) |
| Old, expired or missing sign-in                  | The global guard, unchanged (401 tested for the new routes)  |
| Odd page numbers and repeated query values       | Clamped or ignored (tested for consultation bills)           |
| Two requests at once, replay                     | Reads only                                                   |

Verdict: nothing needs a decision before review. The loosened module check is the thing to look at.

## Follow-ups (noticed, not changed)

0. Pharmacy payments, refunds and ledger rows are dated by the database clock, not the application clock, so the
   midnight test moves the rows as the owner.

1. The dashboard's "top doctors" link passes the doctor's record id, but the report filter takes the doctor **code**,
   so it opens with "something in the choices cannot be used". Older than this work.
2. A filtered Excel file says "Matches the ledger: No" (the check is not made with a filter). Older.
3. "Tests billed" ignores the payment mode filter. Older.
4. The dashboard payment mix does not take refunds off.
5. Search words of the two new lists travel in the address of the app's own route, as the receipts search already does.
6. The browser tests in `e2e/` have the new addresses but were not run. Nothing was clicked through in a browser.

## Billing is a module (25 Dec 2026)

`BILLING` in the module catalogue, switched per hospital and per branch like the others. It has **no permission
codes** (LAB has none either), so no grant or role change. The HQ screens list it from the catalogue.

- **Asks for it:** the Billing menu and `/app/billing` pages; `/opd/reports/*` (filters, daily collection, CSV, Excel);
  `/opd/consultation-bills`; `/ipd/deposit-receipts`. In the API: `@RequireModule('BILLING')` beside the permission
  (`MODULE_OFF`, naming BILLING).
- **Does not ask:** inpatient approvals, OPD refund requests, investigation receipts, pharmacy bills, returns and dues.
- **Daily collection keeps its "any of OPD, IPD, Radiology, Pharmacy" check too:** with none of them there is no money
  to report. The combined and named-branch reports leave out branches without Billing.
- **OPD refunds with Billing off:** a new address `/app/opd/refund-requests` (the old `/app/opd/refunds` still
  redirects to Billing, which sends on to the new one). A **Refunds** menu item with the waiting number shows to who
  has `opd.billing.read`. With Billing on the new address goes to Billing.
- **Migration** `20261231200000_billing_module`: adds the module row and switches Billing on for every hospital with
  one of the four on, and for every branch where one of them is on (active, enabled by Indigo, not restricted). It
  only inserts (`ON CONFLICT DO NOTHING`). The module tables have forced row level security, so it first checks that
  the running role bypasses it (`hospigo_owner` does) and stops loudly otherwise, instead of silently doing nothing.
  A test runs its statements on fresh hospitals inside a rolled-back transaction.
- **New hospitals:** the onboarding form has OPD and Billing ticked. Untick is allowed.
- **Activity log:** no new write route. The Billing reads keep their words and their module (OPD, IPD).
- **Test setups changed:** the shared hospital kit, the Radiology kit and two specs with their own hospitals now
  switch Billing on; web specs that sign in to Billing pages list it.

| Attack or break                                   | Result                                     |
| ------------------------------------------------- | ------------------------------------------ |
| Billing off, call a Billing read directly         | 403 `MODULE_OFF` (tested for all six)      |
| Billing on, no right                              | 403 (tested)                               |
| Another branch without Billing, by name or in ALL | Refused or left out (tested)               |
| Billing off, decide an OPD refund                 | Works (tested)                             |
| Migration run by a role held back by RLS          | Stops (tested)                             |
| Migration run twice, hospital with no such module | Nothing changes (tested)                   |
| Hospital's own restriction of Billing             | Refused like a module that is off (tested) |

Verdict: needs Rakshith's review (migration and permissions gate).

## Deposit numbers on the daily collection (25 December 2026)

The sentence "the net includes ... of deposits (taken less returned)" is replaced by **Deposits taken**, **Deposits
returned** (the day, with the filters) and **Held now** (as of now; no date or filter).

- **Held now** follows the database's refund rule (`ipd_deposit_left`): deposits less refunds less deposit applied to
  a bill, per open admission (admitted or discharge requested), never below zero, in the report's branches only.
- **Waiting refund requests do not lower it:** approving one is how that money goes back. They only limit what a new
  request may ask.
- **Charges do not lower it** (a refund is not limited by the balance), except that an admission whose discounts are
  above its charges takes no refund at all, so it counts nothing. It is judged on the charges already written; a
  refund first writes the days due, so this can only show less than can be returned, never more.
- **Discharged admissions are left out,** although a refund is still possible after discharge: the number is "of
  patients still admitted".
- The three show (and are written to the files) only where one is above zero. No new right, grant or migration: the
  report's own right and branches.

Covered by tests: a return on a later day; filters; discharged, discharge requested, another branch, another
hospital, no report right; discounts above charges; one paisa above held refused by the API and by the database;
CSV and Excel. Not covered: deposit applied to a bill (nothing writes it yet).

## One "held now" and the mode filter on tests billed (25 December 2026)

- **Deposits held on the admissions list is Held now** of the active branch: both call `returnableDeposits`
  (`apps/api/src/modules/opd-reports/daily-collection.service.ts`). The tile used to add every open admission's deposits less
  refunds.
- **Discounts above charges:** such an admission takes no refund until a discount is taken back, so it counts nothing
  in either place. A number called "held" never includes money that cannot be returned now. The money is still on the
  admission: its own row in the list and its account show what was taken, so the tile can be less than the sum of the
  rows.
- **Tests billed follows the payment mode filter** as the bill count does: it lists the tests of bills that have money
  in that mode. A bill paid in two modes is counted whole under each.

## The Prisma schema and the indexes (25 December 2026)

- Every plain index of the migrations is now declared in `schema.prisma` with its real name, so `prisma migrate dev`
  proposes no index to drop or rename, and no column default to drop. No database object changed and there is no
  migration.
- Partial and expression indexes cannot be written in Prisma. It does not see them, so it does not propose to drop
  them. They are listed by name in `apps/api/src/database/schema-indexes.spec.ts`, which fails when one is added or
  removed, or when a plain index is missing from the schema.
- **Still not safe to accept unread:** many foreign keys (composite tenant keys and others) exist only in SQL, and
  `prisma migrate dev` still proposes to drop or rename them. Declaring them means adding relations to the models.
