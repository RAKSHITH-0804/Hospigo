# Changelog

## 29 Dec 2026 (UI fidelity pass; branch ui/7-fidelity, not pushed)

- **Changed:** every screen was compared with the approved design and brought closer to it, light and dark, phone and laptop.
- **Changed:** the pharmacy counter asks before New sale or Clear and shows Total units and Subtotal; IPD money dialogs mark required fields; HQ branches show as a table with a Cards view.
- **Fixed:** "Change to give" stays visible at the counter; the Help button, patient-number buttons and HQ file field on small screens.
- No migration, API, permission or route change.

## 27 Dec 2026 (UI redesign; branches ui/0-fixes to ui/6-regression, not pushed)

- **Changed:** the approved design is on every screen, with a dark theme, a search box (Ctrl/Cmd+K), tables that stack instead of scrolling sideways, and Settings as a category hub.
- **Fixed:** long handwriting is no longer cut at 24 lines; the pen page asks before losing writing; "All my branches" on the dashboard reloads the numbers; the doctor's new-report count covers only the latest report version.
- **Added:** "Print money statement" (every deposit and refund of an admission); available doctors in bold on New visit.
- No migration, grant, role or permission code. One API query changed (report notices); no response shape changed.

## 25 Dec 2026 (four open items; branch feature/billing-module, not pushed)

- **Fixed:** a scan report opened from the Orders tab now writes "Opened a report" in the Activity log with the admission's IP number, beside the report's own view line.
- **Changed:** a corrected admission time counts periods of 24 hours from when the admission was entered, as admit and bed move do. The refusal and the setting's hint say so.
- **Fixed:** the admissions and New admission search hints fit a 320px screen ("Name, IP or bed", "UHID, name, phone"); each box keeps its full name for screen readers.
- **Postman:** the Radiology run completes its own consultation, so the free Report review is always raised (it failed with 409 on a freshly filled database).
- No migration, grant, role or permission code.

## 25 Dec 2026 (owner's decisions on the overnight work; branch feature/billing-module, not pushed)

- **Fixed:** "Opened an earlier report" now appears in the Activity log with the admission's IP number, beside the report's own view line.
- **Changed:** a corrected admission time is limited from the day the admission was **entered**, not from its (possibly back-dated) admission time.
- **Changed:** the hospital's long-wait minutes need `opd.settings.write` in every branch; with the right in one branch the field is read only and the other OPD rules still save.
- **Postman:** folder 13 of the Radiology collection proves the "Not taken" refusal of a scan (403 `SCAN_BILLING_NOT_ALLOWED`).
- No migration, grant, role or permission code.

## 25 Dec 2026 (two more hospital settings, two fixed values; branch feature/billing-module, not pushed)

- **Settings, Inpatient setup, Back-dating an admission:** how many days back an admission, a bed move or a corrected admission time may be dated, 1 to 90, default 30, one number for the hospital, changed only with the set-up right in every branch. The refusal now says the number.
- **Settings, OPD rules, A wait is long after (minutes):** 5 to 240, default 30, used by "Attention required" on the dashboard. The `DASHBOARD_LONG_WAIT_MINUTES` environment variable is no longer read.
- **Pharmacy, Receive goods:** "today" is the hospital's day, not the device's.
- The help text of the pharmacy bill profile no longer names a pharmacy or a town.
- No migration, grant, role or permission code.

## 25 Dec 2026 (results from before an admission; branch feature/billing-module, not pushed)

- A patient file has a new read only tab, **Earlier results**: the patient's own tests and scans of this branch from the last 30 days before admission (paid at OPD or the counter, or raised on an earlier admission). Scan reports open there; lab tests say that no result is stored.
- Nurses can now open the reports of those earlier scans, on the same rule as this admission's own reports.
- **Settings, Inpatient setup:** how many days back (1 to 365), one number for the hospital, changed only with the set-up right in every branch.
- No migration, grant, role or permission code.

## 25 Dec 2026 (deposit numbers and look-back days; branch feature/billing-module, not pushed)

- The daily collection shows **Deposits taken**, **Deposits returned** and **Held now** (what can still be returned to patients still admitted, as of now) instead of one sentence; the CSV and Excel files too.
- **Settings, OPD rules:** "Remember a lab test for (days)", 1 to 30, default 1: how long the ward is warned about a test billed at the counter, and the counter asks about a test marked done on the ward.
- **Run the migration** `20261231210000_counter_test_lookback` (`npm run prisma:migrate -w @hospigo/api`) before starting the API. One column; no new table, grant, role or permission.

## 25 Dec 2026 (Billing is a module; branch feature/billing-module, not pushed)

- **Billing** is now a module like OPD, IPD, Radiology and Pharmacy: Indigo switches it for a hospital and for each branch. New hospitals have it ticked.
- The Billing menu and pages, the daily collection and its files, the consultation bills list and the IPD deposit receipts list need it. The daily collection still also needs one of OPD, IPD, Radiology or Pharmacy.
- With Billing off, OPD refund requests stay available under OPD (a **Refunds** menu item, `/app/opd/refund-requests`). Investigations, IPD Approvals and the Pharmacy screens do not change.
- **Run the migration** `20261231200000_billing_module` (`npm run prisma:migrate -w @hospigo/api`) before starting the API. It switches Billing on wherever one of those four modules is on. No new table, grant, role or permission code.

## 25 Dec 2026 (inpatient order cancel rule; branch feature/billing-module, not pushed)

- Nurses and doctors can no longer cancel a test or scan: they **Ask to cancel** with a reason, and an Admin approves or declines on IPD Approvals (a note is needed to decline). The bell and dashboards count these.
- Reception cancels a waiting order with a reason (the right to add charges, `ipd.charges.write`); Admins still cancel directly. A started scan cannot be cancelled; Radiology marks it **Not done**.
- A done scan can be cancelled by nobody: give a discount. A done free scan keeps the admission.
- **Run the migration** `20261231190000_ipd_order_cancel_requests` (`npm run prisma:migrate -w @hospigo/api`) before starting the API. No new table, grant, role or permission code.

## 25 Dec 2026 (scans "Not taken", and small follow-ups; branch feature/billing-module, not pushed)

- While Radiology is on, marking a scan **Not taken** at the counter or on the combined bill now needs the scan collecting right (`radiology.bills.collect`), as billing it does. The screen offers a scan neither to bill nor to decline without it. Lab tests are unchanged.
- The visiting doctor indexes are now declared in the Prisma schema.
- Tests added for the visiting doctor and for pharmacy money around midnight; the regression checklist and demo script point to Billing.
- No migration, permission, grant or role change.

## 25 Dec 2026 (the Billing area; branch feature/billing-module, not pushed)

- A **Billing** menu item brings the money screens together: Daily collection, Refunds and approvals, Bills, Dues. Each shows only to who may already see it. People who work only in Pharmacy or only in Radiology keep their own menu.
- The collection report moved to Billing, and OPD refund requests to Refunds and approvals. The old addresses redirect, with their filters. The OPD menu item shows only with the queue right.
- The daily collection now opens when **OPD, IPD, Radiology or Pharmacy** is on (before: OPD only). Who may read it is unchanged.
- Pharmacy money is a block of its own with a combined total, for who also has the pharmacy report right, only for your signed-in branch. CSV and Excel do not include it.
- With a bill type, test or payment mode filter the report no longer shows visit numbers; the bill count follows the payment mode.
- The dashboard's "Collected today" and 14-day chart now take refunds off.
- New lists: consultation bills and IPD deposit receipts.
- The Settings group "Billing" is now "Prices and numbers".
- No migration, permission, grant or role change.

## 25 Dec 2026 (visiting doctor, billing type change, one visit's amount; branch feature/visiting-doctor, not pushed)

- **Change billing type** (Self-pay or Insurance) on the patient file, with a required reason. Edit details no longer changes it.
- **Outside consultants:** added while admitting (name, phone, registration number), shown as "Name (visiting)". One list for the hospital; each branch sets the visit fee.
- A new ready-made role **Visiting doctor** (sign the tally, nothing else). Only the Super Admin links such a login to an outside doctor. He sees only his own patients and lines, with no amounts, and every other page is closed to him.
- Visits of a doctor who cannot sign wait, stay off the bill, and are flagged on the tally, the charges and the dashboard.
- An Admin may **change the amount of one visit** of an outside doctor. After signing, the old charge is reversed and a new one added; nothing is edited or deleted.
- Three new tables; no other grant or role change.
- **Run the migrations** `20261231180000_ipd_visiting_doctors` and `20261231180100_ipd_visit_fee_overrides` (`npm run prisma:migrate -w @hospigo/api`) before starting the API.

## 25 Dec 2026 (inpatient orders: scans and lab tests from the patient file; branch feature/inpatient-orders, not pushed)

- Nurses and doctors **order** tests and scans from an admitted patient's file. Each is charged to the admission at once, at today's price. A new **Orders** tab shows where each stands.
- An inpatient scan reaches the Radiology work list with its ward and bed, is done with no bill, and can be marked **Not done** (its charge is taken off). Its report opens from the patient file, for doctors and nurses.
- A waiting scan can be cancelled by who orders or by an Admin; a lab test only by an Admin. Nothing is deleted: a reversal line is added.
- Against a double bill: the billing tally now offers **procedures only**; reception raises no scan order for an admitted patient; the counter asks before billing an admitted patient; a waiting outpatient test can be moved to the admission; a scan paid and not done is refused.
- Dashboard: tests and scans waiting, reports no one opened, scans not done. Radiology totals count inpatient scans apart.
- The ready-made **Doctor** role can order (`ipd.orders.raise`). Roles already made by a hospital are not changed.
- A new table `ipd_orders` (the application may add a row and write its status, done and cancel columns, never delete). No other grant.
- **Run the migrations** `20261231170000_ipd_order_values` and `20261231170100_ipd_orders` (`npm run prisma:migrate -w @hospigo/api`) before starting the API.

## 25 Dec 2026 (approvals, step 2: cancel requests; branch feature/approvals-cancel, not pushed)

- Who may admit but not cancel has **Ask to cancel** on the patient file, with a reason. If a deposit, discount or charge already stops a cancel, it says so at once.
- An Admin approves or declines it on **IPD Approvals**, which shows what approving undoes. Nobody decides their own request. Approving runs the same checks as cancelling.
- An Admin may still cancel in one step; a waiting request is then closed.
- The bell, the IPD dashboard and the Home dashboard count the requests others made in this branch.
- A new table `ipd_cancel_requests`: the application may add a row and write its decision, never delete. No other grant or role change.
- **Run the migration** `20261231160000_ipd_cancel_requests` (`npm run prisma:migrate -w @hospigo/api`) before starting the API.

## 25 Dec 2026 (inpatient procedure items; branch feature/procedure-items, not pushed)

- Injections, dressings and the like are now **procedures**, added in Settings, Inpatient setup (name, code, price, start date, on or off, price history, no delete). Outpatient lists never show them. Only someone who sets up every branch may change them.
- A lab test uploaded earlier can be **moved** to procedures with its code and prices. This cannot be undone, and waits until no outpatient order is waiting for it.
- The billing tally lists **Visits, Procedures, Scans, Lab tests**, and says when an earlier day is charged at the price of that date.
- Reception can **Mark as not taken** an ordered test with a reason and no bill, also when it is the only one.
- Saving a doctor's tests checks only the newly added ones.
- No new permission, grant or database role.
- **Run the migrations** `20261231150000_charge_item_procedure` and `20261231150100_ipd_procedure_rules` (`npm run prisma:migrate -w @hospigo/api`) before starting the API.

## 25 Dec 2026 (approvals, steps 1, 3 and 4; branch feature/approvals, not pushed)

- The bell, the IPD dashboard and the Home dashboard now show what waits for an Admin in Inpatient: deposit refunds (not your own), admissions whose discounts are more than their charges, and visits that cannot be signed because the doctor has no visit fee.
- A Super Admin or Admin can refund a deposit alone with **Refund now**; the record and the activity log say one person did it. Everyone else, and OPD bills, still need two people.
- The Super Admin can set, for each branch, the most an Admin may refund alone for one admission (IPD setup, "Refund alone limit"). Empty means no limit.
- Asking to cancel an admission (step 2) is **not** built: it needs a new database grant that is not approved.
- No new permission, grant or database role.
- **Run the migrations** `20261231140000_ipd_refund_direct`, `20261231140100_ipd_refund_alone_limit` and `20261231140200_ipd_refund_money_held` (`npm run prisma:migrate -w @hospigo/api`).

## 25 Dec 2026 (money guards; branch feature/money-guards, not pushed)

- Security: a database gap is closed. Someone able to run SQL as the application's login could have made their own code run with the database owner's rights. Every database function now ignores temporary tables first, and the application's logins may no longer create them.
- "Correct admission time" is refused when the earlier time would charge a bed another patient had, or when the change would leave discounts above charges. A move recorded late to a cheaper room is refused for the same reason.
- Bed history, room history and the tally's "Admitted to" line show the corrected admission time.
- The database now refuses a tally signature without its charge, and any tally row on a discharged admission.
- No new permission, grant or database role. One grant is removed: TEMPORARY on the database from PUBLIC.
- **Run the migrations** `20261231130000_function_search_path`, `20261231130100_revoke_temporary` and `20261231130200_ipd_tally_tied` (`npm run prisma:migrate -w @hospigo/api`).

## 25 Dec 2026 (protect the Super Admin and Admin, steps 4 and 5; branch feature/protect-super-admin-2-5, not pushed)

- The database now holds the same rules as the screens, so a route that forgot its check is still refused: only a Super Admin changes a Super Admin, an Admin or a role that manages staff or roles, and a hospital always keeps one Super Admin who can sign in.
- The ready-made Super Admin and Admin roles cannot be renamed in code, unmarked or switched off.
- Nothing changes on screen. No new permission, grant or database role.
- **Run the migrations** `20261231110000_keep_one_super_admin` and `20261231120000_protected_account_rules` (`npm run prisma:migrate -w @hospigo/api`).

## 24 Dec 2026 (protect the Super Admin and Admin, steps 2 and 3; branch feature/protect-super-admin-2-5, not pushed)

- Only a Super Admin makes or changes a role that can manage staff or roles. Adding that power to a role people hold signs them out.
- Only a Super Admin (or the doctor) changes the printed details and signature of a Super Admin or an Admin. Timings and leave are unchanged.
- Changing your own email now asks for your current password, tells the old address and signs your other devices out.
- A new password, by any route, cancels every older reset and activation link. Switching someone off and on brings back nothing from before.
- When an Admin changes someone's email, that person is signed out and the old address is told.
- A used or cancelled sign-in link now shows in the activity log with the staff code.
- No migration and no new permission.

## 24 Dec 2026 (old sign-ins stop working; branch fix/protect-super-admin, not pushed)

- A promotion and every new password (activation, reset link, forced change, My profile, Indigo's Super Admin reset) now end the person's earlier access tokens and sessions at once. Before, a token kept working for up to 15 minutes, with the new rights after a promotion.
- A sign-in, refresh, branch switch, password or email change that was already running during a promotion no longer survives it, and the activation or reset mail goes to the current address.
- Changing your password in one place now signs your other tabs and devices out at once.
- Making someone an Admin no longer forces a new password: the Super Admin ticks it when an Admin made or changed the account. The person is signed out either way.
- **Run the migration** `20261231100000_token_version` (`npm run prisma:migrate -w @hospigo/api`). Nobody is signed out by it.

## 24 Dec 2026 (protect the Super Admin and Admin, step 1; branch fix/protect-super-admin, not pushed)

- Only a Super Admin can now change a Super Admin or an Admin (anyone whose role can manage accounts or roles), or make someone one. Before, an Admin of the whole hospital could change a Super Admin's email address and take the account.
- Making someone an Admin asks the Super Admin to confirm the email address; the person's old password, links and sessions end and they get an activation link.
- Your own email is changed in My profile only. The last Super Admin who can sign in cannot be switched off or demoted, also when two people try at once.
- An address with `_` in it no longer matches other addresses at sign-in, Forgot password or the "already used" check.
- Activity log: staff refusals are said in words, with the staff code. Before release run [security/go-live-account-check.md](security/go-live-account-check.md).

## 24 Dec 2026 (IPD screens tidy-up and activity log wording; branch feature/ipd-ui-polish, not pushed)

- Bed numbers are square boxes of one size, in IPD setup and in the bed picker (the picker now names each ward or room above its boxes).
- Row buttons all have a border and are no longer cut off; the Admissions list stacks its rows when the window is too narrow for them.
- A form that is refused marks the bad boxes, says why under each, and moves to the first one (inpatient forms and the Bill numbers windows). Typing "1.0" as a start number no longer breaks that page.
- Whole app: tables that ran off their card now stack their rows; links and text buttons have a border; the page name in the top bar is not chopped; the dashboard's % column shows; bed boxes are larger on touch screens. Found and not done: [plans/ui-sweep-followups.md](plans/ui-sweep-followups.md).
- New admission and Edit details: two buttons, Self-pay and Insurance, instead of the "Insurance patient" tick box. Browser autofill no longer throws a keyboard error.
- Inpatient date and date-time boxes use one picker (month grid, hour, minute and AM or PM lists, Today and Clear); typing dd-mm-yyyy hh:mm still works. Other pages still have the old boxes (`docs/plans/ui-sweep-followups.md`).
- Patient file: admission details as bold label and value side by side; "A day is billed after it ends" under Billed days. Six small windows are about 440px wide. Inpatient wording is in sentence case.
- With a calendar open in a window, a click on the dimmed page closes the calendar only. A hospital's own word that starts with an abbreviation keeps its capitals.
- Admission details starts with the IP number; on the bed board the waiting card names its two numbers ("IP …", "UHID …").
- Billing tally: "What was done" and "Done by" are type-to-search lists (Visits, Scans, Lab tests); the record has one row per entry under its day with a day total, and taken-back entries are hidden until asked for.
- Activity log: a row known only by its route is a plain sentence ("Tried to cancel an admission. Refused: a deposit is held."), for every route that writes. A refused request now keeps the codes of its refusal (API, no migration); older rows and the HQ log say it by the status.
- Tally: signed entries offer one action, "Take off bill" to whoever may do it directly and "Ask doctor to take back" to everyone else, each with its own window.
- An unsigned entry is removed ("Remove this entry?"). Windows say a refusal once, on its box. The room total is "Room, fees and visits". "Print admission slip" shows only to logins that see amounts.

## 23 Dec 2026 (IPD 4h money fixes; branch feature/ipd-p4h-fixes, not pushed)

- An Admin or Super Admin can take a signed tally charge off the bill when its doctor cannot, with a reason; the log holds who and the IP number.
- The database itself refuses to cancel an admission that holds deposit money, whichever login writes.
- Migrations `20261230100000_ipd_tally_admin_take_back` and `20261230110000_ipd_cancel_deposit_guard`.

## 23 Dec 2026 (IPD Phase 4, after the last review; branch feature/ipd-p4g-alerts, not pushed)

- A deposit that may or may not have been saved is no longer called "not saved"; the tally form no longer gets stuck after a lost reply.
- The approvals list and the list to sign say when they show only a part. Amounts keep their column name on a phone. Smaller layout and wording fixes. No database change. Fixes for 4d to 4f are on this branch too.

## 23 Dec 2026 (IPD 4g bill alert and dashboard figures; branch feature/ipd-p4g-alerts, not pushed)

- A "Bill alert" mark on the patient file, admissions list and bed board once the charges reach the branch's alert amount, for people who may see charges.
- The IPD dashboard shows today's deposits, refunds and discounts, and rows for refunds to approve and tally days to sign. No database change.

## 23 Dec 2026 (IPD 4f billing tally; branch feature/ipd-p4f-tally, not pushed)

- Nurses write consultant visits and procedures; the doctor signs their own, which adds them to the bill. New "Billing tally" tab on the patient file and a list to sign for doctors.
- Dated visit fee for each doctor in IPD setup. Migrations `20261229110000` to `20261229110200`.

## 23 Dec 2026 (IPD 4e deposit refunds; branch feature/ipd-p4e-refunds, not pushed)

- Ask for a deposit refund from the patient file; approve or decline it on the new Approvals page (never by the person who asked). Money goes back in the mode it came in. No database change.

## 23 Dec 2026 (IPD 4d deposits; branch feature/ipd-p4d-deposits, not pushed)

- Deposits with receipts, a receipt print, the deposit on New admission, "Deposit held" on the patient file and admissions list, and an "IPD deposit" group in the daily collection.
- Receipts, payments, refunds and the ledger can now belong to an admission instead of a bill (migrations `20261229100000` to `20261229100400`). OPD refunds and approvals ignore inpatient money.
- A cancel is refused while deposit money is held.

## 23 Dec 2026 (IPD screen fields; branch feature/ipd-ui-match, not pushed)

- Read-only additions for the Inpatient screens: admissions of the last 7 days (dashboard), billing type with a filter and a tile (admissions list), the day number on occupied beds, and today's room rates on New admission and Transfer.
- New read `GET /ipd/room-rates`, for `ipd.admissions.create` or `ipd.beds.allot`. No new permission code and no database change.

## 23 Dec 2026 (IPD screens matched to the design; branch feature/ipd-ui-match, not pushed)

- Dashboard, bed board, new admission, admissions list, transfer window, patient file (Overview and Charges tabs), IPD setup and admission slip now follow the approved design. Look and layout only; no API, permission or database change.
- The IP number restart choice is also on IPD setup, for the people who could already change it on the number series screen.

## 23 Dec 2026 (IPD Phase 4a to 4c: daily charges, other charges, discounts; branch feature/ipd-p4a-charges, not pushed)

- A "Money" section on the patient file: room rent, nursing and duty doctor charges for each finished day (added on demand), other charges, flat discounts, and reversals of both. No deposit, refund, tally or bill yet.
- New permission `ipd.charges.write` (Admin, Super Admin, Receptionist role template). **Existing hospitals:** run `roles:upgrade` and tick it on custom Receptionist roles.
- Nursing and duty doctor fees are now dated, like room rates. A cancel takes the daily charges back; a discount or another charge stops it.
- Migration `20261228100000_ipd_charges`. Detail: `docs/decisions/decisions-ipd.md`, API: `docs/reference/api-ipd.md`.

## 23 Dec 2026 (IPD setup moved to Settings; branch feature/ipd-p3c-setup-move, not pushed)

- IPD setup is now under Settings, Inpatient (`/app/settings/ipd-setup`), seen only with `ipd.setup.write` and the IPD module on. The old address redirects. Bed board and admissions stay under Inpatient.

## 23 Dec 2026 (IPD Phase 3B: cancel, edit, corrected time; branch feature/ipd-p3b-admission-fixes, not pushed)

- An admission made in error can be cancelled (Admin and Super Admin, with a reason): the bed goes to cleaning, the record stays, the IP number is not reused.
- Admission details can be edited, with every old value kept. Admin and Super Admin can correct the admission time with a reason; the recorded time never changes.
- Migrations `20261227100000_ipd_admission_cancelled_status` and `20261227100100_ipd_admission_corrections`.

## 23 Dec 2026 (IPD Phase 3: admission, bed board, transfers; branch feature/ipd-p3-admissions, not pushed)

- New admission (with or without a bed), waiting list, bed board with patients, transfers, "being cleaned", admissions list, patient file, IPD dashboard counts and an A5 admission slip. No money and no discharge yet.
- Migration `20261226110000_ipd_admissions`. Detail: `docs/decisions/decisions-ipd.md`, API: `docs/reference/api-ipd.md`.

## 23 Dec 2026 (IPD Phase 2: wards, rooms, beds, rates; branch feature/ipd-p2-wards-beds, not pushed)

- IPD setup screen: room categories with rate history, wards and rooms, many rooms at once, daily fees and deposit amounts. Bed board (read only) with room category filters.
- Migration `20261226100000_ipd_wards_beds`. Detail: `docs/decisions/decisions-ipd.md`, API: `docs/reference/api-ipd.md`.

## 19 Dec 2026 (Batch 3 fix round 2: uploads in one place, Scan status, landing pages, Radiology dashboard, bell, HQ users; branch feature/hq-console-batch, not pushed)

- **Uploads:** ONE Upload lists page in Settings (dropdown of the lists the person may use: Tests, Doctor fees, Medicines, Suppliers, Scans); the old Scan and Pharmacy upload addresses lead there. Opening stock stays in Pharmacy (a one-line pointer). Flat layout with one heading. HQ Data upload: each of the six steps has its own Download sample and Upload buttons, one preview below.
- **Templates and import:** the Data sheet holds the headings only (the example row is on How to fill, with the date and Modality rules); a start date may be day first (25/12/2026); a blank Active cell never changes an existing test, medicine, supplier or scan (a new row is active).
- **Scan status:** Started, Done and Reported are highlighted labels in one compact Times cell; below a wide laptop screen they sit under Status and the Doctor column is hidden, so the table fits 1024 px.
- **Landing pages:** `/app/administration` and `/app/settings` have no page of their own; the menu entries open the first page the person may use, the old addresses redirect, Back goes to the dashboard.
- **Radiology dashboard:** a row of tiles, two balanced columns, Reported today (new count in the work block, by the moment of the report, no money) and a Scan status link.
- **Bell:** one typed registry (`config/notifications.ts`): refund requests, leave requests, new scan reports; one poll, one badge, a panel with each kind, its number and link. A new kind is one entry.
- **HQ:** the Users tab lists the Super Admin and the Admin (migration `20261225090000_hq_list_hospital_admins`: one read-only function, EXECUTE for hospigo_hq only). An HQ Admin gives another HQ Staff person a one-time password or a new email (hashed, sessions end, logged with the actor; never for their own account). A reset request from the HQ forgot-password page now writes an activity line.
- **Words:** shorter age hint; per-list upload hints; the activity kinds read "Added or recorded", "Removed, cancelled or rejected", "Other actions".
- Run `npm run dev:reset` to apply the migration. Detail: `docs/decisions/decisions-hq-console.md`.

## 18 Dec 2026 (HQ console batch: Batch 3; branch feature/hq-console-batch, from feature/radiology-r8-ux-review, not pushed)

- **Small fixes:** Scan status has an Actions column (aligned, stacked on a narrower screen, empty Token column hidden); Register and Edit patient order is Patient details, Address, Relation details; HQ hospital page sections are boxes; the HQ Terminology tab shows the hospital's terms; the hospital list has name links and Modules and Users shortcuts.
- **Profile photo** for hospital staff and HQ staff (migration `20261221090000_user_photos`): crop in the browser, JPG or PNG by real bytes up to 2 MB, private serving, bytes deleted on Remove, audit lines; minimal `/admin/profile`; the top-right chip avatar is 28 px.
- **Activity log** (migrations `20261222090000_activity_log`, `20261222100000_hq_activity_feed`): central interceptor for every write, refusals (403), sign-in events, sensitive reads (`@AuditRead`, every GET declares itself), a trigger that stamps who and what, code-only record labels; hospital page `/app/activity` (`audit.read`: Super Admin all, Admin the branches in scope); HQ page `/admin/activity` through `hq_activity_feed`, which can never return a UHID, name, amount, label, reason or metadata. **One grant beyond the approved EXECUTE: `hospigo_security` reads 13 safe columns of `audit_logs`** (see decisions).
- **HQ Data upload** (migration `20261223090000_hq_import_attribution`, permission `hq.upload`): per hospital, the same Excel engine through the tenant door, master lists only; batches and log lines name the HQ person. **STAFF list**: create-only, only an allow-list of ordinary staff roles (Receptionist, Nurse, Doctor, Pharmacist, Radiologist, Radiology Technician, Radiology Counter; a role holding more than its starting set is refused), one-time passwords shown once (memory only, 15 minutes). Prices and doctor fees of an HQ upload name the HQ person as author (migration `20261224090000_hq_price_author`), shown as `HQ: name` in the price history.
- Rule change: CLAUDE.md now says audit lines hold the actor's name and role and a code-only record label.
- Run `npm run dev:reset` to apply the migrations. Detail: `docs/decisions/decisions-hq-console.md`, manual test: `docs/modules/hq/manual-test.md`.

## 20 Dec 2026 (Radiology fixes batch 2: reports for the reception, scan order without a visit, patient Reports tab, Report review visit; branch feature/radiology-r8-ux-review)

- **Bug fixed:** the Receptionist opening a scan report from Investigations, Scan status got `{"code":"NOT_AVAILABLE"}` (the scope check treated a person without a doctor profile as a doctor). `radiology.status.read` and `radiology.bills.read` now see every scan of the branch. One test per report type.
- **Menus:** Super Admin and Admin keep the two-level menu; every other role gets one flat sidebar with its own items; Radiologist and Technician land on the Work list. Work-list and report windows have labelled groups, one aligned stock row and real buttons; the consult page's Scan reports card is placed properly.
- **Scan order without a doctor visit** (new visit type `SCAN_ORDER`, migrations `20261219090000` and `20261219100000`): the reception orders a scan for a patient by UHID (or registers name, age, gender, phone), with an optional referring doctor, Walk-in and Emergency; emergency scans sit at the top of the work list. Hidden from the doctor queue, the patient's Latest and Recent visits cards, OPD counts and doctor and revenue figures; shown only in the Visits tab as "Scan order". New permission `radiology.orders.create` (Receptionist; not in the admin automatic sets).
- **Patient page:** a Reports tab (every scan across visits and reception orders) and a Consultation column on the Visits tab with a read-only summary (pen notes drawn as SVG).
- **Report review visit** (`REPORT_REVIEW`, migration `20261220090000`, approved shared OPD trigger edit): the Receptionist or the Nurse raises a tokenless, feeless, billless visit for a patient back with a ready report (free within the follow-up days counted from the consultation that ordered the scan; otherwise a normal paid visit). It shows in a "Report review" strip at the top of the doctor's queue. New permission `opd.reportreview.create` (Receptionist, Nurse; not in the admin automatic sets).
- **Existing hospitals:** tick `radiology.orders.create` and `opd.reportreview.create` on the Receptionist (and Nurse) roles. Run `npm run dev:reset` for the dev data. Detail: `docs/decisions/decisions-radiology.md`.

## 18 Dec 2026 (Radiology fixes, group c: hospital WhatsApp sender, Scan status, Date sort, seed data; branch feature/radiology-r6-r7)

- **Hospital's own WhatsApp number** (code ready, dev driver only): Indigo sets the number and credentials in the Indigo console; the hospital only sees a status. Credentials are stored sealed (new key `MESSAGING_SECRET_KEY` in `.env`, value added by hand). Reports go out as a file from the hospital number; with no sender they are saved and marked "not sent: no WhatsApp number set up". New migration `20261218090000_hospital_message_senders`.
- **Investigations, Scan status** tab (read-only, `radiology.status.read`): step, doctor, whether the report reached the patient, times, chips, search, doctor filter, Date sort. Date sort on the Work list, To report and Reported; the Work list also searches by bill or receipt number.
- Technician no longer sees Settings for contrast and film; "New patients today" only for people who use it; Tests to bill uses the full width. `dev:reset` makes typed and PDF reports and a hospital WhatsApp number (needs the key).
- Run `npm run dev:reset`. Detail: `docs/decisions/decisions-radiology.md`.

## How to add an entry

1. Add a new section under **Unreleased** (or promote Unreleased into a dated step when the step commits land).
2. Newest entries stay at the top.
3. Use the template below. Fill every field. If something cannot be verified from git or the repo, write `unverified` — do not guess.
4. Never put passwords, full connection strings, or real hospital names in this file.
5. Commit the changelog update with the step (or in the docs commit that closes the step).

### Entry template

```markdown
## 17 Dec 2026 (Radiology fixes, group b: typed report, Technician upload, auto send, doctor indicator; branch feature/radiology-r6-r7)

- **Typed report:** the radiologist types Findings and Impression (create and edit as new versions with a reason); it opens as a PDF on the hospital letterhead (A4, made on the server with `pdfkit`) and prints through the hidden frame. Typing stays Radiologist only. The **Technician** uploads the first file, uploads new versions, opens, prints and sends; each version shows who saved it and why. On a done scan in the work list the Report part comes first.
- **Send reports automatically** (Settings, Radiology, Report sending; on by default): a saved report tells the patient on WhatsApp at once (dev driver), only on the registered phone, never twice within a minute, no number kept; off means staff press **Send** after the check. The doctor sees **New scan report** (menu count, queue chip, **New** tag) until they open it.
- New migration `20261217090000_radiology_typed_reports_auto_send`; new dependency `pdfkit`. Run `npm run dev:reset`. Detail and what is left (group c): `docs/decisions/decisions-radiology.md`.

## 16 Dec 2026 (Radiology fixes, group a: Investigations, one receipt, no Radiology Counter; branch feature/radiology-r6-r7)

- **Investigations** page in the hospital menu (replaces "Lab and radiology"): **Tests to bill** lists lab tests and scans together and bills them with **one bill and one receipt**; **Receipts** finds a bill by bill number, receipt number, UHID or name, prints it again, or starts a refund request. "Tests to bill" moved out of the OPD queue (old address redirects). After "Take cash" the same panel shows **Paid** and **Print receipt**. The printed bill uses the hospital's design (A5 landscape).
- **No Radiology Counter:** the reception bills scans. The Radiology menu lost Scans to bill and Scan bills; the Counter starting set stays in code, not created by `dev:reset`. New codes `radiology.status.read`, `radiology.report.version`; Technician handles the report file (read, upload, new version, send); the Radiologist does the technician's work too. Run `npm run roles:upgrade` and `npm run dev:reset`.
- Detail and what is left (groups b and c): `docs/decisions/decisions-radiology.md`.

## 16 Dec 2026 (Radiology R6 and R7, branch feature/radiology-r6-r7)

- **Doctor views the report:** a **Scan reports** block under the consultation (PDF opens in the browser, Word downloads, **Print copy** from a hidden frame). A doctor sees only the scans of their own visits (`GET /radiology/visits/:id/studies`); the work list of the whole branch is no longer open to `radiology.report.read` alone. The Doctor starting set carries `radiology.report.read` (no Radiology menu for it).
- **Send to the patient on WhatsApp (dev driver):** `POST /radiology/reports/:id/share` ("the report is ready", no link); no phone number or text is stored; not again within a minute; 20 sends a minute per person. Migration `20261216130000_radiology_report_shares`.
- **Admin totals:** `GET /radiology/reports/summary` and its Excel file (scans, money, kinds, top scans, turnaround, waiting, low stock for a range of days), only for `radiology.reports.read`; the dashboard gets a Today block for the admin and a Scan work block for the people who work on scans. New page Totals.
- **Upload rate limit** for reports (20 a minute per person). Radiology-only staff now land on the Radiology home after sign-in.
- **dev:reset** adds four weeks of scans in every step (real PDFs). **Postman** `hospigo-radiology` (47 requests), **manual test** `docs/modules/radiology/manual-test.md`, **Playwright smoke** `e2e/radiology-smoke.spec.ts`. Browser tests now have four Radiology people at the fixture hospital. Follow-ups: `docs/decisions/decisions-radiology.md`. **Counts:** API 2156 to 2186 tests (163 to 166 suites), web 2640 to 2656 (252 to 253 suites), browser: Radiology smoke 5 of 5 and the neighbouring Pharmacy landing and login specs 11 of 11 on the isolated stack; lint and prettier clean.

## 16 Dec 2026 (Radiology R3 to R5, branch feature/radiology-r3-r5)

- **Billing and payment at the counter:** `POST /radiology/orders/:visitId/bills` bills the scans through the OPD bill, receipt, payments and numbers, with `radiology.bills.collect` alone (no OPD collect code). Each paid scan gets a work item in the same transaction. Scan bill list, receipt print data and a direct-print receipt page (`/print/radiology/bills/:id/receipt`, a second print says DUPLICATE). The OPD lab bill behaves as before (regression spec extended).
- **No refund once a scan is done:** the database refuses a refund request or a refund while any scan of the bill is done; the Radiology screens say "Scan is done, refund not allowed". Migration `20261216100000_radiology_studies_billing`.
- **Technician work list:** paid scans, consent to contrast recorded before the scan (database enforced), start, and done with the contrast and film used; counts go down in one step, never below zero, with a low-stock alert. Migration `20261216110000_radiology_scan_work`.
- **Reports:** Word (.docx) or PDF, checked by the real bytes (old Word, macros, encryption, zip bombs and PDF scripts refused), stored per hospital, kept in versions, replaced only by the radiologist with a written reason, every opening logged. Migration `20261216120000_radiology_reports`.
- New sidebar pages: Scan bills, Work list, Reports.

## 16 Dec 2026 (Radiology R0 to R2, branch feature/radiology-r0-r2)

- **Radiology module scaffold:** 17 permission codes (`radiology.*`), four starting sets (Radiologist, Technician, Counter, Admin), a guarded API with a health route and a one-call dashboard, its own sidebar mode and page `/app/radiology`. Super Admin and Admin receive every code except `radiology.report.replace`.
- **Catalogue:** Indigo switches the kinds of scan on per hospital (`PUT /indigo/hospitals/:id/radiology/modalities`); the hospital adds scans and prices inside them (Settings, Radiology, Scans and prices; Excel list `RADIOLOGY_SCANS`); a scan is a charge item of category RADIOLOGY so the price history is the OPD one. New kinds: Mammography, DEXA, Fluoroscopy.
- **Contrast and film:** one count per item and branch, low-stock alert, append-only history, an adjustment needs a written reason. Migration `20261216090000_radiology_catalogue` (4 tables, forced RLS).
- **Doctor orders a scan:** the Tests box marks scans; the Radiology reception list (`GET /radiology/orders/pending`) shows them; when Radiology is on, the lab list and the lab bill leave scans alone. A regression spec proves lab ordering and billing are unchanged.
- Dev data for Nandavana (people, scans, stock); the real-hospital starter creates nothing. Details and the self-review: `docs/decisions/decisions-radiology.md`.

## 11 Dec 2026 (pen writing, direct printing, flowing prints; branch demo/manager-changes)

- **Pen writing** for Symptoms, Diagnosis and Advice: full writing page, Pointer Events (only the pen draws), strokes saved as JSON, converted to text in the background on our own server (TrOCR in a worker thread, provider interface, per-hospital switch, `ocr:install` and `ocr:check` scripts). New table `consultation_note_inks` (RLS, freeze trigger, versions on Admin amend), migration `20261211090000_handwriting_notes` (also two OPD settings and the finished-note rule moved into the guard trigger).
- **Direct printing everywhere**: bare `/print/...` pages for the label, fee receipt, test receipt, prescription and patient report; the preview pages were deleted. A failed print shows a small message on the same page.
- **Prescription and patient report** are flowing A5 pages (empty sections hidden, long text wraps, continue on page 2, signature with the last section).
- Notes block rebuilt (one row, reception strip, follow-up chips, locked layout with a "Completed · locked" chip). "Review and complete" is now "Complete consultation".

## 10 Dec 2026 (the manager's changes, branch demo/manager-changes)

- Menu order for every role: Dashboard, Patients, OPD queue, then the rest. **Online booking removed** (tag `before-online-booking-removal`; the tables and enum values stay). **To departments removed** from Pharmacy (page, API, New sale option).
- Doctor consultation: patient card, a full-width vitals band of tiles, full-width ruled notes with a "Pen · next" placeholder, then the prescription below.
- Register patient: phone first, "Already registered?" panel (Open record, New visit), dense two-column form, State to City list (all of India, Karnataka by district, one data file), address order State, City, Address line 1, Address line 2, Pincode.
- Patients list: no "Registered on"; an Actions column (new visit, a print menu that prints directly, edit).
- Print sizes: patient file label 102 x 53 mm; bills and fee receipts 211 x 147 mm landscape; direct printing from a hidden frame; a visit token slip; one screen after Take cash with every print and Print all.
- **Negative stock**: a short sale goes on (the nearest-expiry unexpired batch goes below 0), refused for Schedule H1 and X, a receipt offsets it, reports leave it out of the stock value and count it, screens show it. New migration `20261210100000_pharmacy_negative_stock`.
- Details, the self-review and what could not be run: `docs/decisions/decisions-manager-changes.md`.
- **Review round 2 (v2 designs):** Patients list buttons 35 px; one floating **Print** drop-down (Patient file label, Fee receipt) on the list and the patient page, **Visit token and the registration slip removed**; after Take cash the **same New visit page** shows the paid view (`?visit=`, reload-safe; `/opd/visits/<id>/done` removed); **Register patient** as a 12-column card with Date of birth and Age side by side (live age, `20 y 7 m 0 d`), **Next UHID** box (new `GET /patients/uhid/next`), phone match strip, and the optional fields Title, Relation, Relative name, Consultant, Referred by, Category, Organisation, Staff number (new migration `20261210120000_patient_registration_fields`); **Patient overview** filled with cards from one limited call (new `GET /patients/:id/overview`), privacy by permission. Details: `docs/decisions/decisions-manager-changes.md`.

## 9 Dec 2026 (Bill this, blocked medicines, realistic dev data)

- **Bill this** puts every sellable medicine of the prescription into the basket with the quantity worked out from dose x times a day x days, rounded up (a syrup in ml and an inhaler in puffs are rounded up to whole bottles and inhalers when the strength text says how much one holds). The prescription has no exact-quantity field, so the quantity is always worked out; the doctor's words show under the medicine name ("Prescribed: 1 tablet, Once a day, 15 days = 15 tablets"). The prescription window has a **Whole course** column.
- A medicine left out gets one exact sentence each (GST not set, out of stock with the same medicine in stock, expired, not in the medicine list, not at this branch, already given or marked). The generic "or" sentence is gone.
- In the counter search a medicine that cannot be sold stays visible; pressing it or Enter says why. GST not set: a **Set GST** link (people who may write masters) to the box "Medicines without a GST rate", else "Ask your pharmacy admin". API: `GET /pharmacy/counter/medicines` has a new additive field `blockedReason` (GST_NOT_SET, OUT_OF_STOCK, EXPIRED); the prescription lines have `totalDose`. No behaviour or migration changed.
- Bulk GST already existed (`PATCH /pharmacy/medicines-gst/bulk`, `pharmacy.masters.write`, audited with counts only, box under the Medicines list); nothing new was needed except the links.
- Singular and plural fixed across Pharmacy ("1 of 1 medicine still to give", "1 day left", "1 prescription waiting", ...).
- **Dev data (`npm run dev:reset`):** every medicine has GST 5% or 12% except exactly three left blank on purpose (Clobetasol cream, Folic acid 5 mg, Iron and Folic acid); tablets and capsules are sold loose; prescriptions fit the form (1 tablet, 1 capsule, ml for syrups, puffs for inhalers, drops) with countable frequencies; the prescription of Vasanthi Bhat (Glimepiride, Atorvastatin, Domperidone) is written by hand, always has stock and fills the basket with 15 / 15 / 30 tablets. The worked totals of the manual test do not change (they use only the `MT-` medicines); the counts that did change (Missing GST list 5 rows, dashboard "4 medicines have no GST rate") are updated in the manual test file.
- Tests: API (units, `totalDose`, `blockedReason`), web (basket mapping and reasons, search reasons, Set GST link, plural), seed spec, Playwright (Bill this basket and reason lines, blocked search results).

## 9 Dec 2026 (Pharmacy UI polish round 2)

- Sidebar: **Pharmacy mode**. Inside Pharmacy (and the counter) the sidebar shows the Pharmacy menu with a link **← Hospital menu** (not shown to a person who has only Pharmacy rights); outside, Pharmacy is one plain item of the main menu. Exactly one item is highlighted (pure matching functions, unit-tested); thin dark scrollbar; the admin menu fits a 1920 x 1080 screen without scrolling.
- One set of form blocks (FormCard, FormGrid, CheckField, ItemGrid, FileField, FormActions; windows get a footer) used by the Counter, Opening stock, Purchase orders (New and Receive windows), Transfers, Stock changes and every other Pharmacy list, form and Settings page: same control height, labels, gaps and columns; lists sit inside a card.
- Counter: the Customer box is a switch (Walk-in, Saved customer, Staff or IPD); the page title is **New sale**.
- Dashboard: "Set up your pharmacy" is one compact line (progress, Show/Hide steps, Dismiss for now), open by itself while fewer than 3 steps are done, two-column one-line steps, dismissal kept in the browser (step names only) until a step changes, gone when all 6 are done.
- Settings pages: one white card per page with the title and **Show help** in the card header; the active item of the left list is clearly marked and the items are darker.
- No API behaviour and no migration changed. Tests: web unit specs (active item, Pharmacy mode, form blocks, counter switch, set-up card, settings card) and Playwright (Pharmacy mode switching, sidebar height at 1920 x 1080, counter customer switch). Manual test file updated.

## 9 Dec 2026 (Pharmacy UI restructure)

- Sidebar: placeholder entries (IPD wards, Lab and radiology, Online booking) are hidden from Pharmacy-only people (Pharmacist, Pharmacy Admin). **The Receptionist, Nurse and Doctor still see IPD and Lab (and Online booking) until those modules get permission codes.** "Dr Dr." fixed: the title is added once.
- Pharmacy is an expandable sidebar group (Dashboard; Sell, Stock, Lists, Money, Reports) with items by permission and a lazy red badge of open prescriptions (`GET /pharmacy/prescriptions/open-count`). The in-page tab bar and KPI tiles are gone; every page has a title and one line of purpose; only the open list is fetched.
- Settings > Pharmacy (seven pages) holds all set-up; working pages show only "Change in Settings". A Pharmacy Admin can open Settings with only `pharmacy.settings.write`.
- Pharmacy dashboard (`GET /pharmacy/dashboard`, one call, per permission): Pharmacist view and admin view, set-up checklist, money cards, needs attention, 7-day chart, top sellers.
- Reports > Day collection (`GET /pharmacy/reports/day-collection` and `/export`): cash, UPI, credit, sold, returns, net by person.
- Shifts are hidden from the screens (Shifts page, My shift, Open shifts, Counters, the require-shift switch, the counter strip); the backend and Postman stay dormant on purpose.
- First-time Opening stock page and guidance on every empty list.
- Tests: new API specs (dashboard, day collection, open count), web specs (nav by role, dashboard, settings, day collection), Playwright specs rewritten for the menu; Postman: 10 new requests. Manual test file renumbered (W14 Shifts removed).
- Details: `docs/decisions/decisions-pharmacy-ui.md`.

## 9 Dec 2026 (every doctor sees the Pharmacy stock quantity)

- The ready-made Doctor role template holds `pharmacy.stock.check` (also a floor permission, so a hospital or branch without the Pharmacy can still give the Doctor role). New hospitals and `dev:reset` get it with no extra role.
- `roles:upgrade` now also adds the Pharmacy codes of the Doctor template to the existing Doctor role (non-system, named Doctor or code DOCTOR, holds `opd.doctors.own`; adding only, never switching a row; audit with codes). Dry run first, then `--apply`. Applied on the dev database for Nandavana (1 code); Sagarika (no Pharmacy) not applied.
- The stock hint still returns a quantity only. New: when a medicine is not in stock, `sameInStock` lists up to three brand names of active medicines with the same composition and strength that are in stock in this branch (names only); the prescription box shows "Same medicine in stock: ...".
- Two existing tests were updated for the deliberate change (`pharmacy-roles.spec`, `pharmacy-availability.endpoints.spec`). Manual test file: step 1.3 (custom role) removed, W7.6 to W7.8 and W20.4 rewritten.

## 9 Dec 2026 (Pharmacy Postman collections run on the dev data)

- The 11 Pharmacy Postman collections no longer hold Lakeshore: `branchCode` and the emails are collection variables with the Nandavana defaults (the OPD method), the passwords come from the environment (Hospigo Local needs only `baseUrl`, `staffPassword`, `superadminPassword`). A ready-made environment `postman/environments/hospigo-isolated.postman_environment.json` (no secrets) overrides them with the Lakeshore values. Only a missing password stops the first request.
- Data of every run starts with `MT-` and is new each run (codes, names, lots, invoices, coupons, keys). The billing collection uses the business profile that already bills, closes only the shift it opened and switches its licence off again.
- Docs: `docs/guides/manual-test-pharmacy-full.md` section 2, `docs/guides/postman-run.md` (section 1b), `docs/guides/dev-accounts.md`. No seed change: Nandavana already has the Pharmacist and the Pharmacy Admin.

## 9 Dec 2026 (fixes after the first manual test of the Pharmacy billing screens)

- Counter: no double bill after a lost answer (basket locked, same key, Check again), Bill this uses medicine ids and the prescribed quantity, change-batch menu on each line.
- API: `prescribedUnits` on prescription lines, `counter/medicines?ids=`, `counter/medicines/:id/batches`, `customers/staff-search`.
- Customers: staff are found through the pharmacy staff search (no staff-list right needed).

## Unreleased: Pharmacy billing web screens (W1 to W11), 9 Dec 2026

- New screens on the Pharmacy page: home tiles, Billing settings, GST on medicines and the missing-GST list, the counter, Bills and My bills with A4, A5 and plain text print, Customers and Dues (with receipts and Excel), Offers, Returns with credit notes, Shifts and Department supply, Reports.
- API: `GET /pharmacy/sales/mine`; `unitRatePaise` on the quote and the bill; `medicineId` on prescription lines; payment modes open to people who take dues or returns; department bills print "Paid by patient, given to hospital department <name>".
- Test fixtures and browser-test data now use realistic names (Lakeshore Hospital, Greenfield Hospital); a scan test keeps Demo, Mock, Test, Seed, Sample, North and South out.
- Fixed: a click on a Pharmacy home tile did not switch the tab.

## YYYY-MM-DD — Phase X Step Y — <short title>

- **Commit hash(es):** <hashes or unverified>
- **Added:** …
- **Changed:** …
- **Removed:** …
- **Fixed:** …
- **Database (migrations, roles, RLS):** …
- **New .env keys (names only):** …
- **Tests:** <count and coverage, or unverified>
- **Decisions:** …
- **Follow-ups and open items:** …
```

---

## Unreleased

## 2026-12-08 — Pharmacy billing, Parts 8 to 19 (12 stacked local branches, not pushed)

- **Commit hash(es):** see `git log` of `feature/pharmacy-p8-business-profile` then `feature/pharmacy-p9-medicine-settings` then `feature/pharmacy-p10-counter-sale` then `feature/pharmacy-p11-bill-print` then `feature/pharmacy-p12-credit-dues` then `feature/pharmacy-p13-discounts-offers` then `feature/pharmacy-p14-returns` then `feature/pharmacy-p15-cash-closing` then `feature/pharmacy-p16-department-supply` then `feature/pharmacy-p17-old-data-import` then `feature/pharmacy-p18-reports-home` then `feature/pharmacy-p19-hardening`.
- **Added:** pharmacy business profile and number series; GST and expiry window per medicine; counter sale and quote; the pharmacy's own ledger; bill print data (A4, A5, plain text); customers, credit and dues; offers and discounts; returns and credit notes; counters, shifts and cash closing; department supply summary; old-data import helpers; admin reports and the home summary; a clear 429 message; a Pharmacy browser smoke test; a Postman collection.
- **Changed:** Pharmacist and Pharmacy Admin role templates (13 new permission codes, 30 in all); old `.xls` upload now answers its own reason.
- **Database (migrations, roles, RLS):** `20261208090000_pharmacy_business_profile`, `20261208100000_pharmacy_medicine_settings`, `20261208110000_pharmacy_sales`, `20261208120000_pharmacy_credit_dues`, `20261208130000_pharmacy_offers`, `20261208140000_pharmacy_returns`, `20261208150000_pharmacy_cash_closing`; every new table has forced row level security; money tables are append-only.
- **Tests:** see `docs/decisions/decisions-pharmacy-billing.md` and the final report of the run.
- **Decisions:** `docs/decisions/decisions-pharmacy-billing.md`.
- **Follow-ups and open items:** the web screens of Parts 8 to 18 are not built; manager questions listed in the decisions file.

## 2026-12-06 — Pharmacy review fixes, other items (branch `feature/pharmacy-review-fixes`)

- **Inbox:** the prescription inbox no longer cuts off at 1000 prescriptions: the status, "open only" and search filters and the paging run in SQL, the total is real (`candidateCap` removed).
- **Rate limits:** the Pharmacy upload (opening import), export (medicine and supplier lists, opening template, errors file) and write routes (every POST, PUT, PATCH) are limited per person per minute with the same Redis counter as the login (429 and `Retry-After`). Limits are in `PHARMACY_RATE_LIMITS` (write 120, upload 10, export 20); optional env keys `PHARMACY_RATE_LIMIT_WRITE_PER_MIN`, `PHARMACY_RATE_LIMIT_UPLOAD_PER_MIN`, `PHARMACY_RATE_LIMIT_EXPORT_PER_MIN`. The medicine and supplier list upload goes through the shared imports route and is not limited here yet.
- **Database:** migration `20261204170000_pharmacy_trigger_search_path` pins `search_path = pg_catalog, public` on the 20 Pharmacy trigger functions (ALTER FUNCTION, bodies unchanged); a catalog test fails on any unpinned Pharmacy trigger function. No table, grant or RLS change.
- **Small fixes:** notices use the injected clock; supplier returns list without an N+1; the expiring-days save button waits while it saves; unused web exports removed; a sentence for every error code the API can send.
- **CI (branch `ci/faster-ci`):** `cancel-in-progress` applies to pull requests only.
- **Decisions:** `docs/decisions/decisions-plan-deviations.md`.

## 2026-12-06 — Pharmacy review fixes: stock.import (branch `feature/pharmacy-review-fixes`)

- **Changed:** approving and undoing an opening stock import now need the new permission `pharmacy.stock.import` (a whole-branch stock change). Upload, preview and the list stay on `pharmacy.stock.receive`. The PharmacyAdmin starting set holds it; the Pharmacist does not.
- **Database (migrations, roles, RLS):** no migration. **Run `npm run prisma:seed` on each database (adds the code) and `npm run roles:upgrade` so existing PharmacyAdmin roles get the new tick** (SuperAdmin and Admin get every Pharmacy code automatically; `npm run dev:reset` covers the dev data).

## 2026-12-06 — Pharmacy hardening (branch `feature/pharmacy-hardening`)

- **Commit hash(es):** unverified (see the branch)
- **Changed:** creating a purchase order needs an idempotency key (same key and request replays the order, another request is 409); a second opening import approved at the same moment for the same branch and year answers 409 ALREADY_POSTED_FOR_PERIOD.
- **Database (migrations, roles, RLS):** `20261204160000_pharmacy_hardening` (composite foreign keys for the opening import people and medicine, stricter import status guard, transfer lines change only while in transit), `20261204161000_pharmacy_append_only` (view log, PO receipt links and posted opening-import rows refuse UPDATE, DELETE and TRUNCATE, owner included), `20261204162000_pharmacy_po_idempotency` (key and hash on purchase orders). No new table, no grant change.
- **Decisions:** `docs/decisions/decisions-hardening.md` (includes the note on the race that appears when billing sets GIVEN).

## 2026-12-06 — Pharmacy P4(b) audit fixes (branch `feature/pharmacy-p4b-stock-screens`)

- **Commit hash(es):** unverified (see the branch)
- **Changed:** the stock audit approval now posts `counted - the system quantity stored when the count was typed` (new column `pharmacy_stock_audit_lines.count_system_quantity`, migration `20261204155000_pharmacy_audit_count_snapshot`); a batch that moved after its count blocks the approval until it is counted again (Recount); an audit can start for a selection (name or code, form, letters); the audit list returns summaries only.
- **Fixed:** the first approval rule could take a sale off twice (audit finding H1); the wording "two people" for an audit is withdrawn (two permissions, one person may hold both).
- **Database (migrations, roles, RLS):** one migration (one column, one check, one grant). No new table, so no new RLS entry.
- **Decisions:** `docs/decisions/decisions-p4b-stock-screens.md` (points 2, 3, 4 and 11).

## 2026-12-06 — Pharmacy P4(b), remaining stock screens (branch `feature/pharmacy-p4b-stock-screens`)

- **Commit hash(es):** unverified (see the branch)
- **Added:** a **Stock changes** tab in the Pharmacy page with write-off (reason required), disposal of expired stock, supplier returns (kept apart from a write-off) and the stock audit (count sheet, differences, approve as adjustments, cancel); routes `POST /pharmacy/stock/write-offs`, `POST /pharmacy/stock/disposals`, `POST|GET /pharmacy/stock/supplier-returns` (and `/:id`), `POST|GET /pharmacy/stock/audits` (and `/:id`), `PUT /pharmacy/stock/audits/:id/counts`, `POST /pharmacy/stock/audits/:id/approve|cancel`; every action writes a branch notice, and the existing batch correction (`adjust`) now writes one too; Postman collection `hospigo-pharmacy-stock-changes`.
- **Changed:** the Transfers tab now shows only transfer notices (other kinds belong to Stock changes).
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** two migrations, `20261204140000_pharmacy_supplier_returns` (2 tables, append-only) and `20261204150000_pharmacy_stock_audits` (2 tables, one open audit per branch, guard triggers); all four tables have `tenant_id`, forced RLS and explicit GRANTs (no DELETE). No new permission codes (uses `pharmacy.stock.writeoff`, `pharmacy.stock.adjust`, `pharmacy.stock.audit`), so no `roles:upgrade`.
- **New .env keys (names only):** none.
- **Tests:** API 1703 to 1747 tests (127 to 130 suites). Web 2260 to 2279 tests (207 to 210 suites).
- **Decisions:** `docs/decisions/decisions-p4b-stock-screens.md`.
- **Follow-ups and open items:** a PDF or print of the audit sheet; audit by shelf location; partial approval of an audit; a reason list for write-offs; Playwright.

## 2026-12-06 — Pharmacy P6, doctor stock check (branch `feature/pharmacy-p6-doctor-stock-check`)

- **Commit hash(es):** unverified (see the branch)
- **Added:** `GET /pharmacy/stock/availability` (the quantity of the asked medicines that can be sold in the caller's own branch today, expired stock not counted, quantity only); a new permission code `pharmacy.stock.check` (a tick box for doctors); a read-only line "In stock here: ..." under a picked medicine in the OPD prescription box, shown only when Pharmacy is on for the branch and the doctor holds the tick; Postman collection `hospigo-pharmacy-stock-check`.
- **Changed:** the Pharmacy permission catalog now has 16 codes (two tests that counted 15 were updated on purpose); the PharmacyAdmin starting set holds the new code; the doctor tick alone does not open the Pharmacy section (nav and page ignore it).
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** none. A new reference row (permission code) needs `npm run prisma:seed` on each database; **`npm run roles:upgrade` is needed** so existing PharmacyAdmin roles get the new tick (SuperAdmin and Admin get all Pharmacy codes automatically). No OPD table is read or written by the new route; the OPD change is web only.
- **New .env keys (names only):** none.
- **Tests:** API 1694 to 1703 (127 suites; new: availability endpoint spec 9; two catalog tests now say 16); web 2249 to 2260 (207 suites; new: hint 4, editor 3, route 2, nav 1, consult page 1); lint, format and TypeScript clean. Playwright not added.
- **Decisions:** `docs/decisions/decisions-p6-doctor-stock-check.md`.
- **Follow-ups and open items:** giving the Doctor role the new tick by default (a role template change); a stock hint in the amend panel; showing the nearest branch that has the stock.

## 2026-12-06 — Pharmacy P1b, purchase orders (branch `feature/pharmacy-p1b-purchase-orders`)

- **Commit hash(es):** unverified (see the branch)
- **Added:** the Purchase orders tab (create an order, the button "Add all low-stock medicines", change a draft, send, approval when the setting is on, cancel, close a partly delivered order, print the order from the browser, receive a delivery against the order with partial deliveries and several batches, price history per medicine); routes under `/pharmacy/purchase-orders` and `GET /pharmacy/medicines/:id/supplier-prices`; two settings (`poRequiresApproval`, off by default, and `poNumberFormat`, default `PO/{FY}/{SEQ}`) on `/pharmacy/stock/settings`; migration `20261204130000_pharmacy_purchase_orders`; Postman collection `hospigo-pharmacy-purchase-orders`.
- **Changed:** nothing existing (goods receipts are used as they are; the link to an order is a new table).
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** four tables, `pharmacy_purchase_orders`, `pharmacy_purchase_order_lines`, `pharmacy_po_receipt_lines`, `pharmacy_po_counters`, forced RLS, no delete for the application login; triggers for the status path, draft-only edits, and "never more than ordered" (with a row lock); two columns on `pharmacy_settings`. No new permission code (the buying side is `pharmacy.stock.receive`, approval is `pharmacy.settings.write`); `roles:upgrade` is not needed.
- **New .env keys (names only):** none.
- **Tests:** API 1637 to 1694 (126 suites; new: endpoint 23, DB 11, number format spec); web 2226 to 2249 (204 suites; new: screen 10, errors 3, routes 5, print page 3, page 1); lint, format and TypeScript clean. Playwright not added.
- **Decisions:** `docs/decisions/decisions-p1b-purchase-orders.md`.
- **Follow-ups and open items:** manager question Q10 stays open (approval default off, number format a setting); sending by email; supplier price table is a query for now.

## 2026-12-06 — Pharmacy P1c(a), branch transfers (branch `feature/pharmacy-p1c-branch-transfers`)

- **Commit hash(es):** unverified (see the branch)
- **Added:** the Transfers tab (send stock to another branch, In Transit, the receiving branch confirms what arrived, a shortfall is flagged to both branches, a list of what was sent and what is coming, notices on the tab); routes under `/pharmacy/transfers` and `/pharmacy/notices`; modules `pharmacy-transfers` and `pharmacy-notices` (the smallest notification: an in-app row per branch); migration `20261204120000_pharmacy_transfers_and_notices`; Postman collection `hospigo-pharmacy-transfers`.
- **Changed:** nothing existing; the stock engine's TRANSFER_OUT and TRANSFER_IN are used as they are.
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** three tables, `pharmacy_transfers`, `pharmacy_transfer_lines` and `pharmacy_notices`, forced RLS, no delete for the application login, triggers that allow a transfer to change once (IN_TRANSIT to RECEIVED or RECEIVED_WITH_DIFFERENCE), a line's received quantity to be set once, and a notice to be marked read once. No new permission code (send and confirm need `pharmacy.stock.adjust`); `roles:upgrade` is not needed.
- **New .env keys (names only):** none.
- **Tests:** API 1609 to 1637 (123 suites; new: endpoint 21, DB 7); web 2209 to 2226 (200 suites; new: screen 8, errors 3, routes 5, page 1); lint, format and TypeScript clean. Playwright not added.
- **Decisions:** `docs/decisions/decisions-p1c-branch-transfers.md`.
- **Follow-ups and open items:** no cancel (a reverse transfer instead); a transfer number; transfers of a medicine by chosen batch; email for notices.

## 2026-12-06 — Pharmacy P2a(b), prescription printing (branch `feature/pharmacy-p2a-prescription-print`)

- **Commit hash(es):** unverified (see the branch)
- **Added:** `GET /pharmacy/prescriptions/:id/print-data` (patient, doctor as completed, medicines with the pharmacy marks; writes a PRINT row to the view log); the page `/app/pharmacy/prescriptions/:id/print`, which prints through the hospital's existing PRESCRIPTION template; a Print link in the prescription window; Postman checks.
- **Changed:** finding and opening a prescription (list and open routes, and the Prescriptions tab) is now also open to people who hold `pharmacy.prescriptions.print`, so a person with only the print tick can find what to print. Three old page specs that used the print tick as "a Pharmacy permission with no tab" now use `pharmacy.reports.read`.
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** none. No new permission code; `roles:upgrade` is not needed. No `print-templates` file changed (the template routes only need a signed-in person).
- **New .env keys (names only):** none.
- **Tests:** API 1604 to 1609 (121 suites; new: print route 5); web 2200 to 2209 (197 suites; new: print page and helpers 6, inbox 1, page 1, back-rule fix); lint, format and TypeScript clean. Playwright not added.
- **Decisions:** `docs/decisions/decisions-p2a-prescription-print.md`.
- **Follow-ups and open items:** the PRINT row is written when the print page opens (not when the paper comes out); dosage labels and the pharmacy receipt come with dispensing and billing.

## 2026-12-06 — Pharmacy P2a(a), prescription inbox (branch `feature/pharmacy-p2a-prescription-inbox`)

- **Commit hash(es):** unverified (see the branch)
- **Added:** the Prescriptions tab (cards with masked phone, token, doctor, days left; search by name, token, phone or UHID; open one; mark a line Not taken, Bought outside or back to Pending; the view log; the days setting); routes under `/pharmacy/prescriptions`; module `pharmacy-prescriptions`; migrations `20261204100000_pharmacy_settings_rx_days` and `20261204110000_pharmacy_rx_lines_and_view_log`; Postman collection `hospigo-pharmacy-prescription-inbox`.
- **Changed:** `GET` and `PUT /pharmacy/stock/settings` also carry `prescriptionValidDays` (1 to 30, default 3); the old `expiringSoonDays` body still works.
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** one column on `pharmacy_settings`; two tables, `pharmacy_rx_line_states` and `pharmacy_rx_view_log` (insert only), forced RLS, no delete for the application login, a trigger that keeps a mark in the branch of its line. No new permission code; `roles:upgrade` is not needed. No OPD table is written.
- **New .env keys (names only):** none.
- **Tests:** API 1570 to 1604 (121 suites; new: endpoint 21, rules 8, DB 5); web 2182 to 2200 (196 suites; new: inbox 9, helpers 3, routes 5, page 1); lint, format and TypeScript clean. Playwright not added.
- **Decisions:** `docs/decisions/decisions-p2a-prescription-inbox.md`.
- **Follow-ups and open items:** dispensing sets Given and Partly given later; printing is the next PR; lists read at most 1000 prescriptions of the window.

## 2026-12-06 — Pharmacy P1c(b), opening stock import (branch `feature/pharmacy-p1c-opening-import`)

- **Commit hash(es):** unverified (see the branch)
- **Added:** the Opening stock tab (Excel template, upload with a preview and row errors in words, errors-only download, approve, undo as a whole, past imports); routes under `/pharmacy/stock/opening-imports`; migration `20261204090000_pharmacy_opening_import`; Postman collection `hospigo-pharmacy-opening-import`.
- **Changed:** the stock engine accepts an optional `reference` on `receiveGoods` and `adjust` (existing callers unchanged); `postFileOnce` in the web imports client is generic; two helpers of `xlsx-file.ts` are exported.
- **CI (separate PR, branch `ci/faster-ci`, not stacked):** CI now runs once per pull request (no run for a plain push to a feature branch), caches Prisma engines and the Next build cache, and skips the heavy steps for docs-only pull requests while the job `ci` still finishes green. Before merging it, remove `ci (push)` from the required checks (steps in `docs/plans/pr-ci-faster.md`).
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** two tables, `pharmacy_opening_imports` and `pharmacy_opening_import_rows`, forced RLS, no delete for the application login, a trigger that allows only PREVIEW to POSTED to UNDONE, a partial unique index (one posted import per branch and financial year). No new permission code; `roles:upgrade` is not needed.
- **New .env keys (names only):** none.
- **Tests:** API 1519 to 1570 tests (118 suites; new: endpoint 12, rules 31, DB 8); web 2167 to 2182 (193 suites; new: panel 8, routes 6, page 1); lint, format and TypeScript clean. Playwright not added.
- **Decisions:** `docs/decisions/decisions-p1c-opening-import.md`.
- **Follow-ups and open items:** Playwright test for the tab; paging of the past-imports list; "replace existing batch" mode.

## 2026-12-05 — Pharmacy role change (branch `feature/pharmacy-p1-4b-stock-screens`)

- **Commit hash(es):** unverified (see the branch)
- **Added:** tests that the application login cannot write the stock quantity even with the flag set and cannot change identity, cost, MRP, expiry or pack columns; a test of the hospital-zone helper; Postman checks for the new roles.
- **Changed:** the Pharmacist template holds `pharmacy.stock.adjust` instead of `pharmacy.stock.receive` (PharmacyAdmin holds both); cost prices are tied to `pharmacy.stock.receive` only; the Receipts view is shown only to people who may receive; the engine spec uses the real hospital day (a fixed date went stale once the clock passed it).
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** none. Role templates apply only to roles made after this change; `roles:upgrade` is not needed.
- **New .env keys (names only):** none.
- **Decisions:** `docs/decisions/decisions-p1-4b.md` (item 4).

## 2026-12-04 — Pharmacy P1-4b, stock screens (branch `feature/pharmacy-p1-4b-stock-screens`)

- **Commit hash(es):** unverified (see the branch)
- **Added:** the Stock tab of the Pharmacy page (On the shelf, Batches, Receipts), the Receive goods form with a live preview from the API, a batch window with history and a small "Correct this batch" form, the expiring-soon days field, Next route handlers under `/api/staff/pharmacy/stock`, the copy file `staff-copy/pharmacy-stock.ts`, realistic stock in the Nandavana dev data (8 supplier invoices through the real route), the Playwright spec `e2e/pharmacy-stock.spec.ts`.
- **Changed:** the Pharmacy page tests that used `pharmacy.stock.read` for "no tab" now use another permission; the Suppliers e2e test expects three tabs.
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** none.
- **New .env keys (names only):** none.
- **Tests:** web 2130 to 2165 (188 to 191 suites); API 1511 to 1512 (showcase setup spec +1 case); Playwright stock spec 8 tests; lint, format and TypeScript clean.
- **Decisions:** `docs/decisions/decisions-p1-4b.md`.
- **Follow-ups and open items:** GRN numbers; selling and billing; write-off, supplier return and transfer screens; the docs number of the Nandavana PharmacyAdmin was corrected to `PA002`; empty shelf cells now carry a screen-reader label.

## 2026-12-04 — Pharmacy P1-4a, stock API (branch `feature/pharmacy-p1-4a-stock-api`)

- **Commit hash(es):** unverified (see the branch)
- **Added:** `/pharmacy/stock` routes (settings, overview, batches, batch history, adjust, receipt preview, receive, receipts list and one); migration `20261203150000_pharmacy_settings` (the days for "expiring soon"); Postman collection `hospigo-pharmacy-stock`.
- **Changed:** an invalid batch number in a receipt line now names its line.
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** one table, `pharmacy_settings`, forced RLS, no delete.
- **New .env keys (names only):** none.
- **Tests:** API 1480 to 1511 (113 to 114 suites); web 2130 unchanged; Postman stock collection 35 requests, 60 assertions, 0 failed; lint and format clean.
- **Decisions:** `docs/decisions/decisions-p1-4a.md`.
- **Follow-ups and open items:** screens (P1-4b); GRN numbers; selling and billing.

## 2026-12-04 — Pharmacy P1-3, stock tables, rules and engine (branch `feature/pharmacy-p1-3-stock-engine`)

- **Commit hash(es):** unverified (see the branch)
- **Added:** migrations `20261203130000_pharmacy_stock_tables` and `20261203140000_pharmacy_stock_rules` (goods receipts, receipt lines, stock batches, stock movements, reconcile view, SQL helpers and triggers); the stock engine (`pharmacy-stock/engine/`); the pack-structure lock after stock (API 409, Excel exception row, database trigger).
- **Changed:** `PharmacyMedicinesService.hasStockBatches` is a real lookup; the branch on/off switch takes the same advisory lock as receiving.
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** four forced-RLS tables, append-only triggers, quantity cache guard, deferred receipt proof, column-level UPDATE on the cache column for row locking only.
- **New .env keys (names only):** none.
- **Tests:** API 1361 to 1480 (110 to 113 suites); web 2130 unchanged; lint, format and build clean.
- **Decisions:** `docs/decisions/decisions-p1-3.md`.
- **Follow-ups and open items:** routes and screens (P1-4a, P1-4b); GRN numbers; opening-stock import; selling and billing.

## 2026-12-04 — Pharmacy P1-1b, medicine pack structure (branch `feature/pharmacy-p1-1b-pack-structure`)

- **Commit hash(es):** unverified (not committed yet)
- **Added:** migration `20261203120000_pharmacy_medicine_pack_structure` (`packs_per_box`, `pack_unit`, `can_be_sold_loose`); `packUnits` list in `GET /pharmacy/medicines`; three Excel columns (Packs per box, Pack unit, Sold loose); pack name, box and loose fields in the medicine form; the hook for the pack-structure lock.
- **Changed:** `pack_size` is now `units_per_pack` everywhere (old Excel heading Pack size still read).
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** one migration (rename, three columns, two CHECKs; grants restated). Existing rows: loose = units per pack above 1.
- **New .env keys (names only):** none.
- **Tests:** API 1346 to 1361 (109 to 110 suites); web 2126 to 2130 (188 suites); Postman medicines 54 requests, 92 assertions, 0 failed; browser pharmacy specs 12 passed; lint and format clean.
- **Decisions:** `docs/decisions/decisions-p1-1b.md`.
- **Follow-ups and open items:** the lock after stock is wired in P1-3.

## 2026-12-04 — Dev seed cleanup (branch `chore/dev-seed-cleanup`)

- **Commit hash(es):** unverified (not committed yet)
- **Added:** `npm run prisma:seed-fixtures` (the test fixtures; refuses any database except `hospigo_test`, guard in `src/config/fixture-seed-guard.ts`); `npm run prisma:seed-browser-people` (the Pharmacist and PharmacyAdmin the browser and Postman tests sign in as; same guard); in the showcase (`dev:reset`): the modules of each hospital as data (Nandavana: OPD, IPD, Lab, Radiology, Online booking, Pharmacy), a Pharmacist (Lakshmi Prabhu) and a PharmacyAdmin (Mahesh Shetty) at Nandavana, five suppliers, the medicine master fields on the 30 medicines; a "Before you reset" checklist in `docs/guides/dev-commands.md`.
- **Changed:** `npm run prisma:seed` is reference data only (no hospital, person or patient, anywhere); `e2e:fresh` seeds through the two new commands; the two Indigo people of the development database are Anil Deshmukh and Divya Menon (`firstname.lastname@indigo.example.org`); `docs/guides/dev-accounts.md` rewritten for the real-named hospitals; `CLAUDE.md` and `.cursor/rules/hospigo.mdc` carry the dev-data rule; staging checklist, e2e and Postman guides and the three Pharmacy Postman descriptions corrected.
- **Removed:** `seedDevPharmacyStaff` and its file `prisma/seeds/pharmacy-dev.ts` (the fixtures no longer create a Pharmacy login).
- **Database (migrations, roles, RLS):** none.
- **New .env keys (names only):** none.
- **Tests:** API 1319 to 1346 (106 to 109 suites: guard 16, showcase data 6, showcase setup 5); web 2126 (188 suites) unchanged; browser 114 passed, 10 skipped unchanged; Postman p1-0 (14 requests, 16 assertions), medicines (49, 82) and suppliers (40, 65) 0 failed; lint and format clean.
- **Decisions:** `docs/decisions/decisions-dev-seed-cleanup.md`.
- **Follow-ups and open items:** the owner runs `npm run dev:reset` after merging (removes the Demo hospitals from `hospigo`); the test fixtures still carry Demo, Mock and Seed words in `hospigo_test` (renaming them is a separate job).

## 2026-12-03 — Pharmacy P1-2, suppliers (branch `feature/pharmacy-suppliers`)

- **Commit hash(es):** unverified (not committed yet)
- **Added:** migration `20261203110000_pharmacy_suppliers` (table `pharmacy_suppliers`); API `GET|POST /pharmacy/suppliers`, `GET|PUT /pharmacy/suppliers/:id`, `GET /pharmacy/suppliers/export`; import type `SUPPLIERS` (Excel upload) and an xlsx export; a Suppliers tab on the Pharmacy page; Postman collection `hospigo-pharmacy-suppliers`; browser spec `e2e/pharmacy-suppliers.spec.ts`.
- **Changed:** the upload page `/app/pharmacy/upload` offers medicines and suppliers; the import service decides per list who may use it (`allowedTypes`): suppliers need `pharmacy.masters.write` and are not opened by `opd.masters.write`; `ImportsScreen` hides Pharmacy-only lists unless asked; the Pharmacy page fetches the two lists together.
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** one migration, one new table with forced RLS and its policy; SELECT/INSERT/UPDATE for the app login (no delete), ALL for the owner, nothing for HQ, patient or security. Applied to `hospigo_test` only; the dev database command is in the PR text. The import type row `SUPPLIERS` comes from the reference seed (run it on deploy).
- **New .env keys (names only):** none.
- **Tests:** API 1273 to 1319 (103 to 106 suites); web 2103 to 2126 (186 to 188 suites); browser 107 to 114 passed, 10 skipped (opt-in screenshots); Postman `hospigo-pharmacy-suppliers`: 40 requests, 65 assertions, 0 failed; lint and format clean.
- **Decisions:** `docs/decisions/decisions-p1-2.md` (the code is typed, as for the other masters; suppliers are Pharmacy-only for the upload; Excel built in this PR).
- **Follow-ups and open items:** P1-3 (generic stock records and engine) next. GSTIN and drug licence have no format check yet. The Excel upload matches codes exactly while Add matches case-insensitively.

## 2026-12-03 — Pharmacy P1-1, medicine master (branch `feature/pharmacy-medicine-master`)

- **Commit hash(es):** unverified (not committed yet)
- **Added:** migration `20261203100000_pharmacy_medicine_master` (enum `medicine_schedule`; `medicines` gains strength, unit, pack_size, manufacturer, schedule, hsn_code, reorder_level; new table `pharmacy_branch_medicines`); API `GET|POST /pharmacy/medicines`, `GET|PUT /pharmacy/medicines/:id`, `PUT /pharmacy/medicines/:id/branches/:branchId`, `GET /pharmacy/medicines/export`; allowed units and schedules in `pharmacy-medicines.config.ts`; `@RequireAnyPermission`; MEDICINES upload with seven optional columns and an xlsx export; a Medicines tab on the Pharmacy page, an upload page `/app/pharmacy/upload`; Postman collection `hospigo-pharmacy-medicines`; browser spec `e2e/pharmacy-medicines.spec.ts`.
- **Changed:** the shared upload routes accept `opd.masters.write` OR `pharmacy.masters.write` (a Pharmacy-only person may use the MEDICINES list only); the MEDICINES sample file has seven more columns; `SettingsHelp` takes an optional own page; `ImportsScreen` takes an optional list of types; the isolated browser-test stack allows 300 sign-ins a minute (`AUTH_IP_RATE_LIMIT_PER_MIN`, test stack only) because the suite signs in more often than the default limit; the Pharmacy page shows tabs (a Pharmacist now sees the Medicines tab instead of the empty home, `pharmacy-landing` browser test updated).
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** one migration. New columns carry defaults for every existing row (pack_size 1, schedule NONE, reorder_level 0) with CHECK constraints; the new table has forced RLS, composite foreign keys, SELECT/INSERT/UPDATE for the app login and nothing for HQ, patient or security. Applied to `hospigo_test` only; the dev database command is in the PR text.
- **New .env keys (names only):** none.
- **Tests:** API 1216 to 1273 (100 to 103 suites); web 2070 to 2103 (183 to 186 suites); browser 100 to 107 passed, 10 skipped (opt-in screenshots); Postman `hospigo-pharmacy-medicines`: 49 requests, 82 assertions, 0 failed; lint and format clean.
- **Decisions:** `docs/decisions/decisions-p1-1.md` (branch subset is a new opt-out table because lab tests have none; blank cell leaves the new columns unchanged; OPD doctor picker ignores the branch subset).
- **Follow-ups and open items:** P1-2 suppliers next (after this PR is merged). The Excel upload matches codes exactly while Add matches case-insensitively. Unit text has no database check (the API list decides).

## 2026-12-03 — Pharmacy P1-0, scaffold, roles and access (branch `feature/pharmacy-scaffold`)

- **Commit hash(es):** unverified (not committed yet)
- **Added:** 15 `pharmacy.*` permission codes (`seeds/modules/pharmacy.ts`); role templates Pharmacist and PharmacyAdmin (`pharmacy-stock/pharmacy-roles.ts`); empty API module `pharmacy-stock` with `GET /pharmacy/health` (module switch plus `pharmacy.stock.read`); empty Pharmacy home `/app/pharmacy` with the module switch and a Pharmacy-permission guard; sign-in landing page `/app/landing` (replace redirect) and `landingPathFor` (Pharmacy-only staff land on the Pharmacy home); a sidebar module entry shows only when the module is on AND the person holds a permission of the module (`permissionPrefix` in each module's nav config: OPD and Pharmacy; placeholder modules without codes follow the module switch, a test guards that); `docs/modules/pharmacy/` with the approved plan PDF and a README of phases P1 to P6; owner script `roles:upgrade` (`scripts/upgrade-system-roles.ts`); demo logins `pharmacist1@` and `pharmacyadmin1@demo-north.example.test` (`seeds/pharmacy-dev.ts`); browser spec `e2e/pharmacy-landing.spec.ts`; Postman collection `hospigo-p1-0-pharmacy-access`.
- **Changed:** a person with no `opd.*` permission (a Pharmacist) no longer sees the OPD queue entry; sign-in goes to `/app/landing` (then `/app` for everyone except Pharmacy-only staff); `shellNavFromEnabledModules` takes an optional permissions list; `staff.config.ts` adds the two templates (one line); `staff.endpoints.spec.ts` expects the two new templates.
- **Removed:** the "Coming later" placeholder on `/app/pharmacy`.
- **Database (migrations, roles, RLS):** none. New permission codes reach Super Admin and Admin of new hospitals through `ensureSystemRolesForTenant`; existing hospitals get them from the new owner script `npm run roles:upgrade` (dry run by default, `--apply` adds; system roles only, only adds, audit with codes only).
- **New .env keys (names only):** `WEB_LANDING_HOSPITAL` (optional, default `/app/landing`).
- **Tests:** API 1175 to 1216 (97 to 100 suites), web 2042 (measured on clean develop) to 2070 (179 to 183 suites); browser 100 passed, 10 skipped (opt-in screenshots); Postman p1-0: 14 requests, 16 assertions, 0 failed; lint and format clean.
- **Decisions:** `docs/decisions/decisions-p1-0.md`.
- **Follow-ups and open items:** when IPD, Lab, Radiology or Online booking get their first permission code, set their `permissionPrefix` (a test fails until then); run `roles:upgrade` on every deploy that adds codes.

## 2026-12-03 — Phase 3 groundwork, run 2, part 2 — charge item category for Radiology (branch `feature/charge-item-category`)

- **Commit hash(es):** unverified (not committed yet)
- **Added:** migration `20261203090000_charge_item_category` (enum `charge_item_category`, `charge_items.category` default LAB, `charge_items.modality`, two CHECK constraints, index); API `GET|PUT /settings/tests`, `GET /settings/tests/radiology-suggestions`, `POST /settings/tests/radiology-suggestions/confirm` (`masters-admin/tests-admin.service.ts`); Excel TESTS columns Category and Modality (optional); web Settings, OPD, Tests page (category filter, search, Edit, likely scans with confirm) and its help block; Postman folder `3 Test category and modality` in collection 8b-masters-setup (the combined Phase 2 file was rebuilt); `e2e/opd-test-category.spec.ts`.
- **Changed:** the TESTS sample file has two more columns; test expectation in `imports.endpoints.spec.ts` for the new header.
- **Removed:** nothing.
- **Database (migrations, roles, RLS):** one migration, two new columns on `charge_items` (forced RLS and its policy unchanged; table-level grants already cover the columns; privilege and RLS tests added).
- **New .env keys (names only):** none.
- **Tests:** see the PR description for before and after counts.
- **Decisions:** a test with category RADIOLOGY must have a modality (database and API); LAB has none; an old Excel file never changes the category of an existing test; there was no test create, list or export screen before, so only list, edit, import and the suggestion list were added; no category snapshot on investigation orders (it would need another column and migration).
- **Follow-ups and open items:** a Radiology study, report and file tables, print types, tax and billing changes are later steps (run 2 plan). Test master "create" and "export" do not exist yet.

## 2026-12-02 — Phase 3 groundwork, run 1 — tooling (branch `feature/phase3-groundwork-tooling`)

- **Commit hash(es):** unverified (not committed yet)
- **Added:** `.github/CODEOWNERS` (owner placeholder `@YOUR-GITHUB-HANDLE`); migration-order check `scripts/ci/check-migration-order.mjs` with tests and a pull-request-only CI step; import-boundary lint (`no-restricted-imports`, only for future `pharmacy-*` and `radiology-*` folders, they never import each other); module checklist in the PR template; per-module files `apps/api/prisma/seeds/modules/{core,opd,pharmacy,radiology,index}.ts`, `apps/web/src/config/modules/*` and `apps/web/src/config/staff-copy/{core,opd,pharmacy,radiology,index}.ts` (pharmacy and radiology empty); `scripts/db/test-db-name.mjs` and `apps/api/src/database/test-db-name.ts` (one rule for the test database name); `npm run test:scripts`.
- **Changed:** `.cursor/rules/hospigo.mdc` carries the CLAUDE.md hard rules (CLAUDE.md is the single source); CLAUDE.md notes the narrow import rule; test-stack ports come from `E2E_API_PORT` and `E2E_WEB_PORT` (3100 and 3101 by default); the test database may be `hospigo_test` or `hospigo_test_<suffix>` through `HOSPIGO_TEST_DB` (every guard still refuses any other name); `create-roles.mjs` creates the extra database only when that variable is set; `build-postman-phase2.mjs` only picks up phase collections (frozen as Phase 2; output identical).
- **Removed:** nothing. `staff-copy.ts` and `modules.ts` became folders with an `index.ts` (imports unchanged).
- **Database (migrations, roles, RLS):** none.
- **New .env keys (names only):** `HOSPIGO_TEST_DB`, `E2E_API_PORT`, `E2E_WEB_PORT` (all optional).
- **Tests:** see the PR description for before and after counts.
- **Decisions:** the strict import rule for the old modules is not enforced yet (they import each other freely); `starter-data.ts` was not split (35 lines, OPD-only rows; a module adds its own starter file when it needs one).
- **Follow-ups and open items:** fill the GitHub handle in CODEOWNERS and turn on "Require review from Code Owners" in the branch protection of `develop`; run 2 (billing, tax, print types) waits for the manager's decisions.

## 2026-12-02 — UI refactor run 2 — step 0a/0b/0c, stages d, e, f (branch `feature/ui-refactor`)

- **Added:** shared Back button in the shell (last in-app page, parent route when none, in memory only; rules in `config/back-routes.ts`, test lists every page route); `AuthLayout` and `PasswordLinkForm` (reset and activate in one); `AuthField` with linked labels and errors; `OneTimePassword` (masked) for the Super Admin reset and HQ Staff; Users tab (`?tab=users`); OPD queue count cards, filter tabs with counts and search; consult page: save bar pinned to the bottom with its measured height published as `--consult-bar-height`, patient column, "Review and complete" with a confirm dialog; e2e specs `back-button`, `reception`, `doctor`, `ui-shots-run2`.
- **Changed:** hospital tab "Super Admin" is "Users"; sign-in, forgot, reset, change, activate and patient login use one frame; hand-written alert paragraphs on OPD and patient pages are `Alert`.
- **Database / API:** none. A migration for a full users list is proposed, not built: `docs/plans/ui-refactor-run2/users-tab-proposal.md`.
- **Tests:** web 1964 to 2035; e2e on the isolated stack: full run 102 tests (82 passed, 10 screenshot tests skipped without `UI_SHOTS_DIR`, 1 failed on an old selector which is fixed, 9 not run behind it); HQ, login and step-2-4 specs re-run 30 of 30.

## 2026-12-02 — UI refactor run 1 — step 0, stage b (shell), stage c (HQ pages) (branch `feature/ui-refactor`)

- **Added:** workspace chip and breadcrumbs in the shell; shared `Menu` (user menu, branch switcher, action menu); HQ Modules matrix (`modules-matrix.tsx`: switches per module and branch, Turn all on/off, n / total with bar, Save and Discard, confirm before switching off, unsaved-changes guard `lib/use-unsaved-guard.tsx`); Branches cards with search, table view, Edit, Modules and New code dialogs; onboarding result screen (`onboard-done.tsx`: masked one-time password, access codes, own next steps, Open hospital, Back to dashboard, Onboard another); hospital tabs stored in the address (`?tab=`); hospital status in the shared status map; screenshot spec `e2e/ui-shots.spec.ts`.
- **Changed:** controls are 44 px high on touch and up to 768 px wide; charts, table headers and labels are blue-grey (no teal); outline buttons have a thin border; mobile menu is the shared Drawer; menu words come from the copy file; HQ menu items have distinct icons; HQ home, activity and the placeholder pages use the shared StatCard, DataTable, Alert, PageHeader, EmptyState; a dialog keeps focus on a control marked `data-autofocus`; stacked phone tables have one line between cards.
- **Removed:** the CLI sentence on the onboarding result; "Sample data" badge on the placeholder pages.
- **Database / API:** none.
- **Tests:** web 1881 to 1964; HQ browser specs updated (hq.spec: onboarding, branches, modules; helper reads the masked password); all HQ browser specs pass on the isolated stack.
- **Decisions / open:** the Super Admin reset and HQ Staff temporary passwords are still plain text in a status line (not masked); the old `IndigoHospitals` component is unused; Back in the browser does not ask about unsaved matrix changes (tab close, reload, links and tab switches do).

## 2026-12-02 — UI refactor stage a — tokens and shared components (branch `feature/ui-refactor`)

- **Added:** `app/tokens.css` (new palette, radii, spacing scale, type scale, motion, focus ring, reduced motion), `app/kit.css`; kit components Alert, Checkbox, Radio, Switch, ConfirmDialog, SecretField, Drawer, StatCard, StatusBadge (one status map: `lib/status/status-map.ts`), FilterTabs, SearchBox, Breadcrumb, EntityCard, Progress, Stepper; empty and error states with icons; development-only gallery at `/dev/kit` (`page.dev.tsx`, left out of production builds by `pageExtensions`); screenshots in `docs/plans/ui-refactor-stage-a/`.
- **Changed:** Tabs link tab and panel (aria-controls, aria-labelledby) and look like underline tabs; Modal makes the page behind inert (shared `dialog-behavior.ts`); PageHeader takes breadcrumbs; body text 14px, page title 28px, controls 36px, control radius 8px, panel radius 12px (app-wide, through tokens); skeleton colour darker so it shows on white.
- **Database / API:** none.
- **Tests:** web 1881 to 1923 (new: kit.spec, kit-page.spec, palette-contrast.spec); no existing spec changed.
- **Follow-ups:** `input-contrast.spec.ts` applies a gamma step to values that are already linear (it over-states the contrast); left alone, the new palette spec computes it correctly. `print.css` split deferred to stage h.

## 2026-12-02 — Phase 2.4 items 8–9 — DOB typing and patient bills tab (branch `feature/step-2-4-hq-fixes`)

- **Added:** `GET /patients/:patientId/bills` (consultation and tests, newest first, paginated); Bills tab Type/date/amount/status/Print; Postman step `16b`.
- **Changed:** Date of birth control accepts typed `dd-mm-yyyy` / `dd/mm/yyyy` with calendar still available; no future dates.
- **Database:** none.
- **Decisions:** `docs/decisions/decisions-2-4.md` items 8–9.
- **Docs:** committed `docs/guides/manual-test-guide-step9-to-2-3.md`.

## 2026-12-02 — Phase 2.4 item 7 — OPD optional (branch `feature/step-2-4-hq-fixes`)

- **Changed:** HQ may switch OPD off per hospital and per branch; at least one module must stay on. OPD routes return 403 `MODULE_OFF` with a clear message; menus already follow enabled modules.
- **Database:** none.

## 2026-12-02 — Phase 2.4 item 6 — access code rule (branch `feature/step-2-4-hq-fixes`)

- **Changed:** Branch access codes may be any printable ASCII except whitespace, quotes, backslash and angle brackets (length 6–40), stored as typed; uniqueness and sign-in stay case-insensitive. Onboard and Branches help text updated; Postman `hospigo-2-4-hq-fixes`.
- **Database:** none.

## 2026-12-02 — Phase 2.4 items 4–5 — print logo defaults and TESTS_RECEIPT (branch `feature/step-2-4-hq-fixes`)

- **Fixed:** built-in FULL print layouts include a hospital logo box beside the name so HQ-set logos print without a custom design; investigations receipt page uses the print-template pipeline.
- **Added:** `TESTS_RECEIPT` print doc type (migration `20261202090000_tests_receipt_doc_type`), three library sample designs, web/API field lists and copy.
- **Database:** one migration (applied on this machine to `hospigo` and rebuilt into `hospigo_test`); Rakshith: `npm run prisma:migrate -w @hospigo/api`, then `npm run dev:reset` to seed new library samples.
- **Follow-ups:** items 6–10 still open.

## 2026-12-02 — Phase 2.4 item 3 — HQ Branches tab (branch `feature/step-2-4-hq-fixes`)

- **Added:** HQ Branches table (name, code, access code, main, status, modules) with add / edit name and access code / switch off and on; API `POST` and `PATCH /indigo/hospitals/:id/branches`; permission tick `hq.branches`; audit ids only.
- **Database:** none (uses existing `branches.is_active` and access-code lookup).
- **Follow-ups:** items 4–10 still open.

## 2026-12-02 — Phase 2.4 items 1–2 — HQ modules and onboard (branch `feature/step-2-4-hq-fixes`)

- **Fixed:** HQ console writes (modules save, onboard create, and other HQ POSTs/PUTs) no longer die as 409 `BRANCH_CHANGED` before Nest; the Next stale-tab branch guard skips HQ tokens (`tokenType` HQ). Field-level messages for Indigo invalid/conflict replace the generic modules/onboard failure text. Per-branch module switches show for every branch (including a single-branch hospital).
- **Added:** `docs/decisions/decisions-2-4.md`; web tests for HQ write pass-through and Indigo error mapping.
- **Database:** none.
- **Follow-ups:** items 3–10 (item 3 landed in the next entry).

## 2026-12-02 - Time-zone audit

- **Fixed:** date picker "today", date-of-birth limit and UHID preview used the browser zone; they use the hospital day (`hospitalTodayIso`). Web and API tests run on UTC. Limits: `WEB_REPORT_TIME_ZONE`, `HQ_MONITOR_TIMEZONE` (India only).

## 2026-12-02 - Phase 2.4 closing round (branch `feature/step-2-4-hq-fixes`, not pushed)

- **Fixed:** CI format check (`decisions-2-4.md`); audit high and critical findings (lockfile-only update); refunds all-branches test used the UTC day; default prints showed the raw key `receptionistName`; onboarding error showed the path `branches.0.accessCode`.
- **Changed:** the migration guard also compares migration file checksums (an edited migration is reported, with `npm run dev:reset`); `/health/details` migrations has `changed`.
- **Added:** browser tests for every HQ page and button (`hq`, `hq-staff`, `step-2-4`, `hq-screens`), `print-captions.spec.ts`, `docs/plans/pr-step9-to-2-4.md`.

## 2026-11-28 — Phase 2.3 Part 1, round 2 and handover (branch `feature/step-2-3-feedback`, pushed)

- **Changed:** Patient Register shows ONE age control, Date of birth is the default (then Age, years only); the calendar opens in a fixed layer so dates after 29 are never cut off; staff edit pop-up; leave-request number on the Administration menu; chart labels; print pages go back to the queue.
- **Added:** `docs/guides/new-laptop-setup.md` (continue on another laptop and Claude account) and `docs/plans/phase-2-3-part2-performance.md` (next work: speed and load test). Nothing else changed in behaviour.

## 2026-11-27 — Phase 2.3 Part 1 — Rakshith's change list (branch `feature/step-2-3-feedback`, not pushed)

- **Changed:** age is one number in years; own calendar with month and year; collapsed menu; View design in Print designs; better Quick view; dashboard without module tiles, compact Attention required, clickable blocks and graphs; Administration menu for Staff, Roles and Doctors; nurse vitals show saved values and lock when the consultation is completed; receipt without the middle payment amount.
- **Added:** `POST /staff/:id/reset-password`; permission `opd.prints.clinical` and `GET /opd/visits/:id/print-data`; `GET /print-library/templates/:id`; "Billed by" (name and role) on bills; dashboard click-throughs (`paymentMode`, `doctorId` in the summary).
- **Tests:** API 1131, web 1867, lint, format and builds green. Newman, e2e and the manual round at the end (checklist section N).
- **Decisions:** `docs/decisions/decisions-2-3.md`.

## 2026-11-27 — Phase 2.2 checkpoint 3 — UI redesign and close (branch `feature/step-2-2c-ui-redesign`, not pushed)

- **Changed:** page canvas, 24 px page titles, KPI cards, table header rows and pills (sidebar, login and blue buttons kept); dashboard greeting and "Attention required"; queue wait time; HQ home as KPI cards and table.
- **Added:** `today.longWaiting` in the dashboard summary; screenshot script covers pages and HQ.
- **Tests:** API 1128 and web 1866 unit and endpoint tests, lint, format, both builds green. Newman, e2e and the manual round are the end-of-phase round (`docs/guides/phase-2-2-testing.md`, manual steps: checklist section M).
- **Decisions:** `docs/decisions/decisions-2-2.md` (checkpoint 3). "Call next" not built (the doctor starts a visit); IPD, Pharmacy, Lab, Billing desk and portal not drawn.

## 2026-11-27 — Phase 2.2 checkpoint 2 — HQ console and branches (branch `feature/step-2-2b-hq-console`, not pushed)

- **Added:** HQ Staff tick-box permissions; append-only HQ activity log; counts-only monitoring and one system health status; Super Admin list, create and one-time reset without entry; HQ sets the active design and logo of a hospital (tenant door) and edits library templates in the designer; HQ home table, one page per hospital, 3-step onboarding; `branch=ALL` on the dashboard, OPD queue and refund requests with the "All my branches" link; cross-branch approve and reject inside the assigned branches. Postman `hospigo-2-2b-hq-console`.
- **Database:** migrations `20261129098000_hq_permissions_activity_monitoring` and `20261129099000_hq_superadmin_reset` (new tables are HQ-only and global; two SECURITY DEFINER read functions and one reset function; column-limited grants).
- **Tests:** API 1128 and web 1865 unit and endpoint tests (Newman and e2e at the end of Phase 2).
- **Decisions:** `docs/decisions/decisions-2-2.md` (checkpoint 2 and its security table).

## 2026-11-27 — Phase 2.2 checkpoint 1 — Cleanup and privacy: HQ never enters a hospital (branch `feature/step-2-2a-cleanup`, not pushed)

- **Added:** `npm run dev:reset` (dev database with only Nandavana and Sagarika plus HQ Admin and HQ Staff); `HqScopeService`; Postman collection `hospigo-2-2a-hq-without-entry` (generator `scripts/make-postman-2-2a.mjs`).
- **Changed:** names HQ Admin, HQ Staff, Super Admin, Admin; HQ demo accounts `hq.admin@` and `hq.staff@indigo.example.org`; `/auth/me` returns `HQ_ADMIN` or `HQ_STAFF`.
- **Removed:** `/auth/indigo/enter`, `/auth/indigo/hospitals`, Enter hospital and Switch hospital, the Indigo access screen and permission, the roles `TENANT_ADMIN` and `INDIGO_EMPLOYEE`, `demo:reset`, `demo:stack`, `showcase:dev`, `hospigo_demo`.
- **Database:** migration `20261129097000_remove_hq_entry` (switches off old hidden users, the two roles and the permission; nothing deleted, RLS and append-only tables untouched).
- **Decisions:** `docs/decisions/decisions-2-2.md`.
- **Follow-ups and open items:** template and logo changes in hospitals wait for the HQ console (checkpoint 2).

## 2026-11-26 — Phase 2.1 Step 2.1f — Finish: demo database, template library, terminology, console setup, amend and access log screens (branch `feature/step-2-1f-finish`, not pushed)

- **What changed:** `hospigo_demo` database for the showcase (create script, guards); designed sample templates and logos; template library in the Indigo console and Print designs for hospitals; terminology overrides; prescription in the amend form; Indigo access screen; branch module switch and starter from the console; dashboard counts visits by visit date; age and gender on the bill.
- **Files:** API `print-templates` (samples, library service and controller), `indigo` (library, setup), `terminology`, `dashboard`, migration `20261129095000_print_library_terminology`; web `components/admin/indigo-library`, `indigo-terminology`, `components/settings/print-library-screen`, `indigo-access-screen`, `lib/terminology`; scripts `db/create-demo-db.mjs`, `seed-showcase.ts`, `e2e/showcase-screens.mjs`; Postman `hospigo-2-1f-library`.
- **Tests:** API 1113, web 1857, Newman and e2e green on the isolated stack.
- **Decisions:** `docs/decisions/decisions-2-1.md` (Step 2.1f).
- **Follow-ups and open items:** terminology is used by two menu entries only; no Sl No column on the bill; adding tests through an amend; template editing detaches a chosen design from the library; patient lists of a two-branch Admin were not tested.

## 2026-11-26 — Phase 2.1 Step 2.1d — Showcase data and real dashboards (branch `feature/step-2-1d-showcase`, not pushed)

- **What changed:** showcase seed (fictional hospitals, doctors, masters and history through the real routes); `GET /dashboard/summary`; dashboard on `/app` with KPI cards, bar, line and donut charts from theme tokens.
- **Files:** API `database/showcase/*`, `modules/dashboard/*`, `package.json` script; web `components/dashboard/*`, `lib/dashboard/types.ts`, route `api/staff/dashboard/summary`, copy, CSS tokens.
- **Tests:** API 1 (summary counts, permission blocks, other branch and hospital), web 3 (numbers, hidden blocks, empty and error).
- **Decisions:** `docs/decisions/decisions-2-1.md` (Step 2.1d).
- **Follow-ups and open items:** designed sample print templates and logos are NOT built; the showcase moved to its own database `hospigo_demo` in Step 2.1f; the dashboard asks the API once on open (no live refresh).

## 2026-11-26 — Phase 2.1 Step 2.1c — Approvals badge and notification (branch `feature/step-2-1c-approvals`, not pushed)

- **What changed:** pending-approvals count endpoint and badge, bell and message for people who may approve.
- **Files:** API `opd-refunds` (service, controller, module); web `components/opd/pending-approvals.tsx`, app shell, OPD tabs, layout, config, CSS.
- **Tests:** API 1 (counts per branch, only for approvers, down when decided), web 5 (badge, zero, new-request message, no polling for non-approvers, failed poll).
- **Decisions:** `docs/decisions/decisions-2-1.md` (Step 2.1c).
- **Follow-ups and open items:** a real push (WebSocket) channel for staff, then SMS, WhatsApp and push notifications, later.

## 2026-11-26 — Phase 2.1 Step 2.1e — Indigo console (branch `feature/step-2-1e-indigo-console`, not pushed)

- **What changed:** the Indigo console at `/admin`: real hospitals with Enter, onboard a hospital, module switches, Indigo employees and their hospitals; API `/indigo/*` (HQ token only; Owner for changes, an Employee only sees assigned hospitals without access codes).
- **Files:** API `indigo` module (service, controller), `database/system-roles.ts` (moved out of the seed so the API can create roles for a new hospital), migration `20261129094000_hq_reads_modules`; web `admin` pages and components, console client.
- **Tests:** API 8 console tests (Owner-only, onboarding incl. the first SuperAdmin signing in, refusals, modules, employees and sessions); web 10 console tests; Postman folder 3 in the 2.1b collection.
- **Decisions:** `docs/decisions/decisions-2-1.md` (Step 2.1e).
- **Follow-ups and open items:** template library (several named templates per type, one active, assigned to hospitals) and terminology overrides are NOT built; the starter masters after onboarding still need the starter command; a hospital that fails halfway through onboarding stays as created (no automatic clean-up).

## 2026-11-26 — Phase 2.1 Step 2.1b — Roles and access (branch `feature/step-2-1b-roles-access`, not pushed)

- **What changed:** the system role is shown as Admin and a multi-branch Admin gets a switcher limited to his branches (`hospitalWide` flag in `/auth/me`); one sign-in form, a blank access code signs in an Indigo person; `/admin` lists the REAL hospitals with Enter; Indigo Owner (`TENANT_ADMIN`) and Employee (`INDIGO_EMPLOYEE`) roles, entry through a hidden flagged user, access log; amend (versions) of a completed consultation, addenda retired, Amended mark on prints; doctor clinical history of any patient with a view log; templates and logos need `print.templates.manage` (Indigo Owner only).
- **Files:** API `auth` (Indigo services, controller, log), `opd-clinical` (amend, history), `staff`, `print-templates`, `images`, seeds, schema; web login, admin hospitals, consult screen, patient page; Postman and e2e.
- **Tests:** API 1065 to 1091, web 1816 to 1827; lint, format check, both builds green; Newman (combined collection, isolated stack) all passed; browser tests 20 passed.
- **Decisions:** `docs/decisions/decisions-2-1.md` (Step 2.1b table and the security gate).
- **Follow-ups and open items:** a dedicated test of every list and report for a two-branch Admin; screens to create Employees and assign hospitals (2.1e); the demo Indigo people need `SEED_INDIGO_PASSWORD` in `.env` and the Postman environment variable `indigoPassword`; existing hospitals need the seed run once for the new roles and permissions.

## 2026-11-26 — Phase 2.1 Step 2.1a — Quick wins and clinical flow (branch `feature/step-2-1a-quick-wins`, not pushed)

- **What changed:** eye button on every password input; default paper A5 (hospital setting); Symptoms label and `opd_visits.reception_symptoms` (reception types it, doctor sees it, prints it); Prescription (slim, pharmacy) and Patient report (full) are separate print types, saved prescription templates copied to the report and retired; patient card label print (`PATIENT_CARD`); date of birth is the default entry, age takes years, months and days, live age display; receptionist name on receipt, slip and card.
- **Files:** API `print-templates`, `opd-visits`, `patients`, `opd-masters/opd-rules`, `common/age.ts`; web print pages (`report`, `prescription`, card, card test), consult and new-visit screens, patient form, OPD rules form; two migrations.
- **Tests:** API 1045 to 1065, web 1795 to 1816; lint, format check, API and web builds green.
- **Decisions:** `docs/decisions/decisions-2-1.md` (Step 2.1a table).
- **Follow-ups and open items:** existing saved slip and receipt templates need the Receptionist box added in the designer; the first real card print needs the test card page and a label printer; the raw TSPL option is written up in `docs/guides/patient-card-printing.md`, not built.

## 2026-11-24 — Phase 2 Step 9 — OPD hardening and exit (branch `feature/step-9-hardening-exit`, not pushed)

- **Commit hash(es):** see `git log` on the branch (one commit per item).
- **Added:** per-branch doctor fees (a fee row may belong to one branch; branch beats hospital-wide; lookup in billing, the doctor list, the price list and history; change route with scope rules; Excel `Branch code` column; Prices screen: scope label, `Set fee for this branch`, `Applies to` choice); delete of the stored file of a cancelled or failed Excel batch; index on bills (tenant, visit); the 14 Postman collections in `postman/collections/` with a README; `docs/exit-report-phase2.md`; `docs/decisions/decisions-9.md`; the manual checklist now covers all of Phase 2.
- **Changed:** the application login lost DELETE on `users`, hospitals, branches, roles, role permissions, assignments and branch links; a Branch Admin can no longer set a hospital-wide doctor fee (own-branch fees only); `.gitignore` and `.prettierignore` for the committed collections; the `CLAUDE.md` Postman rule.
- **Removed:** nothing.
- **Fixed:** doctor fees of other branches no longer mix into a branch's fee lookup; bills of one visit no longer scan the bills table (160 ms to 0.06 ms at 700k bills).
- **Database (migrations, roles, RLS):** `20261128090000_revoke_users_delete`, `20261128100000_bills_visit_index`, `20261128110000_doctor_fee_branch` (nullable `branch_id` with a composite foreign key, unique key per doctor, type, scope and moment; triggers, grants and RLS unchanged). Applied to `hospigo_test` only.
- **New .env keys (names only):** none.
- **Tests:** API 1045 (was 1025), web 1795 (was 1790), browser smoke 19 (`npm run e2e`, not CI); lint, format check, both builds green.
- **Decisions:** `docs/decisions/decisions-9.md` (per-branch fees supersede "fees stay per doctor"; 15-minute token window accepted; Branch Admin creating roles later).
- **Follow-ups and open items:** a Branch Admin can still change the registration fee and test prices for every branch (decision needed); `pg_trgm` for name-fragment search; measure the visits tables on staging; merge the three Dependabot branches one at a time; browser smoke tests: Done: Playwright (`@playwright/test`, uses the installed Chrome) with `npm run e2e` (19 browser tests: 4 sign-ins, the main flow from registration to cancel and approval, branch switch, and a screen check at 1920, 1366x768 and 390 wide); all 19 pass on an isolated stack (API 3100, web 3101 on `hospigo_test`). Not CI. How to run: `docs/guides/e2e.md`. The screen check found and fixed three consultation-page layout bugs (action buttons overlapped the reminder, the Duration field was squeezed to the icon column, the note boxes left an empty band). Not yet run against the dev servers (the dev database needs the three new migrations first).

## 2026-11-24 — Phase 2 Step 8c-final (prices by branch, leave behaviour, notes)

- **Commit hash(es):** unverified (not committed yet; branch `feature/step-8c-ui-fixes` after `e2d542c`).
- **Added:** optional `branchId` on `GET /opd/prices`: doctor fees only for doctors who work in that branch (fees stay per doctor, never per branch); the registration fee and tests are not filtered; another hospital's or an unknown branch is refused (400 `PRICE_INVALID`, `BRANCH_NOT_FOUND`).
- **Changed:** the web Prices screen passes the active branch (first load and every reload); the Next route handler forwards `branchId`.
- **Removed:** nothing.
- **Fixed:** nothing (the rule for leave requests was not changed; a test now records it).
- **Database (migrations, roles, RLS):** none.
- **New .env keys (names only):** none.
- **Tests:** API 1025 (was 1022: two price-branch tests, one leave-after-branch-move test), web 1790 (was 1788: route and screen). Lint, format check, both builds green.
- **Decisions:** `docs/decisions/decisions-8c.md`: prices follow the active branch; leave requests after a doctor changes branch (known behaviour, judged not unsafe); web dates use `WEB_REPORT_TIME_ZONE`, not the hospital time zone (India-only for now).
- **Follow-ups and open items:** the Fees link of a doctor outside the active branch opens a list without that doctor. Handoff note added: delete and truncate triggers break any test or seed that deletes whole hospitals. Branch Admin creating roles stays deferred.

## 2026-11-24 — Phase 2 Step 8c UI fixes follow-up (consult layout + hydration)

- **Commit hash(es):** `474a7e5`, `506fd9e`, `ed427d2`.
- **Changed:** consultation page uses a named CSS grid (vitals strip full width; Note and Prescription equal columns from 1100px; actions and previous visits on their own rows); prescription row fields keep full labels via larger mins and container wrap.
- **Fixed:** Settings, Staff last-login used `toLocaleString()` and mismatched server HTML (hydration error). Shared `@/lib/format-datetime` now formats instants with the configured locale and hospital time zone; a scan test refuses viewer-locale date formatting in components.
- **Database (migrations, roles, RLS):** none.
- **New .env keys (names only):** none.
- **Tests:** web 1788 (was 1783), API 1022 (unchanged).
- **Decisions:** none new.
- **Follow-ups and open items:** none for this follow-up.

## 2026-11-24 — Phase 2 Step 8c UI fixes (branch `feature/step-8c-ui-fixes`)

- **Commit hash(es):** `3c7395f`, `2b46d09`, `b5344ae`, `d9916c2`, `d01589f`.
- **Added:** Cancel visit on waiting OPD queue rows (same refund-request pop-up; loads the visit bill when opened); GET `/api/staff/opd/visits/:id` web proxy for that load.
- **Changed:** consultation screen uses card sections in an auto-fit grid (vitals/note and prescription/addenda side by side on wide screens); Doctors list for a SuperAdmin follows the switched-to branch via `doctor.branches`; Bill numbers menu item needs hospital-wide scope (`canSwitchBranch`).
- **Removed:** nothing.
- **Fixed:** payment-line Remove sits under its row (aligned); cancel/refund form opens in the existing Modal so Visits table rows no longer grow.
- **Database (migrations, roles, RLS):** none (web and docs only).
- **New .env keys (names only):** none.
- **Tests:** web 1783 (was 1780), API 1022 (unchanged).
- **Decisions:** `docs/decisions/decisions-8c.md` — one-branch Admin stays hospital-wide for print templates and values (kept on purpose).
- **Follow-ups and open items:** Prices doctor list still ignores the switched branch (no branch on `PriceRow`; needs API). Branch Admin creating roles, per-branch doctor fees, Postman reading vitals field, and Printing tests 13–20 stay deferred as decided.

## 2026-11-24 — Phase 2 Step 8c — Settings and gaps (branch `feature/step-8c-settings-and-gaps`, not pushed)

- **Commit hash(es):** see `git log` on the branch (one commit group per item, then the docs).
- **Added:** doctor fee fallback (a follow-up with no fee of its own costs the new-visit fee) and the "Set separate follow-up fee" screen; OPD queue doctor filter; Payment modes screen and API; Vitals fields screen and API with a warning while typing; Bill numbers screen and API (format with live preview, locked count rule, raise-only start number); patient reference field set (one click, starter `--reference-fields`); "T7 cancelled" token marker; doctor leave requests (My leave, Leave requests pop-up, approval creates the leave through the Availability rules); print templates per branch (lookup branch, hospital, default; Save for this branch or the whole hospital); extra print values (Settings, Print values; inserted from the designer; printed on slip, receipt and prescription); `docs/guides/manual-regression-checklist.md`; Postman 8c collection (git-ignored, not run); a test kit for HTTP specs.
- **Changed:** the Excel row reason `DOCTOR_NEEDS_BOTH_TYPES` became `DOCTOR_NEEDS_NEW_FEE` (follow-up fee optional); the settings menu has a Billing group (Prices, Payment modes, Bill numbers) and Print values under Hospital; hospital-wide print templates now need the settings permission in every branch; the new-hospital runbook mentions the reference fields and the new settings.
- **Removed:** nothing.
- **Fixed:** counters could be deleted, emptied, re-keyed, and the count rule changed after numbers existed; now refused by the database.
- **Database (migrations, roles, RLS):** `20261127100000_number_series_protection`, `20261127110000_doctor_leave_requests` (forced RLS, no delete or truncate, close-once guard), `20261127120000_print_values` (forced RLS, plain-text checks, no delete or truncate, identity guard); applied to `hospigo_test` only.
- **New .env keys (names only):** none.
- **Tests:** API 930 to 1022, web 1666 to 1780.
- **Decisions:** `docs/decisions/decisions-8c.md` (includes the self-review and what was not built).
- **Follow-ups and open items:** Rakshith migrates the dev database and runs Postman 8c and the manual regression checklist; hide Bill numbers from a Branch Admin?; `users` DELETE grant (Step 9); the full manual test belongs in Step 9.

## 2026-11-23 — Phase 2 Step 8b — Masters setup (starting a real hospital)

- **Commit hash(es):** merged as PR #60, merge commit `2e333ef`.
- **Added:** doctor availability (Part D, built after the first report on the same branch): switch, weekly times per branch and leave periods, API `/opd/doctors/:id/availability` and an Availability panel on Settings, Doctors; hospital starter script (`hospital:starter`, dry run, idempotent); price change routes and Settings, OPD, Prices screen (history, effective date up to 366 days ahead); Excel upload of tests, doctor fees and medicines (preview, approve, post, cancel; all-or-nothing post) and Settings, OPD, Upload lists screen; new hospital runbook.
- **Changed:** project rule "undo the whole batch" replaced by cancel-before-post only (prices are append-only). Raw SQL allowlist in the tenant safety-net test gained the imports and prices services.
- **Removed:** nothing.
- **Fixed:** nothing existing.
- **Database (migrations, roles, RLS):** migration `20261127090000_doctor_availability_delete_grant` (DELETE on `doctor_timings` and `doctor_leave` for the application login only; RLS unchanged). Import types TESTS, DOCTOR_FEES, MEDICINES come from the reference seed (run `npm run prisma:seed -w @hospigo/api` once).
- **New .env keys (names only):** none.
- **Tests:** API 857 to 930, web 1581 to 1666.
- **Decisions:** `docs/decisions/decisions-8b.md`. Later the same day, after Rakshith's manual tests: pop-up dialogs for Availability, doctor Edit and role Add and Edit; Fees link on each doctor; Activate and Deactivate wording for staff and roles; clearer role scope on the staff form; Upload preview with all columns; plan `docs/plans/plan-doctor-leave-requests.md` (not built; moved to Step 8c).
- **Follow-ups and open items:** orphan files of cancelled uploads; HQ hospital creation is a go-live blocker; 8c now comes before Step 9 (decided 24 Nov).

## 2026-11-23 — Phase 2 — Step 8a: NestJS 12 and the 5 high npm findings (branch `feature/step-8a-nestjs-12`, not pushed)

- **Commit hash(es):** see `git log` on the branch (5 commits: docs; `@nestjs/*` 11.2.11; `effect` override; NestJS 12; docs).
- **Added:** `overrides: { "effect": "3.22.5" }` in the root `package.json`; `apps/api/jest.esm-transform.cjs` and a `node_modules` transform in `apps/api/jest.config.js` so Jest on Node 22 can load the ES-module-only Nest 12 packages; `docs/decisions/decisions-8a.md`.
- **Changed:** `@nestjs/common`, `core`, `platform-express`, `platform-socket.io`, `websockets`, `testing` to 12.6.0, `@nestjs/config` 12.1.1, `@nestjs/swagger` 12.1.2, `@nestjs/cli` 12.0.15 (multer 2.5.0, express 5.3.0 inside platform-express); `package-lock.json`.
- **Fixed:** `npm audit`: 5 high findings gone (multer and platform-express by the patch line; effect, @prisma/config and prisma by the override). 36 findings before, 28 after (0 high, 28 moderate, all listed with reasons in decisions-8a).
- **Database (migrations, roles, RLS):** none. Prisma generate, migrate deploy on `hospigo_test` and the dev seed (on `hospigo_test` only) were run with the override and passed.
- **New .env keys (names only):** none.
- **Tests:** API 857, web 1581 (same as before the upgrade); lint, format, API build, web build pass; the compiled API and `nest start --watch` answer `/health`.
- **Decisions:** one PR for all of 8a (the split into 8a-1 and 8a-2 was dropped); Node, CI Node and `engines` not changed; TypeScript, Jest, ts-jest, Prisma, `@types/node` unchanged.
- **Follow-ups and open items:** run Postman 7d, 7e and 7f; the 28 moderate findings (typescript-eslint 8.73 would clear six, ESLint step); an unexplained single start failure after the first `npm ci` (see decisions-8a); Node 24.9+ would make the Jest transform unnecessary.

## 2026-11-23 — Phase 2 — Step 8a started: plan and decisions recorded

- **Added:** `docs/decisions/decisions-8a.md` (22 Nov decision to fold the 5 high npm findings into 8a; one PR with ordered commits; plan changes: multer fixed by `@nestjs/platform-express` 11.2.11, Nest 12 is ESM-only with a Jest-on-Node-22 risk, the three Prisma-tooling highs handled by an `effect` override).
- **Changed:** tracker rows 8a and 8b, handoff NEXT; corrected baselines (API 857, web 1581; Postman 7d 64 requests / 115 checks, last run 114 passed 1 failed and why; 7f 29 requests / 44 checks).
- **Tests:** unchanged.

## 2026-11-23 — Phase 2 — Step 7f: audit fixes (branch `feature/step-7f-audit-fixes`, not pushed)

- **Commit hash(es):** see `git log` on the branch (docs commits `fbc1ffc`, `a867ffa`, `8a468d2` travel with it).
- **Added:** database trigger that voids a registration fee when a cancelled visit's bill was refunded in full, with an update guard on `patient_registration_fees`; delete and truncate blocking triggers on `stored_images` and `uhid_counters`; slip field `relative`; `TOKEN_REQUIRED` rule for receipt templates; `/book/[code]` Coming soon page; `docs/decisions/decisions-7f.md`; Step 8c in the tracker and handoff.
- **Changed:** duplicate-patient warning needs mobile, name and date of birth; `confirmDuplicate` must be a real boolean; the copy scan test covers every folder under `apps/web/src`; sign-in, password, admin and Retry text moved to `staff-copy.ts`; decisions-4a, UC-15, schema-opd and the tracker updated.
- **Removed:** the mock booking screen (`components/book/booking-screen.tsx`, `mock/booking.ts`) and its tests (replaced by Coming soon tests).
- **Fixed:** registration fee could never be charged again after a cancelled first visit (when fully refunded).
- **Database (migrations, roles, RLS):** `20261126090000_registration_fee_void_on_cancel`, `20261126091000_image_and_uhid_counter_protection`. Applied to `hospigo_test` only; the dev database is migrated by Rakshith after pulling.
- **New .env keys (names only):** none.
- **Follow-up (same branch):** migration `20261126092000_registration_fee_void_on_later_refund` (a refund can still be made after a cancel, so the fee is also voided when later refunds reach the total of a cancelled visit's bill); the stale UHID comment in `uhid.service.ts` fixed; rule recorded: later migrations (8a, 8b, 8c) must be named after `20261126092000`.
- **Tests:** API 857, web 1581 (baseline 833 and 1576).
- **Decisions:** `docs/decisions/decisions-7f.md` (repeat-visit-free approved 22 Nov; SuperAdmin reads queue, vitals and notes; leave blocks, timings warn; Branch Admin and SuperAdmin raise the UHID counter; patient-update audit field names only; vitals ranges warn only; tax-on stays 501; registration fee charged again after a refunded cancelled first visit).
- **Follow-ups and open items:** DEFERRED pending the manager (part payment, pending dues, Emergency flag, online booking and slots); Step 8c scope; see decisions-7f "Not done".

## 2026-11-23 — Phase 2 — audit of Steps 1 to 7e (read-only)

- **Added:** `docs/audit/phase2-audit.md`: plan vs built table (294 rows), automated proof, security and money checks, top 10 problems, 15 decisions for Rakshith.
- **Changed / Fixed:** nothing in code. Docs only: the tracker rows "Prescription print" and "Doctor profile setup (7c)" were stale and now say Done; the handoff and README point to the audit.
- **Tests:** API 833 and web 1576 re-run, all pass; lint, format, API build and web build pass; migrations apply from zero on `hospigo_test`.
- **Follow-ups and open items:** the audit's findings (see the audit file and the handoff). Next is Step 7f (the audit gaps), then 8a.

## 2026-11-25 — Phase 2 — PR #54 merged (Steps 7 to 7e)

- **Commit hash(es):** merge commit `0762601` on `develop` (commits `88a955c` to `40faa56`).
- **Added / Changed / Fixed:** see the entries for Step 7e, Step 7d and the earlier Step 7 entries below.
- **Tests:** API 833, web 1576; `ci` green (the `audit` job is red by design).
- **Follow-ups and open items:** Next: Step 7f (gaps from the audit), then 8a (NestJS 12 upgrade); the unscheduled steps (Doctor setup, HQ creates a hospital) and the parked items are in `docs/handoff-phase2.md`.

## 2026-11-25 — Phase 2 — Step 7e, image and logo upload

- **Commit hash(es):** see `git log` (commit "Step 7e").
- **Added:** table `stored_images` and module `images` (`GET /images/:id`, `GET /settings/branding`, `PUT|POST /settings/branding/logo`, doctor signature routes under `/doctor-profiles`); Settings page Logo; signature or stamp box in My profile and the Doctors page; print slot `SIGNATURE` and "Add signature box" in the designer; pictures on the registration slip, receipt and prescription; Postman collection `hospigo-7e-pictures` (git-ignored).
- **Changed:** the doctor profile answers carry `signature` and `images`; the consultation `doctorDetails` carries `signatureImageId`; the copy kept on a completed note includes it; the web route layer can send a form (file) and pass on a file with its type; a signature box prints on pre-printed stationery.
- **Removed:** nothing.
- **Fixed:** none.
- **Database (migrations, roles, RLS):** `20261125090000_stored_images` (new table with row level security, edit and delete refused, one current picture per place; `consultations_guard` replaced to keep the signature id). No seed change. `STORAGE_ROOT_PATH` must point to a writable folder (already required).
- **New .env keys (names only):** none.
- **Tests:** API 833 (was 798), web 1562 (was 1481); lint, format, TypeScript and the production build green.
- **Decisions:** `docs/decisions/decisions-7e.md` (picture rules, who may look and change, frozen signature, adversarial self-review: safe to approve).
- **After the first click-test (25 Nov):** the settings menu is grouped under Hospital, People, Patients and OPD; the settings print preview marks an empty picture box and says the signature prints only on the prescription; the docs were moved into folders (`decisions/`, `reference/`, `guides/`, `design/`, `plans/`) with an index in `docs/README.md` and every reference updated; the 7e migration was applied to the dev database.
- **Follow-ups and open items:** clean-up of old pictures and orphan files, server-side resize, Postman 7e not run by the assistant, 8a NestJS 12 upgrade next.

## 2026-11-24 — Phase 2 — Step 7d, staff and roles, My profile for every role

- **Commit hash(es):** see `git log` (commit "Step 7d").
- **Added:** API modules `staff` (`/staff`, `/staff/options`, `/staff/code-format`, add, change, switch off and on, resend activation) and `account` (`/account/me`, email and password change with a code); `/roles` (list, catalog, templates, make, change, switch off and on); Settings pages Staff and Roles with help; My profile for every role (name, phone, email, password); staff code format card; Postman collection `hospigo-7d-staff-roles` (git-ignored).
- **Changed:** My profile moved from doctors only to every signed-in person (the doctor part stays inside it); the user menu shows it for everyone; the Branch Admin role no longer gets `role.write`; the web route filter forwards `retryAfterSec`.
- **Removed:** nothing.
- **Fixed:** a SuperAdmin whose token was narrowed to one branch looked as if they lacked a permission on other branches when giving roles (grant check now uses `permittedBranches`); switched-off people are refused on the account routes.
- **Database (migrations, roles, RLS):** `20261124090000_staff_and_roles`: `users.phone`, table `staff_code_settings` (row level security enabled and forced). Re-run the dev seed (roles and permissions).
- **New .env keys (names only):** none.
- **Tests:** API 798 (was 740), web 1481 (was 1322); lint, format and TypeScript green.
- **Decisions:** `docs/decisions/decisions-7d.md` (delegation rule, last SuperAdmin, codes for My profile, adversarial self-review: safe to approve).
- **Follow-ups and open items:** Doctor setup screens; HQ creates a hospital; 7e image and logo upload; medical council name (manager); Postman 7d not run by the assistant; a full audit-log screen.

## 2026-11-22 — Phase 2 — space review of the older pages

- **Commit hash(es):** see `git log` (commit "Space review").
- **Added:** `DataTable` options `hideOnPhone`, `nowrap`, `stackOnPhone`; `ReportActions`; `QuickLinks` (dashboard); styles `report-sections`, `patient-record-grid`, `dashboard-links`.
- **Changed:** OPD queue (one row for filters and status, cards on a phone), collection report (Print in the header, filters in one row, tables side by side), patients list on a phone, patient record (blocks side by side), dashboard (quick links instead of "Coming later"), doctors cards on a phone, PageHeader actions stay beside the title.
- **Removed:** nothing. **Fixed:** nothing.
- **Database:** none. **New .env keys:** none.
- **Tests:** web 1327 -> see the next entry for the final count; new tests for the table options, the dashboard links and the report actions.
- **Decisions:** `docs/design/ui-design.md` ("Space review of the older pages").
- **Follow-ups and open items:** review the screens that need other roles (consultation, vitals, reception, tests billing, login, portal, HQ).

## 2026-11-21 — Phase 2 Step 7c — doctor profile details

- **Commit hash(es):** the commit right after `31b73d0` on `feature/phase2-step-7-reports-print-api` (see `git log`).
- **Added:** doctor profile fields (printed name, qualifications, speciality, registration number); API module `doctor-profiles` (`/doctor-profiles/me`, list, correct); pages My profile and Doctors (settings); a reminder on the consultation screen; `doctorDetails` on the consultation and complete answers; the prescription print fills the doctor lines; permissions `opd.doctors.own`, `opd.doctors.read`, `opd.doctors.write`; demo details in the dev seed.
- **Changed:** `consultations_guard` and `consultations_before_insert` triggers (the database takes a copy of the doctor details when a note is completed); the list of person-only actions kept off both Admin roles now includes `opd.doctors.own`.
- **Removed:** nothing.
- **Fixed:** nothing.
- **Database (migrations, roles, RLS):** `20261123090000_doctor_profile_details` (4 columns on `doctor_profiles` with a length check, `consultations.doctor_details`, two triggers replaced). No grant change on `consultations` (the app cannot write the copy).
- **New .env keys (names only):** none.
- **Tests:** API 714 -> 740 (22 doctor profile endpoint tests, 4 copy tests, one list updated), web 1275 -> 1322. Lint, format, TypeScript and production build clean. Postman 7c written (34 requests), not run by the assistant.
- **Decisions:** `docs/decisions/decisions-7c.md` (Branch Admin only for doctors of their branch; department Admin-only; the database takes the copy; medical council name on hold; signature waits for image upload).
- **Follow-ups and open items:** medical council name (manager), signature or stamp image (7e), adding doctors (7d staff and roles), run the seed on existing hospitals after deploy.

## 2026-11-21 — Phase 2 Step 7b — settings screens (OPD rules, registration fields, patient number format, help)

- **Commit hash(es):** the commit right after `3cf1b5b` on `feature/phase2-step-7-reports-print-api` (see `git log`).
- **Added:** API module `hospital-settings` (`/settings/opd-rules`, `/settings/patient-fields` with built-in and custom fields and dropdown choices, `/settings/uhid-format`); web pages Registration fields, Patient numbers, OPD rules; an "About this page" help block on every settings page; six Next route handlers under `/api/staff/settings/`.
- **Changed:** the settings menu is now Registration fields, Patient numbers, OPD rules, Printing; the UHID format service can read and start a new format (`getFormat`, `changeFormat`), and the effective format is picked deterministically when two are saved at the same moment.
- **Removed:** nothing.
- **Fixed:** two administrators adding the same own field at once get "name already used" instead of a server error.
- **Database (migrations, roles, RLS):** none (tables existed). The running number counter never goes back when a new format counts in another period.
- **New .env keys (names only):** none.
- **Tests:** API 684 -> 714 (settings endpoints incl. isolation, validation, audit, counter carry-forward, concurrency), web 1182 -> 1275. Lint, format, TypeScript and production build clean. Postman 7b written (45 requests), not run by the assistant.
- **Decisions:** `docs/decisions/decisions-7b.md` (SuperAdmin and Branch Admin may both change these settings; nothing is ever deleted; a Branch Admin changes the number format for the whole hospital; help block closed by default).
- **Follow-ups and open items:** reordering own fields, number format history screen, tax and token prefix screens, per-branch number formats; Rakshith to confirm what 8a is.

## 2026-11-21 — Phase 2 Step 7 — reports, Excel, print templates, Word-style designer, SuperAdmin read access

- **Commit hash(es):** `88a955c` (times stored as UTC), `6531210` (API), `3cf1b5b` (web, designer, filters, SuperAdmin).
- **Added:** daily collection report (JSON, CSV, Excel; filters doctor, payment mode, department, bill type, test, branch; sections), print templates (registration slip, receipt, prescription) with presets and pre-printed mode, the Word-style designer (TipTap rich text boxes, layout version 3), the report screen with calendar, Print menu, branch names; `GET /opd/reports/filters`; SuperAdmin now reads the OPD queue, vitals and notes.
- **Changed:** database connections use a UTC session (times are shown in the hospital time zone); `AccessService.permittedBranches`.
- **Removed:** nothing.
- **Fixed:** the ledger check found bills stored in local time (repair script in `postman/`); report print no longer shows the OPD tabs.
- **Database (migrations, roles, RLS):** `20261122090000_print_templates`, `20261122091000_report_indexes`.
- **New .env keys (names only):** `WEB_REPORT_TIME_ZONE`, `WEB_REPORT_PAPER_SIZE`, `WEB_REPORT_PAGE_MARGIN` (optional). New packages: `exceljs` (api), TipTap (web).
- **Tests:** API 556 -> 684, web 927 -> 1182 (lint, format, TypeScript, build clean).
- **Decisions:** `docs/decisions/decisions-7.md`.
- **Follow-ups and open items:** 7c doctor profile, logo upload, per-doctor prescription layout, test pre-printed mode on the real printer, management questions in `docs/handoff-phase2.md`.

## 2026-11-20 — Phase 2 Step 6 — investigations, refunds and cancellations

- **Commit hash(es):** 6a `c819fa6` (merged `f182860`, PR #52); 6b `45e40cd` (merged `4cc9575`, PR #53).
- **Added:** doctor test orders, investigations bill, refunds and visit cancellations (API) and their screens for doctor, reception and Admin.
- **Database (migrations, roles, RLS):** `20261121090000_investigations_and_refunds`.
- **Tests:** API 556 after 6a, web 927 after 6b.
- **Decisions:** `docs/decisions/decisions-6a.md`, `docs/decisions/decisions-6b.md`.
- **Follow-ups and open items:** see those files. Other fields: unverified here (see the decisions files).

## 2026-11-19 — Phase 2 Step 5 — split payment, doctor queue, consultation, vitals, prescription and the nurse and doctor screens

- **Commit hash(es):** 5a-1: d428b5b (migration), f75a5b4 (API and web), merged as f16e677 (PR #46). 5a-2 and 5a-3: 796c9eb, merged as 66ed5cd (PR #47). 5b: a9bff8e, merged as 378e4cf (PR #51).
- **Added:** one receipt for a split payment (several payment modes on one bill) and `GET /opd/payment-modes`; the clinical API (queue, start, draft note, prescription, complete, addenda, note read with audit, vitals, medicine search); the screens `/app/opd` (queue with Waiting / Completed today / All), `/app/opd/visits/[id]/vitals` and `/app/opd/visits/[id]/consult` (auto-save, one-line prescription, calendar for the follow-up date); `TextareaField` and `DatePicker` in the UI kit; Postman collections "5a-1 split payment" and "5a doctor queue".
- **Changed:** a visit can become COMPLETED only after its note is COMPLETED (database rule); the OPD queue API lists every open visit (not only today's) plus the visits completed today; the sample-data OPD queue page and its tests were removed; the dev Receptionist role may read the queue (read only); the Doctor and Nurse dev roles got the queue, vitals and notes permissions.
- **Removed:** `payments.receipt_number` (moved to `receipts`); the sample `OpdQueueScreen`.
- **Fixed:** parallel identical requests could answer 400 or 409 instead of the first visit (replay); two-click guards on Start, Complete, vitals and addendum now use a ref (state was too weak); a queue that went empty after midnight; a medicine that is not in the list could not be saved (now "use as typed" and a clear message).
- **Database (migrations, roles, RLS):** `20261119090000_split_payment_receipts` (receipts, receipt equals the sum of its payments, one mode once per receipt) and `20261120090000_clinical_notes_vitals_prescription` (consultations, addenda, visit_vitals, prescription_items; forced RLS, append-only and freeze triggers, extended visit guard). No grants for hospigo_hq or hospigo_patient.
- **New .env keys (names only):** `WEB_OPD_QUEUE_REFRESH_SECONDS`, `WEB_OPD_AUTOSAVE_SECONDS`, `WEB_OPD_PREVIOUS_VISITS_LIMIT`, `WEB_CALENDAR_WEEK_START` (all optional, defaults in `docs/reference/env-reference.md`).
- **Tests:** API 399 -> 488, web 501 -> 758 (lint, format and TypeScript clean). Postman 5a-1 36/36 and 5a doctor queue 60/60. Every new rule was removed one at a time and a test failed each time (a few equivalent cases are listed in `docs/decisions/decisions-5a.md` and `docs/decisions/decisions-5b.md`).
- **Decisions:** `docs/decisions/decisions-5a.md` and `docs/decisions/decisions-5b.md` (doctor sees own visits only; one row lock per visit; notes read audited; reception reads the queue; no patient phone on the doctor screen).
- **Follow-ups and open items:** cancel or no-show a visit; true part payment (pay later); reception queue sign-off by the manager; printable prescription (Step 7); vitals reads not audited; same note in two tabs (last save wins). See the Open items table in `docs/engineering-tracker.md`.

## 2026-11-17 — Phase 2 Step 3c — UHID sort, sidebar tooltips, settings structure, polish (F1–F4)

- **Commit hash(es):** (uncommitted)
- **Added:** API sort values `uhid_desc` / `uhid_asc` for `GET /patients` (`ORDER BY length(uhid), uhid COLLATE "C", id`); settings frame (`config/settings-sections.ts`, `/app/settings/[section]`, section nav, compact setting blocks); portal tooltip; `.visually-hidden`; slip page margin config
- **Changed:** UHID column header sorts `uhid_desc` first, then `uhid_asc` (Registered on keeps newest/oldest; URL `col` is derived from `sort` when they disagree); all tooltips render in a portal on `document.body` (fixed position from the trigger rect, only after mount); collapsed sidebar text uses the visually-hidden class; `/app/settings` redirects to the first allowed section; settings description is "Hospital settings"; record page approximate age reads "N years (approx.)"; quick-view name link matches table links; slip `@page` margin 0 with its own padding token; selected Age / Date of birth mode is filled with the primary token
- **Removed:** descendant-selector hiding of collapsed nav labels (replaced by the class); the single-page settings screen
- **Fixed:** sidebar tooltips clipped by the sidebar's scroll container
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** `WEB_PATIENT_SLIP_PAGE_MARGIN`
- **Tests:** API 274 → 281, web 290 → 314
- **Decisions:** UHID order uses plain character order (`COLLATE "C"`); known limit: after a UHID format change, formats are ordered by length then text; unknown sort value stays `400`
- **Follow-ups and open items:** sidebar collapsed-state sliver cause (see report)

## 2026-11-17 — Phase 2 Step 3c — web speed, live search, visual fixes (W1, W2, W3)

- **Commit hash(es):** (uncommitted)
- **Added:** `loading.tsx` skeletons for `/app/patients`, `/new`, `/[id]`, `/[id]/edit`, `/app/settings`; server first-paint fetch helper `lib/patients/server.ts`; list URL helpers `lib/patients/list-params.ts`; `redirectToRefresh()` (same-origin target only); `RecordTabs` and `PrintButton` as the only client parts of the record and slip
- **Changed:** `getSession` wrapped in React `cache()` (one `/auth/me` per navigation); `staffRoute` checks only the access cookie and maps upstream 401/403 (the API stays the authority; `permission` option removed); pages fetch their first-paint data on the server and pass props; live search (`GET /patients?q=`, debounce, abort, out-of-order guard, URL via `history.replaceState`); Register patient moved to the title row; record page: compact values, 3 columns on wide screens, estimated date of birth shows "Age N years (approx.)", real date shown like table dates, spaced phone everywhere; `CardHeader` padding now uses the card padding token; back arrow is a small ghost icon button; input font is the 13px control size on desktop and 16px only on touch (`pointer: coarse`); age/date-of-birth input has the control radius
- **Removed:** `classifyQuery`, `SearchMode`, `buildSearchPath`, the Clear button, the results chip, the web route `/api/staff/patients/search` (the API search endpoint stays), copy keys `clear`, `nameMinHint`, `resultsFor`, `searchedBy*`, `resultsTotal`, env key `WEB_PATIENT_SEARCH_MIN_NAME_LENGTH`
- **Fixed:** card headings touching the card edge (undefined spacing variable)
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** `WEB_PATIENT_SEARCH_MIN_LENGTH`, `WEB_PATIENT_SEARCH_MAX_LENGTH`, `WEB_PATIENT_SEARCH_DEBOUNCE_MS`
- **Tests:** web 249 → 290 (see report)
- **Decisions:** web minimum search length 2 (API default); API 400 with `fieldErrors.q` shows the hint; server fetch 401 redirects to the refresh route
- **Follow-ups and open items:** empty `AuthGuard` wrappers (root layout and `AppShell`) left as they are; Next 16 does not print route sizes in `next build`

## 2026-11-16 — Phase 2 Step 3c — GET /patients free-text q (API)

- **Commit hash(es):** (uncommitted)
- **Added:** optional `q` on `GET /patients` (name/UHID/phone prefix OR arms; LIKE wildcards escaped); helpers in `patients-list-q.ts`
- **Changed:** list SQL composed with `Prisma.sql` parameters; sort still fixed fragments
- **Removed:** none
- **Fixed:** none
- **Database (migrations, roles, RLS):** none (no `pg_trgm` yet)
- **New .env keys (names only):** `PATIENT_LIST_Q_MAX_LENGTH`, `PATIENT_LIST_Q_MIN_NAME_LENGTH`, `PATIENT_LIST_Q_MIN_UHID_LENGTH`, `PATIENT_LIST_Q_MIN_PHONE_DIGITS`
- **Tests:** API suite green after q cases (see report count)
- **Decisions:** `q` cannot combine with `uhid`/`phone`/`name`; too-short `q` → `fieldErrors.q = INVALID`; contains-search and `pg_trgm` deferred
- **Follow-ups and open items:** consider `pg_trgm` when tables grow; contains phone search not supported

## 2026-11-16 — Phase 2 Step 3c — reception patients UI density and search (web)

- **Commit hash(es):** (uncommitted)
- **Added:** density tokens (`--size-control`, `--size-table-row`, `--space-field-gap`, `--space-form-section-gap`); patient form 12-col grid spans from `config/patients.ts`; DataTable optional sortable headers; PageHeader `backHref`; unified patients search toolbar + classifyQuery modes
- **Changed:** app shell viewport lock (fixed sidebar/top bar, only main scrolls); patients list URL `q`/`sort`/`col`; register/edit form denser layout with Age/DOB single cell (default Age) and header Register/Cancel via `form` attribute; UI kit controls ~32px / 13px body
- **Removed:** top-bar patient search (box, `/` shortcut, top-bar `q` handling) and its copy keys
- **Fixed:** none
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** web suite green after U1–U5 (see final report count)
- **Decisions:** leaving a half-filled register/edit form via Back discards silently (no confirm); phone display grouping from config; API search modes unchanged (name prefix, phone exact normalized, UHID exact)
- **Follow-ups and open items:** none for this UI pass

## 2026-11-16 — Phase 2 Step 3c — merge all patient fieldErrors in one 400 (API)

- **Commit hash(es):** (uncommitted)
- **Added:** `HospigoValidationPipe` soft-validates register/update bodies so DTO codes reach the service
- **Changed:** POST/PATCH `/patients` merge DTO + service fieldErrors into one 400 (no double-report per field); `message` shape unchanged
- **Removed:** none
- **Fixed:** missing name no longer hides phone/pincode/age-or-DOB errors
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** 260 passing in `@hospigo/api` (was 254; merged fieldErrors + settings/seed specs)
- **Decisions:** DTO code wins when both stages flag the same field; refresh cookie path unchanged (web-only concern)
- **Follow-ups and open items:** none for this slice

## 2026-11-16 — Phase 2 Step 3c — patients list, compact form, silent refresh (web)

- **Commit hash(es):** (uncommitted)
- **Added:** real `/app/patients` list from `GET /api/staff/patients` (sort/page/filter in URL); form sections from form-config with RELATIVE disclosure; required asterisks + fieldErrors mapping; `POST /api/auth/refresh-session` + `patientsApi` one-shot silent retry
- **Changed:** register/edit form compact grid and client-side all-fields validation with summary count; search row uses reserved hint space so Search does not jump; EmptyState optional action for write permission
- **Removed:** top-level “Enter a valid value” form banner as the primary validation UX
- **Fixed:** none
- **Database (migrations, roles, RLS):** none (web only)
- **New .env keys (names only):** `WEB_PATIENT_LIST_SORT_DEFAULT`, `WEB_PATIENT_PHONE_COUNTRY_PREFIX`, `WEB_PATIENT_PHONE_NATIONAL_LENGTH`, `WEB_PATIENT_PINCODE_LENGTH`, `WEB_PATIENT_AGE_MIN`, `WEB_PATIENT_AGE_MAX`, `WEB_PATIENT_AGE_MAX_DIGITS`, `WEB_PATIENT_DATE_LOCALE`
- **Tests:** 243 passing in `@hospigo/web` (was 237; list/form/session/handler specs)
- **Decisions:** refresh cookie path stays `/api/auth` (new refresh-session under that path); access token never in browser; form fields/sections/required only from form-config; list phone shown as stored
- **Follow-ups and open items:** edit still cannot clear a previously filled field (PATCH omits empties); visits/bills tabs remain placeholders

## 2026-11-16 — Phase 2 Step 3c — patient list, required fields, fieldErrors, sections, seed (API)

- **Commit hash(es):** (uncommitted)
- **Added:** `GET /patients` list/browse (sort newest/oldest/name_asc/name_desc; optional single filter; `createdAt` + `registeredBranchName`); `fieldErrors` codes on POST/PATCH validation 400s; form-config `section`; ~60 fake patients per DEMO hospital via `UhidService.allocateNextUhid`
- **Changed:** name, phone, and age-or-DOB always required (catalog `alwaysRequired` / combined rule); pincode must be 6 digits when provided; ValidationPipe exception factory attaches `fieldErrors`
- **Removed:** none
- **Fixed:** none
- **Database (migrations, roles, RLS):** `20261116180000_patient_list_sections_required` — patients `(tenant_id, created_at, id)` index; `patient_field_section` enum; catalog `default_section`; custom field `section`; phone + date_of_birth always required
- **New .env keys (names only):** none
- **Tests:** API registry list/sections/fieldErrors/pincode; seed guard + idempotent patient counts; register fixtures use shared phone helper
- **Decisions:** list is a new endpoint (search unchanged); custom fieldErrors keys use `custom.<code>`; ageYears appears in fieldErrors only for AGE_AND_DOB_BOTH; patient seed skips when tenant already has ≥ 60 patients
- **Follow-ups and open items:** web list UI and required-phone form wiring

## 2026-11-16 — Phase 2 Step 3c — reception patient screens (web)

- **Commit hash(es):** (uncommitted)
- **Added:** `/app/patients` search (UHID / phone / name, `?q=` prefill + single auto-run, paging, side-panel quick view); `/app/patients/new` and `/app/patients/[id]/edit` shared `PatientForm` (age-or-DOB select sends one value, six address fields, TEXT/NUMBER/DATE/DROPDOWN custom fields, inline duplicate panel with register-anyway); `/app/patients/[id]` record tabs; `/app/patients/[id]/slip` print view with `@page` size injected from `patientsWebConfig.slipPaperSize`; Settings UHID start-number card (GET/PUT through `/api/staff/patients/uhid/start-number`); `lib/patients/{client,format,payload}.ts` fetch/format/body helpers; print CSS (`.patient-slip`, `.patient-slip-print-root`, `.no-print`) and `--size-side-panel` / `--size-slip-max` tokens in `globals.css`
- **Changed:** settings page now renders the UHID card (`canWrite` from `hospital.settings.write`); `components/patients` added to `staff-ui-copy-scan` roots; four `auth-handlers.spec` upstream-error mocks now supply `text()` to match the size-capped body read in `api-client`; Prettier applied to staff route handlers and two plumbing specs
- **Removed:** placeholder empty states on the patients and settings pages
- **Fixed:** settings page referenced copy keys that no longer exist
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** `WEB_STAFF_UPSTREAM_ERROR_BODY_MAX_BYTES`, `WEB_PATIENT_SEARCH_MIN_NAME_LENGTH`, `WEB_PATIENT_SEARCH_PAGE_SIZE`, `WEB_PATIENT_SEARCH_MAX_PAGE_SIZE`, `WEB_PATIENT_SLIP_PAPER_SIZE`
- **Tests:** 237 passing in `@hospigo/web` (was 155; plumbing + reception screens)
- **Decisions:** search limits and slip paper size are read on the server and passed to client components as props (non-`NEXT_PUBLIC` env is not in the browser bundle); upstream error text is never shown, only `staffCopy.errors.*`; edit sends only changed non-empty fields and skips PATCH when nothing changed; after PATCH `{ id }` the record page refetches via GET; print hides shell chrome (`.shell-root` siblings of the main column, top bar, `.no-print`)
- **Follow-ups and open items:** clearing a previously filled field on edit is not possible through the current PATCH contract; visits and bills tabs are placeholders

## 2026-11-16 — Phase 2 Step 3c Chunk 0a — UHID start-number GET + current-period PUT

- **Commit hash(es):** (uncommitted)
- **Added:** `GET /patients/uhid/start-number` (`hospital.settings.read`) — next number + preview, no writes
- **Changed:** `PUT /patients/uhid/start-number` raises the current period from the effective format (not always period 0)
- **Removed:** none
- **Fixed:** yearly hospitals could not raise the active FY counter via HTTP
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** UHID preview + FY boundary; registry GET route order/auth/isolation; PUT current period
- **Decisions:** none
- **Follow-ups and open items:** Step 3c reception patient screens

## 2026-11-16 — Phase 2 Step 3b — application frame polish (layout round 4)

- **Commit hash(es):** (uncommitted)
- **Added:** `--sidebar-mark-size` (`2.5rem`)
- **Changed:** sidebar floor `--sidebar-width` `13rem` → `13.5rem`; brand mark uses mark token (not touch size); wordmark never ellipsizes
- **Removed:** wordmark `text-overflow: ellipsis` / shrink
- **Fixed:** expanded “Hospigo” truncated to “Hosp…” beside mark + collapse
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** wordmark full text + nowrap; hospital keeps truncate/ellipsis class
- **Decisions:** none
- **Follow-ups and open items:** Step 3c patient search/register; Step 3d branch switcher

## 2026-11-16 — Phase 2 Step 3b — application frame polish (layout round 3)

- **Commit hash(es):** (uncommitted)
- **Added:** expanded sidebar hospital name on its own full-width ellipsis row with Tooltip; user-menu email Tooltip
- **Changed:** role badges share one flex-wrap row; frame sketch in `docs/design/ui-design.md`
- **Removed:** none
- **Fixed:** hospital name no longer truncated beside brand/wordmark/collapse on one row
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** shell-frame hospital row + collapsed hide; user-menu email tooltip + wrapping roles
- **Decisions:** email uses Tooltip + `tabIndex={0}` (not native `title`)
- **Follow-ups and open items:** Step 3c patient search/register; Step 3d branch switcher

## 2026-11-16 — Phase 2 Step 3b — application frame polish (layout round 2)

- **Commit hash(es):** (uncommitted)
- **Added:** collapsible sidebar mark/wordmark layout, Tooltip, Ctrl/Cmd+B, PoweredBy + branding hook, skip link, `--input-border`, page title template + per-route titles, user-menu redesign
- **Changed:** Settings is last main-nav item (permission-gated); collapse uses PanelLeft only; branch chip is a flat read-only label; inputs use white surface + stronger border
- **Removed:** separate Settings footer block; PanelLeftClose; bordered branch chip; native-title-only collapsed tooltips
- **Fixed:** clipped brand text / overlapping collapse control when sidebar collapsed
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** shell-frame polish (collapse mark, tooltip, shortcut, Settings last, PoweredBy, user menu, branch chip, skip, titles, input contrast)
- **Decisions:** branch switcher deferred to Step 3d (SuperAdmin only)
- **Follow-ups and open items:** Step 3c patient search/register; Step 3d branch switcher

## 2026-11-16 — Phase 2 Step 3b — application frame (layout round)

- **Commit hash(es):** (uncommitted)
- **Added:** global product theme on `:root`; collapsible sidebar; top-bar branch chip, patient search, user menu; Settings placeholder (`hospital.settings.read`); role label map
- **Changed:** IBM Plex Sans as sole app font; login/password/patient brand panels use sidebar navy + accent buttons; Sample data badge is a content-width pill; Patients empty title no longer repeats the page title
- **Removed:** `.theme-staff` scope; Geist font; sidebar branch/role block; Front desk / empty Setup labels; page title and standalone Sign out in the top bar
- **Fixed:** none
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** shell-frame specs (collapse, search, user menu, Settings visibility, role labels); existing suites updated for frame assertions
- **Decisions:** one visual identity for the whole product; branch switcher for SuperAdmin deferred to Step 3d
- **Follow-ups and open items:** Step 3c patient search/register UI; Step 3d SuperAdmin branch switcher

## 2026-11-16 — Phase 2 Step 3b — reception web foundation

- **Commit hash(es):** (uncommitted)
- **Added:** `/auth/me` `permissions[]`; web `callStaffApi` + `requirePermission`; scoped `.theme-staff` + IBM Plex Sans; UI kit; Patients placeholder page; `staff-copy.ts` + copy scan; `docs/design/ui-design.md`
- **Changed:** staff/HQ shell restyle (dark sidebar, nav groups); dashboard shows `no-permission` notice; postman folders untracked + gitignored
- **Removed:** tracked `.postman/` and `postman/` (left on disk)
- **Fixed:** none
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** `WEB_STAFF_UPSTREAM_TIMEOUT_MS`, `WEB_ERROR_NO_PERMISSION`
- **Tests:** auth/me permissions HTTP; staff-api/guards/UI kit/copy-scan; existing web+API suites retained
- **Decisions:** theme scoped to `/app` and `/admin` only; login/patient pages unchanged; permissions list uses AccessService without module gate
- **Follow-ups and open items:** Step 3c reception patients search/register UI

## 2026-11-16 — Phase 2 Step 3a — counters, patient registry API, permission guard

- **Commit hash(es):** (uncommitted)
- **Added:** `number_series` + `token_counters`; `NumberSeriesService` / `TokenCounterService`; `@RequirePermission` / `@AuthenticatedOnly` + `PermissionGuard` (deny-by-default); patients HTTP API (form-config, search, detail, register, update, UHID start-number); `patients.registry.read/write`; DEMO_NORTH custom patient fields; `docs/reference/api-opd.md`
- **Changed:** `normalizePhoneIN` lives in `apps/api/src/common/phone.normalize.ts` (patient-auth re-exports); AuthenticatedOnly on `/auth/me`, `/auth/change-password`, `/patient/me`; isolation samples for new tables; seed role grants for registry permissions
- **Removed:** none
- **Fixed:** none
- **Database (migrations, roles, RLS):** `20261116100000_number_counters` — FORCE RLS; app SELECT/INSERT/UPDATE (no DELETE); hq/patient no grants; `patients_refuse_identity_update` trigger; search indexes already present (not recreated)
- **New .env keys (names only):** `PATIENT_SEARCH_MIN_NAME_LENGTH`
- **Tests:** counters (parallel, rollback, FY/NEVER, IST day, RLS); permission route-scan + guard; patient registry HTTP e2e; seed custom-field counts; prior suite retained
- **Decisions:** audit update stores `changedFields` only (no old/new PII); TokenCounterService name avoids JWT TokenService clash; counters never open their own transaction
- **Follow-ups and open items:** Step 3b reception web patients

## 2026-11-14 — Phase 2 Step 2 — OPD masters, settings and mock data

- **Commit hash(es):** (uncommitted)
- **Added:** 11 OPD tenant tables (doctor profiles/timings/leave, charge items + append-only prices, doctor fees, medicines, vitals fields, payment modes, opd_settings, number_series_settings); `OpdMastersModule` services (Price, DoctorAvailability, OpdSettings, number-series format); four `opd.*` permissions; Receptionist/Nurse/Doctor roles + mock staff in dev seed
- **Changed:** isolation catalog samples for new tables; engineering tracker Phase 2 step list; schema-opd “As built”
- **Removed:** none
- **Fixed:** none
- **Database (migrations, roles, RLS):** `20261114100000_opd_masters_and_settings`; FORCE RLS; app SELECT/INSERT/UPDATE (no DELETE) on masters; SELECT/INSERT only on price tables; append-only UPDATE/DELETE/TRUNCATE triggers on price tables; hq/patient no grants; reused `uhid_reset_rule` for series reset
- **New .env keys (names only):** none
- **Tests:** OPD isolation/privileges/constraints/services/permissions/seed; existing API suite retained
- **Decisions:** separate number-series format helper reusing UHID FY/pad helpers; `FINANCIAL_YEAR` ≡ design YEARLY; print_templates deferred; services only (no controllers)
- **Follow-ups and open items:** Step 3a counters + patient register API

## 2026-11-13 — Phase 1 Step 6e — patient web login (BFF)

- **Commit hash(es):** (uncommitted)
- **Added:** patient httpOnly cookies; `/api/patient-auth/*` BFF; `/patient/login` + `/patient` pages; `requirePatient`; patient upstream timeout; web + API tests
- **Changed:** patient API verify/refresh responses drop `mustChangePassword`; session config patient keys; refresh single-flight namespace `patient`
- **Removed:** `mustChangePassword` from patient token JSON
- **Fixed:** none
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** `WEB_PATIENT_COOKIE_*`, `WEB_PATIENT_REFRESH_COOKIE_*`, `WEB_PATIENT_LOGIN_PATH`, `WEB_PATIENT_HOME_PATH`, `WEB_PATIENT_UPSTREAM_TIMEOUT_MS`, `WEB_PATIENT_OTP_CODE_LENGTH`, `WEB_PATIENT_*` UI copy
- **Tests:** web patient BFF/guards/login/home; API shape without mustChangePassword; existing suites retained
- **Decisions:** patient cookies path `/api/patient-auth` (no prefix overlap with staff `/api/auth`); tokens never in browser JSON
- **Follow-ups and open items:** hospital profile linking; book/[code] still mock OTP

## 2026-11-13 — Phase 1 Step 6c — patient OTP login API

- **Commit hash(es):** (uncommitted)
- **Added:** global `patient_accounts` / `patient_otp_challenges` / `patient_auth_sessions`; role `hospigo_patient`; `PatientPrismaService`; OTP request/verify/refresh/logout + `GET /patient/me`; `MessageProvider` + `DevMessageProvider`; phone normalize; Redis `otp:` limits
- **Changed:** `TokenService` / `RequestKind` / AuthGuard for `PATIENT`; TenantDb refuses PATIENT; create-roles + CI env for patient DB/JWT/OTP secrets
- **Removed:** none
- **Fixed:** atomic OTP attempt/consume via parameterized `$queryRaw`/`$executeRaw` (DB `now()`); request-otp invalidate+insert in one SQL statement; patient logout `@Public` + family revoke (refreshToken only)
- **Database (migrations, roles, RLS):** `20261113100000_patient_accounts_and_otp` — SIU to `hospigo_patient` only; REVOKE from app/hq/PUBLIC; no tenant RLS
- **New .env keys (names only):** `DATABASE_URL_PATIENT`, `HOSPIGO_PATIENT_PASSWORD`, `JWT_PATIENT_ACCESS_SECRET`, `OTP_HASH_SECRET`, `OTP_*`, `PATIENT_*_TOKEN_TTL_SEC`
- **Tests:** phone normalize; OTP HTTP e2e (incl. parallel wrong/correct verify races + public logout); role grants; token separation; Redis fail-closed; existing suite retained
- **Decisions:** direct OTP send (not BullMQ) — code never stored plaintext; queue would require putting code in job data or regenerating. Dev driver only; production refuses DevMessageProvider. Request-otp uses single-statement CTE (not Prisma `$transaction`) because TenantDb safety-net hard-forbids `$transaction` in feature modules.
- **Follow-ups and open items:** hospital patient record linking; real WhatsApp/SMS providers; BOOKING OTP purpose

## 2026-11-12 — Phase 1 Step 7 — hardening and exit demo

- **Commit hash(es):** (uncommitted)
- **Added:** `/auth/me` `branches` + `enabledModules` (hospital); web module mapping + `requireModule`; distinct DEMO_NORTH/SOUTH module sets; first-live seed guard + production `isTest` refuse; `docs/reference/env-reference.md`, `docs/engineering-tracker.md`, `docs/guides/staging-checklist.md`; auth/me shell HTTP tests; web modules/module-guard tests
- **Changed:** hospital shell reads real session (no mock branch label); CI `APP_URL` → throwaway `http://127.0.0.1:3001`; web production instrumentation also requires `API_INTERNAL_URL`
- **Removed:** none
- **Fixed:** none
- **Database (migrations, roles, RLS):** none (seed-only module subscription differences)
- **New .env keys (names only):** optional `WEB_ERROR_MODULE_UNAVAILABLE`
- **Tests:** API shell/me + seed guards; web mapping/guard/shell; prior isolation/auth suites retained
- **Decisions:** production demo detection uses `hospitals.isTest` only; module nav labels live in `config/modules.ts` not components
- **Follow-ups and open items:** backups/FTP, WebSocket auth, load tests, release runbook (see engineering-tracker)

## 2026-11-12 — Phase 1 Step 6b fix — Strict Mode hash token capture

- **Commit hash(es):** (uncommitted)
- **Added:** StrictMode page tests for reset/activate; activate page spec
- **Changed:** `takeActionTokenFromHash` idempotent module capture so a cleared `#t=` is not treated as missing
- **Removed:** none
- **Fixed:** first open of a valid email reset/activate link no longer shows invalid-link under React Strict Mode
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** StrictMode + missing/malformed hash + POST body token
- **Decisions:** first hash read wins in memory; never re-decide from an empty fragment on the same path
- **Follow-ups and open items:** none

## 2026-11-12 — Phase 1 Step 6b part B — web activate / forgot / reset

- **Commit hash(es):** (uncommitted)
- **Added:** BFF `forgot-password`, `hq-forgot-password`, `reset-password`, `activate`; pages `/forgot-password`, `/reset-password`, `/activate`; login forgot link + `?notice=password-updated`; Referrer-Policy/Cache-Control headers; web tests + API activate weak-password coverage
- **Changed:** session config copy/paths for email flows; docs for web flow
- **Removed:** none
- **Fixed:** none
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** optional `WEB_FORGOT_*` / `WEB_ERROR_INVALID_LINK` / `WEB_ERROR_PASSWORD_VALIDATION` / `WEB_PASSWORD_UPDATED_NOTICE*`
- **Tests:** web handler/page/headers/token-query-scan; API activate weak-password then reuse token
- **Decisions:** token only in `#t=` then memory + POST body; forgot BFF masks non-429 4xx as 202
- **Follow-ups and open items:** none for 6b B

## 2026-11-12 — Phase 1 Step 6b part A — email activation / reset API

- **Commit hash(es):** (uncommitted)
- **Added:** `auth_action_tokens` / `hq_auth_action_tokens`; mail module (nodemailer + BullMQ `mail` queue); `POST /auth/forgot-password`, `/auth/hq/forgot-password`, `/auth/reset-password`, `/auth/activate`; `send-activation` script
- **Changed:** SMTP_USER/PASSWORD optional; APP_URL + SMTP_SECURE in API env validation
- **Removed:** none
- **Fixed:** none
- **Database (migrations, roles, RLS):** `20261112150000_auth_action_tokens` — hospigo_app SELECT/INSERT/UPDATE on tenant table; hospigo_hq SELECT/INSERT/UPDATE on HQ table; mutual REVOKE
- **New .env keys (names only):** `APP_URL`, `SMTP_SECURE`; `AUTH_FORGOT_PASSWORD_MIN_RESPONSE_MS`, `AUTH_RESET_MAX_REQUESTS_PER_WINDOW`, `AUTH_RESET_REQUEST_WINDOW_MS`, `AUTH_MAIL_JOB_*`
- **Tests:** email token lifecycle / concurrency / forgot-password 202 uniformity / HQ reset / activation
- **Decisions:** job payload never holds tokens/emails; link secret only after `#`; invalid links share one generic 400
- **Follow-ups and open items:** Step 6b part B web screens for activate/reset

## 2026-11-12 — Phase 1 Step 6d fix-up 4 — redirect host uses APP_URL

- **Commit hash(es):** (uncommitted)
- **Added:** `appUrl()` helper; refresh `Location` built from `APP_URL` origin; refresh single-flight map on `globalThis`
- **Changed:** docs/`.env.example` note that APP_URL must match the browser origin
- **Removed:** none
- **Fixed:** refresh no longer redirects `127.0.0.1` sessions onto `localhost` (cookie host mismatch)
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** refresh Location origin follows APP_URL when request host is localhost; open-redirect still rejected
- **Decisions:** absolute redirects use APP_URL; relative `next/navigation` redirects stay relative
- **Follow-ups and open items:** none

## 2026-11-12 — Phase 1 Step 6d fix-up 3 — change-password BFF errors

- **Commit hash(es):** (uncommitted)
- **Added:** BFF maps upstream 400→`VALIDATION`, 403→`FORBIDDEN`; safe one-line 500 logs; change-password form keeps fields on error
- **Changed:** bad/empty 2xx upstream body → 502 `UNAVAILABLE` (not uncaught 500)
- **Removed:** none
- **Fixed:** hospital change-password password-rule failures no longer surface as opaque web 500
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** optional `WEB_ERROR_CHANGE_PASSWORD_*` copy overrides
- **Tests:** VALIDATION/502/safe-log handler tests; form keeps fields for VALIDATION/INVALID_CREDENTIALS/RATE_LIMITED
- **Decisions:** never forward upstream arrays/stack traces; validation copy stays generic (no hardcoded min length in UI)
- **Follow-ups and open items:** none

## 2026-11-12 — Phase 1 Step 6d fix-up 2 — health gate + forwarded headers

- **Commit hash(es):** (uncommitted)
- **Added:** `WEB_TRUST_FORWARDED_HEADERS` (default false); HQ session gate on `GET /api/health`
- **Changed:** `/api/health` returns only `{ status }`; client IP ignores spoofed XFF unless trust flag is true
- **Removed:** none
- **Fixed:** public `/api/health` no longer unauthenticated
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** `WEB_TRUST_FORWARDED_HEADERS`
- **Tests:** health 401/403/HQ-minimal fields; trust-forwarded true/false IP tests
- **Decisions:** production proxy needs web trust flag + API `AUTH_TRUSTED_PROXY` hop count together
- **Follow-ups and open items:** none

## 2026-11-12 — Phase 1 Step 6d cleanup — no browser API URL

- **Commit hash(es):** (uncommitted)
- **Added:** BFF `GET /api/health`; `instrumentation.ts` production `APP_URL` gate; X-Forwarded-For forwarding test
- **Changed:** `StorageStatusCard` calls `/api/health` (same-origin); NEXT_PUBLIC scan covers `.env.example` + `jest.env.cjs` and secret-like / API URL names
- **Removed:** `apps/web/src/lib/api.ts`; `NEXT_PUBLIC_API_URL` from web `.env.example` and `jest.env.cjs`
- **Fixed:** none
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** web suite (was 41) + XFF + APP_URL startup + tighter NEXT_PUBLIC scan
- **Decisions:** browser must never know API URL; production fails at startup if `APP_URL` unset
- **Follow-ups and open items:** none

## 2026-11-11 — Phase 1 Step 6d — web staff authentication

- **Commit hash(es):** (uncommitted)
- **Added:** Next BFF auth routes (`/api/auth/*`), httpOnly session cookies, `getSession` / layout guards, real `/login` + `/change-password`, shell display name + Sign out; `apps/web/src/config/session.ts`; `API_INTERNAL_URL` in env examples; `create-hq-admin` npm script on `@hospigo/api`
- **Changed:** `/login` is live (no sample badge / Step 6 note); `/admin` and `/app` require session kind; docs for web auth flow and trusted-proxy note
- **Removed:** sample-only login copy
- **Fixed:** protected layouts always bounce missing access through `/api/auth/refresh` (refresh cookie path `/api/auth` is not sent on `/admin`/`/app`); single-flight cleanup timer `unref`’d; middleware overwrites client `x-pathname`
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** `API_INTERNAL_URL`; optional `WEB_*` session overrides
- **Tests:** web suite 41 (auth handler/guard/middleware/form/NEXT_PUBLIC scan); refresh-path + x-pathname overwrite covered
- **Decisions:** tokens never reach browser JS; refresh cookie path `/api/auth`; single-flight refresh map; Origin check on auth POSTs
- **Follow-ups and open items:** patient login / OTP; replace mock page data with APIs

## 2026-11-11 — Phase 1 Step 6a-2 — auth endpoints

- **Commit hash(es):** (uncommitted)
- **Added:** `AuthController` / `AuthService` / DTOs; `AuthRedisService` (IP rate limit + account lockout, fail-closed); global `APP_GUARD` AuthGuard; helmet; `docs/reference/api-auth.md`; HTTP endpoint tests (login failures, lockout, rate limit, refresh reuse, forced change, guard, validation, audits)
- **Changed:** `AuthGuard` is global (deny by default); `@Public` on health + login/refresh/logout; ValidationPipe whitelist/forbidNonWhitelisted/transform; body size + trust-proxy from `auth.config.ts`; Swagger mounted only when `NODE_ENV !== 'production'`; dev seed adds one `must_change_password=true` user (`MC001`); architecture / folder-guide / ci docs
- **Removed:** none
- **Fixed:** change-password brute-force lockout (separate Redis `cpw:` keys); seed emails use hyphenated domains so `@IsEmail` accepts them; refresh/session coverage expanded
- **Database (migrations, roles, RLS):** none (reuses `auth_sessions` / `hq_auth_sessions` / `audit_logs`)
- **New .env keys (names only):** `AUTH_CHANGE_PASSWORD_TOKEN_TTL_SEC`, `AUTH_REQUEST_BODY_LIMIT_BYTES`, `AUTH_TRUSTED_PROXY`, `AUTH_IP_RATE_LIMIT_WINDOW_MS` (plus existing optional `AUTH_*` from 6a-1)
- **Tests:** auth endpoint suite + Redis fail-closed unit tests; keep prior suite green (was 135 before this step)
- **Decisions:** logout is `@Public` + refreshToken body (idempotent); Redis down → 503 on login/refresh; HQ events stay in Nest Logger (`audit_logs` requires `tenant_id`); CI Redis service already present from 6a-1 (`REDIS_URL=redis://127.0.0.1:6379`)
- **Follow-ups and open items:** email/OTP/patient login (6b/6c); WebSocket auth (gateway is currently unauthenticated); restrict `/health/details`

## 2026-11-11 — Phase 1 Step 6a-1 — auth foundation (no endpoints)

- **Commit hash(es):** (uncommitted)
- **Added:** auth module (`PasswordService`, `TokenService`, `AuthGuard`, `@Public` / `@TokenKinds`, login + membership helpers); `HqPrismaService` (`DATABASE_URL_HQ`); `BranchAccessLookup`; `auth.config.ts`; one-time `apps/api/scripts/create-hq-admin.ts`; migrations for branch access codes, lookup function, password flags, `auth_sessions` / `hq_auth_sessions`
- **Changed:** access codes live on branches (not hospitals); JWT env keys split into `JWT_HOSPITAL_ACCESS_SECRET` + `JWT_HQ_ACCESS_SECRET`; argon2 moved to API runtime deps; CI writes the two JWT secrets; README / architecture / folder-guide updated
- **Removed:** `hospitals.access_code`, `lookup_hospital_id_by_access_code`, `JWT_SECRET` from `.env.example` / CI / env validation
- **Fixed:** access JWT sign/verify pin HS256 only; refresh verification uses constant-time `timingSafeEqual`; removed unused `@nestjs/jwt` dependency
- **Database (migrations, roles, RLS):** `20261111190000_branch_access_code` (column + case-insensitive unique index; Main Branch backfill; other branches `dev-placeholder-<id>`); `20261111190100_lookup_branch_by_access_code`; `20261111190200_drop_hospital_access_code`; `20261111190300_user_password_flags`; `20261111190400_auth_sessions` (RLS on `auth_sessions`; grants: `hospigo_app` SIUD on `auth_sessions`; `hospigo_hq` SIU on `hq_users` + SIUD on `hq_auth_sessions` — no other HQ widen)
- **New .env keys (names only):** `JWT_HOSPITAL_ACCESS_SECRET`, `JWT_HQ_ACCESS_SECRET`; optional `AUTH_*` overrides listed in `.env.example`
- **Tests:** branch-code uniqueness; lookup active/unknown/inactive; auth_sessions RLS + HQ grant checks; PasswordService (incl. verifyRefreshSecret); TokenService (HS256 pin, reject none/HS384/wrong family); AuthGuard probe controller; membership login helper; auth config validation (plus existing suite kept green)
- **Decisions:** refresh format `h.<tenantId>.<sessionId>.<secret>` / `q.<sessionId>.<secret>` so hospital session lookup can set tenant context without a cross-tenant scan; AuthGuard not global until 6a-2; seed users set `must_change_password=false` for local demos only; TokenService uses `jsonwebtoken` with HS256 pinned; every refresh check must use `verifyRefreshSecret`
- **Follow-ups and open items:** 6a-2 login/refresh/logout endpoints; register AuthGuard globally when endpoints land; email/OTP/patient login later; local `.env` must replace `JWT_SECRET` with the two new JWT keys (not edited by this step)

## 2026-11-11 — Phase 1 Step 5b — four concept screens with fake data

- **Commit hash(es):** (uncommitted)
- **Added:** concept screens on `/login`, `/admin` (Hospitals), `/app/opd` (OPD queue), `/book/[code]`; Coming later stubs for other HQ and hospital nav items; `apps/web/src/mock` fake data; async mock loader + loading/empty/error states; `docs/design/ui-concepts.md`; fluid theme tokens (type, spacing, controls, containers) plus login/surface/status colour tokens
- **Changed:** HQ and hospital sidebars use Step 5b nav; staff/booking shells take brand colour from mock hospital config; folder guide lists mock and ui-concepts paths; login phone layout (slim brand bar, no scroll goal) and full-height split from layout breakpoint (~700px); booking full-viewport fluid card with two columns from the same breakpoint; sidebar current-page highlight and desktop page-context top bar; HQ hospitals stacked cards under table breakpoint; auto-fit stat grids; branch label Main Branch (sample); primary colour teal for concept screens; booking/page wrappers use min-height only with document scroll and top-aligned sections
- **Removed:** admin page dependency on the live `/health` Storage status card for this concept step; duplicate Sample data badge on the login brand panel; fixed-device Tailwind size classes from concept screens in favour of theme utility classes; patient-visible access code on `/book/[code]`
- **Fixed:** UI revision rounds 2–4 (contrast, Send OTP gating, fluid layout, clipped non-scrolling pages, stretch gaps between booking sections)
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** Jest render tests for login (one sample badge), hospitals (card+table markup, current nav), OPD queue (three status chip variants, current nav, branch label), booking (no access code, Send OTP disabled until filled, load states); theme hardcode scan; scroll-lock scan (min-height only on page wrappers); shell smoke tests updated
- **Decisions:** PDF is image-based so text description follows the Step 5b prompt plus listed corrections; Platform health remains Coming later while System health card on Hospitals uses Storage wording; concept look is sample-only and driven by CSS variables; layout breakpoint literals documented once beside `@theme` tokens because media queries cannot read variables; `overflow-x: clip` on shell/html instead of `hidden` so document scroll is not trapped; no API calls
- **Follow-ups and open items:** Step 6 real auth; replace mock folder with APIs; wire Onboard hospital, Call next patient, Send OTP

## 2026-11-06 — Phase 1 — CI starts the compiled API and checks /health

- **Commit hash(es):** (uncommitted)
- **Added:** CI step that starts `node apps/api/dist/main.js`, waits up to 30 seconds for `GET /health` to return `{"status":"ok"}`, then stops the process
- **Changed:** README and `docs/reference/ci.md` describe that check
- **Removed:** nothing
- **Fixed:** nothing
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** local start of the compiled API against the developer `.env`, then `/health`, then the process was stopped
- **Decisions:** no new service container; Redis is already provided and is not contacted by the liveness route
- **Follow-ups and open items:** the compiled-API check runs after the API tests and before the web build and web test steps

## 2026-11-06 — Phase 1 Step 5a fix — cn helper and web CI

- **Commit hash(es):** (uncommitted)
- **Added:** direct `clsx` and `tailwind-merge` dependencies for the web `cn` helper
- **Changed:** CI `ci` job builds and tests `@hospigo/web` after the API tests
- **Removed:** direct `cn` npm dependency from `@hospigo/web`
- **Fixed:** `apps/web/src/lib/utils.ts` now merges class names with `clsx` and `tailwind-merge` instead of the `cn` package
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** web smoke tests and API suite re-run locally; `tsc --noEmit` and web build
- **Decisions:** `shadcn` stays in dependencies because `globals.css` imports `shadcn/tailwind.css`
- **Follow-ups and open items:** `shadcn` still depends on its own `cn` package; production audit findings from `shadcn` and existing Nest `multer` were not auto-fixed

## 2026-11-06 — Phase 1 Step 5a — web shell

- **Commit hash(es):** (uncommitted)
- **Added:** Next.js App Router shell in `apps/web` (login, Indigo HQ, hospital staff, public booking); shared loading, empty, and error states; API client; auth-guard stub; mock navigation; web smoke tests; optional API `CORS_ORIGIN`; root `.nvmrc` and `engines`
- **Changed:** `apps/web` is no longer a placeholder; README setup notes for the web app and `CORS_ORIGIN`
- **Removed:** nothing
- **Fixed:** nothing
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** `CORS_ORIGIN` (API, optional), `NEXT_PUBLIC_API_URL` (web)
- **Tests:** API CORS origin test; web Jest smoke tests for each route page and layout plus the three state components
- **Decisions:** Next.js 16.4.5 (supports Node 22.14); no Hospigo UI concepts file, so a neutral shadcn style; Jest for web tests because it is already the API runner; did not add `eslint-config-next` because it requires ESLint 9 and the repo stays on ESLint 8
- **Follow-ups and open items:** Step 6 replaces the auth-guard stub; remove `src/mock` when navigation comes from the API

## 2026-11-05 — Phase 1 — CI audit job uses npm ci --ignore-scripts

- **Commit hash(es):** (uncommitted)
- **Added:** nothing
- **Changed:** `audit` job install → `npm ci --ignore-scripts` (lockfile-only; skips prisma generate); `docs/reference/ci.md` notes why
- **Removed:** nothing
- **Fixed:** nothing
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** lint + format:check only (Actions not run locally)
- **Decisions:** audit does not need install scripts; `ci` job unchanged
- **Follow-ups and open items:** none for this tweak

## 2026-11-04 — Phase 1 — CI (GitHub Actions) + PR template + Dependabot

- **Commit hash(es):** (uncommitted)
- **Added:** `.github/workflows/ci.yml` (lint, format:check, API build, create-roles against Postgres 16 + Redis 7 services, API tests; report-only audit job); `.github/dependabot.yml` (weekly npm + github-actions); `.github/pull_request_template.md`; `docs/reference/ci.md`
- **Changed:** README CI section + docs index; folder-guide entries for `docs/reference/ci.md` and `.github/`
- **Removed:** nothing
- **Fixed:** nothing
- **Database (migrations, roles, RLS):** none (CI bootstraps ephemeral roles/DBs on the runner only)
- **New .env keys (names only):** none
- **Tests:** local `npm test -w @hospigo/api` after adding CI files (unverified count here); real Actions validation on first push
- **Decisions:** Node 22 in Actions (matches local/README; no `engines` field yet); `HUSKY=0` in CI; audit report-only; no `secrets` context; per-run hex passwords for app roles; fixed CI-only Postgres service superuser password; both `DATABASE_URL_TEST` and `DATABASE_URL_OWNER_TEST` target `hospigo_test`
- **Follow-ups and open items:** confirm first Actions run on push; optionally add `engines.node` later; consider failing audit on high once noise is under control

## 2026-11-04 — Phase 1 Step 4 follow-up — rebuild guards, safety-net split, access/leak gaps

- **Commit hash(es):** (uncommitted)
- **Added:** rebuild URL/host/`current_database`/`is_test` guards + unit tests; access tests for inactive permission/role/role_permission/assignment-branch and deactivated branch_modules; leak test for cross-hospital `created_by`
- **Changed:** safety-net — `PrismaService`/`set_config`/`$transaction` have no allowlist; only `$queryRaw`/`$executeRaw` are path-allowlisted
- **Removed:** nothing
- **Fixed:** rebuild could previously DROP based on URL text alone
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** 118 passing on `hospigo_test` (twice)
- **Decisions:** local-host-only rebuild; BRANCH membership rule retained
- **Follow-ups and open items:** none for this follow-up

## 2026-11-04 — Phase 1 Step 4 follow-up — BRANCH scope requires user_branches

- **Commit hash(es):** (uncommitted)
- **Added:** AccessService tests for assignment-without-membership, membership-without-assignment, both-required allow, deactivated membership deny
- **Changed:** BRANCH-scoped `AccessService` grants now require active `user_branches` membership for that branch; HOSPITAL scope unchanged (no membership required)
- **Removed:** nothing
- **Fixed:** BRANCH access could previously succeed from assignment alone without membership
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** none
- **Tests:** 105 passing on `hospigo_test` (twice)
- **Decisions:** membership is mandatory for BRANCH scope only
- **Follow-ups and open items:** none for this follow-up

## 2026-11-04 — Phase 1 Step 4 — Request context, TenantDb, AccessService, clean test DB

- **Commit hash(es):** `de40f04`, `decdbe3`, `2f1e366`
- **Added:** Jest globalSetup rebuild of `hospigo_test`; `RequestContext` ALS; `TenantDb` door; `AccessService`; safety-net scan; TenantDb / access / hospital-isolation leak tests
- **Changed:** Patients, UHID, field settings, ImportBatchService use TenantDb only; `PrismaService` no longer exported from `PrismaModule`
- **Removed:** manual `set_config` from feature services
- **Fixed:** nothing
- **Database (migrations, roles, RLS):** none (no schema change)
- **New .env keys (names only):** none
- **Tests:** 101 passing on `hospigo_test` (twice in a row from clean rebuild)
- **Decisions:** schema-drop rebuild (not drop database) to preserve CONNECT hardening; AccessService does not require `user_branches` for BRANCH-scoped grants (schema allows assignment without membership)
- **Follow-ups and open items:** Step 5–6 controllers/tokens; optional service path to fail APPROVED import batches; patient cross-branch visibility undecided

## 2026-11-04 — Phase 1 Step 3b-2 follow-up — Import tests + concurrency fixes

- **Commit hash(es):** `108606b` (fix), `a9d777e` (test)
- **Added:** full 6×6 DB status matrix; NULL-branch duplicate cases; raw SQL exception CHECK cases; unmatched-row catalog snapshot; concurrent approve/post/undo/approve-vs-fail; `import_types` DELETE/TRUNCATE refuse
- **Changed:** `ImportBatchService` locks batch rows with `SELECT … FOR UPDATE`; `fail()` accepts DRAFT|PREVIEWED only (mutual exclusion vs approve)
- **Removed:** nothing
- **Fixed:** same-status status UPDATE no longer no-ops (trigger raises); approve-vs-fail race both succeeding when approve won first
- **Database (migrations, roles, RLS):** in-place edit of unpushed `20261104200000_import_batches` — status no-op refused
- **New .env keys (names only):** none
- **Tests:** 78 passing on `hospigo_test`
- **Decisions:** APPROVED→FAILED stays legal at DB; service `fail()` stops at PREVIEWED so concurrent approve/fail has one winner
- **Follow-ups and open items:** optional service path to fail an APPROVED (not yet posted) batch without weakening the race

## 2026-11-04 — Phase 1 Step 3b-2 — Import batch tables and bookkeeping

- **Commit hash(es):** `2069aa3`, `41dc354`, `d992aa2`, `f2d9309`
- **Added:** `import_types` (global), `import_batches` / `import_batch_rows` / `import_exceptions`; DB state machine + immutability triggers; `ImportBatchService` / `ImportsModule`; import Jest suite
- **Changed:** `GLOBAL_TABLES` allowlists `import_types`; isolation fixtures cover new tenant tables; architecture notes for import design and UHID counter follow-up after patient import
- **Removed:** nothing
- **Fixed:** nothing
- **Database (migrations, roles, RLS):** `20261104200000_import_batches` — app SELECT/INSERT/UPDATE only on tenant import tables; SELECT-only on `import_types`; no HQ grants
- **New .env keys (names only):** none
- **Tests:** 71 passing on `hospigo_test` (prior 64 + import suite)
- **Decisions:** import types are data not code; `raw_values` JSONB allowed only as immutable audit/undo copy; no Excel parsing in this step
- **Follow-ups and open items:** Excel parsers and domain handlers per import type; patient-import must call `setStartNumber` past max imported UHID; auth/controllers/UI later

## 2026-11-04 — Phase 1 Step 3b-1 follow-up — UHID format immutability + DB-level tests

- **Commit hash(es):** `497c089`, `2c4678d`, `64088e8`
- **Added:** `uhid.db-level.spec.ts` — deferred FY/RUNNING_NUMBER triggers, counter raise-only, true 50-connection concurrency, NEVER vs FY boundary, app privilege checks
- **Changed:** `hospigo_app` on `uhid_format_configs` / `uhid_format_blocks` is SELECT+INSERT only (policies split); revoked DELETE on patient customisation tables
- **Removed:** app UPDATE/DELETE grants and FOR ALL policies on UHID format tables
- **Fixed:** format-config immutability for the app role (privileges + policies)
- **Database (migrations, roles, RLS):** `20261104190000_lock_uhid_format_immutability`
- **New .env keys (names only):** none
- **Tests:** 64 passing on `hospigo_test`
- **Decisions:** no all-role UPDATE/DELETE trigger on format tables (would break owner deferred-trigger tests); app immutability via grants/policies only
- **Follow-ups and open items:** apply migrate deploy on any non-test DB that still points at a separate `DATABASE_URL_OWNER` host/db if used in other environments

## 2026-11-04 — Phase 1 Step 3b-1 — Patients, field settings, UHID engine

- **Commit hash(es):** `cde436e`, `9acfe98`, `23edf0c`, `8cf75ae`, `f095275` (+ docs hash follow-up)
- **Added:** Patients + `patient_identifiers` (table only); patient field catalog/settings/custom fields; UHID format configs/blocks/counters; `PatientsModule` services (`PatientsService`, `PatientFieldsService`, `UhidService`); injectable clock; hospigo_security column-privilege test; patients/UHID Jest suite
- **Changed:** `hospigo_security` hospital update narrowed to `UPDATE (id)`; `GLOBAL_TABLES` allowlists `patient_field_catalog`; isolation fixtures cover new tenant tables; architecture docs for UHID/field settings/Aadhaar pending
- **Removed:** nothing
- **Fixed:** nested Prisma creates omit inherited `tenant_id` (composite FK); tenant `set_config` kept inside transactions for pool safety
- **Database (migrations, roles, RLS):** `20261104180000_tighten_hospigo_security_hospital_update`, `20261104180100_patients_and_identifiers`, `20261104180200_patient_field_settings`, `20261104180300_uhid_engine` — new migrations only (3a untouched). Patients/UHID/clinical: no grants to `hospigo_hq`. FY reset without FY block rejected in service + deferred DB trigger.
- **New .env keys (names only):** `PATIENT_SEARCH_MAX_PAGE_SIZE`
- **Tests:** 48 passing on `hospigo_test` (prior 34 + new isolation/UHID/field/security coverage); later raised to 64 with DB-level suite
- **Decisions:** hospital-wide UHID counter (all branches); no hardcoding of hospital formats/field lists in app code; Aadhaar write/search deferred; consultant column deferred to visits; setStartNumber role check pending Step 6; new-hospital default field settings deferred to Phase 2 onboarding
- **Follow-ups and open items:** auth/controllers/UI (Step 6); Aadhaar storage rules with manager; Indigo-side UHID tools (Phase 2); ledger design still pending for OPD billing

---

## 2026-11-04 — Phase 1 Step 3a — Prisma schema, roles, RLS

- **Commit hash(es):** `4588800`, `a575da7`, `0f03692`, `02fd360`, `fb9bec9`, `4e0cba9`, plus this docs commit
- **Added:** Prisma 7 schema + init RLS migration; `scripts/db/create-roles.mjs`; reference + dev-only tenant seeds; `PrismaModule`/`PrismaService`; RLS/security Jest suite; `.gitattributes` (LF); `docs/reference/architecture.md`, `docs/reference/folder-guide.md`
- **Changed:** API env validation for owner DB URL; health e2e uses app URL against `hospigo_test` only; eslint/gitignore/prettier ignore generated client; `postinstall`/`prebuild`/`pretest` run `prisma generate`
- **Removed:** `docs/.gitkeep` (replaced by real docs)
- **Fixed:** SECURITY DEFINER ACL — `REVOKE`/`GRANT` after `OWNER TO` must run as `hospigo_security` (`SET ROLE`); global `ALTER DEFAULT PRIVILEGES … REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` for owner/security; `hq_create_first_superadmin` locks the hospital row (`FOR UPDATE`), refuses missing/non-ACTIVE hospitals, and is race-safe for concurrent first-SuperAdmin calls
- **Database (migrations, roles, RLS):** roles `hospigo_owner` (BYPASSRLS, migrate/seed only), `hospigo_app`, `hospigo_hq`, `hospigo_security` (NOLOGIN); DBs `hospigo` + `hospigo_test`; FORCE RLS on tenant tables; login + first-SuperAdmin SECURITY DEFINER helpers; `hospigo_security` UPDATE on `hospitals` + `EXECUTE` on `cuid_like` for first-SuperAdmin
- **New .env keys (names only):** `POSTGRES_SUPERUSER_URL`, `HOSPIGO_OWNER_PASSWORD`, `HOSPIGO_APP_PASSWORD`, `HOSPIGO_HQ_PASSWORD`, `DATABASE_URL_OWNER`, `DATABASE_URL_TEST`, `DATABASE_URL_OWNER_TEST`, `DATABASE_URL_HQ`, seed password keys
- **Tests:** 34 passed (health/storage + full-table tenant isolation, first-SuperAdmin active/inactive/SUSPENDED/race, HQ privilege allowlist, SECURITY DEFINER PUBLIC revoke)
- **Decisions:** Legacy role `hospigo` and DB `hospigo_dev` left untouched; owner never used by running API; do not expose Postgres publicly
- **Follow-ups and open items:** Auth / Step 4+

---

## 2026-11-04 — Phase 1 Step 2 — NestJS API skeleton, health, local-folder StorageService

- **Commit hash(es):** `0a6286b`
- **Added:** NestJS API under `apps/api` (`@hospigo/api`); Swagger at `/docs`; env validation; health module; local-folder `StorageService` (`STORAGE_SERVICE` token + `LocalFolderStorageDriver`); Jest unit + e2e health tests
- **Changed:** Root ESLint TypeScript support; `.env.example` for API/storage; README for storage and API scripts
- **Removed:** MinIO client dependency and MinIO health checker; all `MINIO_*` env keys
- **Fixed:** Queue health check against Redis; Redis URL guidance toward `127.0.0.1`
- **Database (migrations, roles, RLS):** none in this commit
- **New .env keys (names only):** `NODE_ENV`, `API_PORT`, `STORAGE_ROOT_PATH` (and MinIO keys removed)
- **Tests:** 12 tests — local storage driver (put/get/exists/delete, path traversal, absolute paths, tenant prefix, health ok/fail) and health e2e (`/health`, `/health/details`, `/docs`)
- **Decisions:** Object storage is an injectable `StorageService` (local folder now; S3-compatible later). `GET /health` stays liveness-only; `GET /health/details` checks `postgres`, `redis`, `storage`, `websocket`, `queue`
- **Follow-ups and open items:** Auth restriction for `/health/details` (Step 4); Prisma/RLS tenancy (Step 3a)

---

## 2026-10-26 — Phase 1 Step 1 — Monorepo skeleton

- **Commit hash(es):** `2e067a6`
- **Added:** npm workspaces root; placeholder packages `@hospigo/api`, `@hospigo/web`, `@hospigo/shared`; `tsconfig.base.json`; ESLint; Prettier; Husky pre-commit (`npm run lint`); `.env.example`; README; `.cursor/rules/hospigo.mdc`; `docs/.gitkeep`
- **Changed:** n/a (initial skeleton)
- **Removed:** n/a
- **Fixed:** n/a
- **Database (migrations, roles, RLS):** none
- **New .env keys (names only):** `APP_URL`, `API_URL`, `STAGING_URL`, `DATABASE_URL`, `REDIS_URL`, `MINIO_*` (later removed in Step 2), `SMTP_*`, `JWT_SECRET`
- **Tests:** none in this commit
- **Decisions:** Work on `develop`; `main` is default; public domains use `hospigo.indigocomputers.in`; never commit `.env`
- **Follow-ups and open items:** NestJS API skeleton (Step 2)
