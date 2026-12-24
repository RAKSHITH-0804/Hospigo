# Inpatient (IPD) decisions

## Phase 1: permissions, IP number, words, menu (23 Dec 2026, branch feature/ipd-p1-foundations)

- 20 `ipd.*` permission codes. Admin and Super Admin hold all of them; approval and set-up codes are in no other ready-made role and not on the floor list. `ipd.discharge` is not on the floor list either.
- IP number: series `IP_ADMISSION`, `2026/0409`. Reset never, 1 April or 1 January (default); locked once a number is given or a start number is set.

## Phase 2: wards, rooms, beds, rates (branch feature/ipd-p2-wards-beds)

- Everything is per hospital and branch. The branch comes from the sign-in token only.
- Room rates are append only (database triggers). A rate change is a new row from today or a later date; a date in the past is refused. Of two rows for one date the newest counts.
- Nothing is deleted. "Remove" sets `removed_at`, is refused once a patient has been there (`IpdOccupancy.hasHadPatient`), and frees the name.
- A category that is switched off takes no new ward. Wards already in it stay in use.
- IPD setup is its own screen under Inpatient (`/app/ipd/setup`), not a Settings section. IP numbers stay on the Bill numbers screen, which the setup screen links to.
- The hospital starter creates no wards or rooms. Only the development data (`dev:reset`) has an example set of 70 beds.
- The design folder held no IPD ward or admission screens (only sheets 41, 43 and 44), so the screens follow the written scope in the look of the existing pages.

### Not done

- No Excel export of wards or beds (none asked for).
- The bed board does not show patients; they arrive with admissions.

## Phase 3: admission, bed board, transfers (branch feature/ipd-p3-admissions)

- A patient has at most one admission that has not ended, in the whole hospital (not only one branch).
- The IP number is given inside the admission's transaction, after every check, so a refused admission uses no number. The year follows the moment of confirming, not a backdated admission time.
- "Admitted at" and a transfer time may be up to 30 days back and never in the future. They are read on the hospital's clock.
- A male only or female only ward also refuses a patient whose sex is "Other" or not recorded.
- Attender fields, referred by, insurer and policy number are optional. The reason for admission and the reason for a transfer are required.
- Transfer: the old bed becomes "Being cleaned". A bed being cleaned takes nobody until it is marked cleaned (`ipd.beds.allot`).
- Bed history rows are closed once and never changed (database trigger). The room category of the time is kept on each row, for billing later.
- Doctors read the admissions list and patient files; they have no bed board (they have no `ipd.board.read`), so they see no dashboard or board.
- Patient search on New admission is the existing patient search, which needs the OPD module and `patients.registry.read`. A branch with Inpatient on and OPD off cannot search patients yet.
- The admission slip is a fixed A5 page, not a designable print template (that would need a new print document type).

- `ipd.board.read` alone shows which beds are free or taken, never who. Names and the waiting list need `ipd.admissions.read`.
- The bed picker reads `/ipd/rooms` (no patient), so choosing a bed is not logged as opening the bed board.
- A transfer says which bed the person saw the patient in; if that changed it is refused.

### Not done

- No deposit, billing, discharge or insurance workflow (later phases). The discharge field only says "Not discharged".
- No way to cancel a wrong admission, and no way to edit admission details.
- No Excel export of admissions (none asked for).

## Phase 3B: cancel, edit, corrected time (branch feature/ipd-p3b-admission-fixes)

- **Cancel** ("admitted in error") and **correct the admission time** use `ipd.setup.write`: no new code, and only the Admin and Super Admin roles hold it. A hospital that ticks it on a custom role gives that role both actions.
- **Edit details** uses `ipd.admissions.create` (the people who admit). This includes the MLC and insurance flags.
- A cancelled admission never changes again (database trigger). Its bed history stays; it does not block dating a later admission of that bed.
- Cancel is allowed while nothing but bed and change history points at the admission; a test lists those tables, so a money or sheet table forces the check to be added.
- The recorded `admitted_at` never changes. The correction is its own column; lists, counts and the slip use it. Bed history rows keep the recorded times; since 25 December 2026 the screens show the corrected one for a bed given at admission ([money guards](decisions-money-guards.md)).
- A correction is refused if it is in the future, more than 30 days before the recorded time, after the first bed move, or (for someone who waited) after the bed was given.
- An edit or correction carries the version it was made from; an old screen is refused.

### Not done

- Screens and the Postman collection not tried by hand. No undo of a cancel: admit again.

## Phase 3C: IPD setup in Settings (branch feature/ipd-p3c-setup-move)

- Page: `/app/settings/ipd-setup`, under its own heading "Inpatient" beside Pharmacy and Radiology. `/app/ipd/setup` redirects there; the Inpatient tab is gone.
- Like the other module set-up it needs only its own right (`ipd.setup.write`), not the hospital settings right. No API, permission or database change.
- The Playwright sweep takes Settings routes from `SETTINGS_SECTIONS`, so it covers the new page with no extra entry. Not run.

## Phase 4a to 4c: charges and discounts (branch feature/ipd-p4a-charges)

Follows `docs/ipd/phase4-plan.md` with Rakshith's answers: new code `ipd.charges.write` (not a floor code); reversing needs `ipd.discounts.approve`; a waiting day has no room rent; self-pay same day is one day; no tax; dated fees; no midnight job; cancel blocked only by discounts and hand-entered or tally charges; no final bill.

- **A posted day is reposted only when the day, kind or room category is no longer due.** Its amount is the one written then, so a later rate change or a renamed category rewrites nothing (the plan compared amounts too; the review showed a same-day rate change or a rename would rewrite past days).
- **The first nursing and duty doctor fees a branch ever saves also cover days not yet charged** (the plan's "earliest rate for a day before it"). The setup screen says so. Confirmed by Rakshith on 23 Dec: keep it.
- Posting also runs when a bed is given with an earlier time (not only on transfer, correction, cancel, discount and the button).
- The account refresh needs `ipd.charges.write`, because it writes rows.
- Fee amounts saved on the setup screen apply from today; there is no "from date" box for them.
- While discounts are above the charges (only possible after the system takes a day back), only reversing a discount is allowed.
- **Pharmacy dues line skipped:** the pharmacy's `ipd_ref` is free text typed by staff ("IPD admission number"), never checked against IP numbers.
- IPD visit fees per doctor come with the tally (4f); nothing charges a visit or procedure yet.

### Not done

- Screens and the Postman collection not tried by hand. No printout of the account. Charges are not shown on the admissions list or bed board (bill alert is 4g).

### Follow-up (not IPD, not fixed)

- `hq-activity.endpoints.spec.ts` fails when `activity-log-db.spec.ts` runs before it: that spec writes audit row ids that contain a bill number, and the HQ check searches every id. It depends on the order jest picks.

## UI match with the approved design (branch feature/ipd-ui-match)

- Look and layout only. Where the design describes something that is not built, the words follow the build (no nightly job, no discount request, no automatic printing after admission).
- A design item with no data in the API is left out: the 7-day admissions chart, room rates for reception, billing type and charges in the list, day numbers on beds, who did each admission or bed event, the bill alert line.
- The section tabs stay (the design uses sidebar entries; the sidebar is shared by every module). "New admission" is a header button instead of a tab.
- The admission slip has the design's fields: the reason for admission is no longer printed.
- IPD setup offers the IP restart choice through the number series call, under the same rights.

### Follow-ups

- A small read-only addition to the API would unblock the left-out items.
- The layout sweep has the IPD routes but was not run.

### Read-only fields added after the match (approved by Rakshith, 23 Dec)

- Room rates may now be read with `ipd.admissions.create` or `ipd.beds.allot` (reception explains the rates to the family). This is the only change to who can see something. Every other new field goes to the people who already see that screen.
- The rate shown is today's, and each place that shows one says so; a back-dated admission or transfer may be charged at an earlier rate.
- Rates are shown on New admission and Transfer only (not on "Allot a Bed", the patient file or the slip).
- The admission slip does not print the reason for admission.
- Still not added: age and sex and charges in the list, details of waiting patients, earlier admissions, who did each event, the bill alert line, anything for deposits, discharge, bills or tally.

## Phase 4d: deposits on the shared money tables (branch feature/ipd-p4d-deposits)

Follows `docs/ipd/phase4-plan.md`. Decisions the plan did not state:

- All the shared table and trigger changes, the refund ones included, are in 4d; 4e adds only the API and screens.
- `ledger_entries` had two rules the plan did not list that would have blocked `DEPOSIT_APPLIED`: "one row per payment" is now "one PAYMENT row per payment" (plus one applied row per payment and bill), and `DEPOSIT_APPLIED` may carry a payment. Nothing writes that type yet.
- The child relations in Prisma now join on two columns, so a deposit payment loads its receipt; the three-column links stay in SQL.
- A deposit is one amount in one payment mode. A deposit does not post daily charges.
- A deposit on a discharged admission is refused; a refund is not.
- "Deposit held" on screens is deposits less refunds. The words say "To pay so far" (not "if discharged now": discharge is not built).
- The receipt shows the attender (there is no payer field), has no "adjusted in the final bill" line (not built) and no duplicate mark.
- The IPD deposit group shows in the daily collection, which needs the OPD module: a branch with IPD on and OPD off sees deposits only on the Inpatient screens.
- Deposit receipts, payments, refunds and their ledger rows are stamped by the database, so a payment and its ledger row are on the same day. Other IPD rows (charges, discounts, requests, tally) carry the application's time.

Not done: no printed refund voucher; a custom role with `ipd.deposits.collect` but without `ipd.charges.read` can take a deposit but not see or reprint the history.

## Phase 4e: deposit refunds (branch feature/ipd-p4e-refunds)

- The approvals list is for `ipd.refunds.approve` only; who asked sees the request's state on the patient file.
- Approve sends the split that was shown and is refused if it changed (a review showed a deposit taken meanwhile would otherwise record cash for a UPI refund).
- One reference number for each payment mode, written on every refund row of that mode.
- A refund comes out of the latest deposit first, each part in that deposit's mode.
- The screen says "Decline" and "Declined" as the design does (OPD says "Reject"). No discount requests: discounts are given directly. No bill column: there is no final bill yet.
- Known gaps: no printed refund voucher; no count badge or bell for waiting requests; a custom role with `ipd.refunds.request` but without `ipd.charges.read` has no button on screen to ask with.

## Phase 4f: billing tally, signatures and visit fees (branch feature/ipd-p4f-tally)

- Procedures are the existing priced test items (kind INVESTIGATION), as answered to question 7. A wound dressing or nebulisation has to exist there as an item with a price.
- Amounts in the tally are shown only with `ipd.charges.read`. So a nurse sees what was done and whether it is signed, not the money (the design shows it to the nurse).
- Visit fees are set on IPD setup, per doctor and dated (the design says the Staff page). A fee of zero is refused; a future first fee is not charged early.
- Signing names the entries shown, so nothing written after the doctor looked is signed unseen. It is all or nothing.
- Take backs are signed by their own button, never by "Sign all". A take back cannot be declined: it waits until signed, and the charge stays meanwhile.
- The doctor's list is on its own tab ("Billing tally"); "My IPD patients" is not built. No pen signature box (who and when are stored). No separate price list card (prices are in the drop-down).
- The ready-made Doctor role has `ipd.tally.sign` but not `ipd.tally.write`, unchanged: a doctor writes entries only if given that right.

A signed charge could be taken back only when its own doctor signed the reversal. Changed in 4h (below).

## Phase 4g: bill alert and dashboard figures (branch feature/ipd-p4g-alerts)

- The alert uses the same sum as the account screen (added charges, finished days not yet added, less discounts). The list and bed board work it out on each read; nothing is stored and no job runs.
- The mark is shown to people who may see charges, also for patients still waiting for a bed. The amount itself is shown on the patient file (Money section).
- "Money today" on the IPD dashboard is inpatient money only, since the hospital's midnight: deposits taken, refunds paid, and discounts given today that are not taken back.
- "Tally days to sign" counts a signing doctor's own days and opens their list. Everyone else with a tally right sees the branch's days, with a link to Admissions when they may open it (the signing list shows only one's own).
- Reports and exports: the plan lists only the daily collection (done in 4d). The pharmacy line is left out (question 11: the pharmacy's admission reference does not match).

Known limits: no bell or count badge for refunds or tally days; the admissions page also asks for the dashboard figures it does not show (a few extra indexed reads); a patient who is discharged is not marked in the list (there is no discharge yet).

### After the last review of Phase 4

- The approvals list and the doctor's list to sign say when they show only a part (100 and 500).
- New admission: if no clear answer comes back for the deposit, the screen says it is not known whether it was saved, and keeps saying so however a later try is refused.
- A table column can keep its name on a phone (`labelOnPhone`); used for the amounts of the IPD tables, so a bare figure never stands alone.

## Phase 4: open for Rakshith, and follow-ups

Two things differ from what you might expect:

- **The ready-made Doctor has no dashboard row for tally days.** The IPD dashboard needs `ipd.board.read`, which that role does not have, so a doctor finds the days on the Billing tally tab. No role was changed: giving the right to the Doctor, or showing a count elsewhere, is your choice.
- The plan says every money POST carries an idempotency key. Approve, decline and sign do not: a repeat is made safe by state (the same decider gets the same answer, a signed entry is skipped).

Follow-ups, noticed and not fixed:

- The final bill step must subtract applied deposits (`DEPOSIT_APPLIED`) from the held, refundable and refund-split sums, decide how a bill paid from a deposit is refunded, and test that it cannot be collected twice.
- The main dashboard's "all branches" view counts money over the visit branches for someone who reads bills on one branch only (it did before Phase 4; deposits are now in it).
- The "By doctor" table of the collection report is cut off at the right on a 1440 px screen (it did before).

## Phase 4h: two money fixes (branch feature/ipd-p4h-fixes)

Rakshith's answers to the two open points of Phase 4.

**Taking a signed tally charge back without its doctor.** A holder of `ipd.discounts.approve` (Super Admin and Admin; no new permission code) can, with a reason. The doctor's own path is unchanged.

- The take back stays its own reversal entry, never an edit. If a nurse had already written it, that entry is completed, not replaced; the Admin's reason is kept on their signature and on the reversed charge.
- What stands in for the doctor is a signature row marked `by_admin`. The database lets a marked signature only on a take back, needs its reason and request key, and still lets an unmarked one only from the doctor of the entry.
- **The app does not try to tell whether the doctor "cannot" sign** (left, on leave, unreachable): there is no dependable sign of that. The person who takes it off says why, and the log holds who. The same person could already waive the amount with a discount, so no new money power is given. To limit it to doctors whose login or profile is off would be a small change.
- It is on the Billing tally tab of the patient file only ("Take off bill"), not on the Approvals screen.
- One case is detectable and refused (`OWN_ENTRY`): an approver who is the entry's doctor and can finish alone (may sign, and the take back is written or theirs to write) uses their own path, so the record does not say "without the doctor" about a doctor who could have signed. If they cannot (profile off, right removed, no one has written it and they may not) the Admin way is open to them.

**The database keeps an admission with deposit money from being cancelled** (`ipd_admissions_guard_cancel`, "held" being `ipd_deposit_left`, so money applied to a final bill no longer counts). The API's own check stays and answers first. The trigger also refuses a cancel from a REPEATABLE READ or SERIALIZABLE transaction: its snapshot can miss a deposit committed while the update waited for the row (shown by a test). The application and a plain `psql` session use READ COMMITTED.
