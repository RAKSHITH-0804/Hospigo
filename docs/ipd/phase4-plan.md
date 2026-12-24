# IPD Phase 4 plan: deposits, charges, tally and discounts

Plan only. Nothing here is built. It is money, so it needs your review before any code.

## Open questions (answer these first)

1. **Who may add an "other charge"?** No existing permission code fits: there is `ipd.charges.read` but no write code. I recommend one new code, `ipd.charges.write` (Admin, Super Admin, Receptionist). I will not add it without your yes.
2. **Who may reverse a charge?** A reversal lowers the bill like a discount. I recommend Admin and Super Admin only (`ipd.discounts.approve`).
3. **A day with no bed** (waiting list): I recommend no room rent, but nursing and duty doctor charges still count.
4. **Self-pay, admitted and discharged the same day:** "discharge day free" gives zero days. I recommend charging one day.
5. **Tax on IPD charges:** none in Phase 4, or the hospital's tax setting? Room rent can be taxable above a limit. Please ask your accountant. I have assumed no tax.
6. **Nursing and duty doctor amounts have no history** today. I recommend dated rates, like room rates, so a late posting uses the amount of that day.
7. **Consultant visit fee:** I recommend a new dated IPD visit fee per doctor, separate from the OPD consultation fee. Where do procedure prices come from: the existing charge items, or a new IPD list?
8. **Posting:** I recommend on demand, with no midnight job (see "Daily charges"). Do you want a job anyway?
9. **Cancel after a refunded deposit:** your rule says "no deposit". I recommend that only net deposit money blocks a cancel (deposits minus refunds above zero). Otherwise a wrong admission with a fully refunded deposit can never be cancelled.
10. **The final bill:** I recommend that Phase 4 stops at the pending bill, and the final `bills` row (with its schema changes) is built with discharge. Say if you want it now.
11. **Pharmacy dues:** does the pharmacy's IPD customer field `ipd_ref` hold the IP number? If not, the information line cannot be matched.
12. **Cancel after daily charges:** your 3B rule says "no charge". Once one day is posted, a wrong admission could then never be cancelled. I recommend that system daily charges are reversed automatically inside the cancel, and that only deposits, discounts and hand-entered or tally charges block it.

**Assumption A** (change it if you disagree): only doctor-signed days of consultant visits and procedures go into the final bill.

## Decisions already made (not reopened)

Integer paise. Append-only; mistakes are corrected only by a reversal entry. Deposit optional, from every patient including insurance, with suggested amounts from IPD settings. No interim bills, only an alert at the settings amount. Insurance: days from 12:00 AM of the admission date to the discharge day, both counted. Self-pay: the discharge day is free. Nursing and duty doctor follow the same days. A visit fee only for visits the doctor signed. A bed change uses the new room's rate from the transfer day. Pharmacy is information only.

## Shape

- While the patient is in hospital, money lives in **charges** (what is owed) and **deposits** (what was paid). The "pending bill" is a view over them, not a row in `bills`. Today's bills are immutable and must equal their lines, so a bill that grows every day does not fit.
- Deposits **reuse** receipts, payments, refunds and the ledger, so they appear in the daily collection and the dashboard without a second money system.
- At discharge (later phase) one final bill is made from the net charges, and the deposit is applied to it.

## Tables and columns

All new tables: `tenant_id`, `branch_id`, forced RLS, the OPD grant pattern (SELECT and INSERT for `hospigo_app`, never UPDATE or DELETE), append-only triggers, nothing for HQ, composite keys to the admission.

| Table                   | Main columns                                                                                                                                                                                                                                                                                     | Rules                                                                                                                                                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ipd_charges`           | admission_id, entry_type (CHARGE, REVERSAL), kind, charge_date (hospital date), quantity, unit_price_paise, amount_paise, description_snapshot, source (DAILY, TALLY, MANUAL), bed_assignment_id, tally_entry_id, reverses_id, reversed_by_system, revision, reason, idempotency_key, created_by | amount = quantity x unit price, always positive; a reversal points at one charge and takes all of it; `reverses_id` unique; unique (admission, date, kind, revision) for DAILY CHARGE rows; one CHARGE per tally entry; unique (tenant, idempotency_key) |
| `ipd_discounts`         | admission_id, entry_type (DISCOUNT, REVERSAL), amount_paise, reason, reverses_id, approved_by, idempotency_key                                                                                                                                                                                   | total live discount never above the live charges (checked on reversals too, see "Reversals")                                                                                                                                                             |
| `ipd_tally_entries`     | admission_id, tally_date, doctor_profile_id, kind (VISIT, PROCEDURE), quantity, charge_item_id, reverses_id, idempotency_key                                                                                                                                                                     | a signed entry is corrected only by a reversal entry, which is signed again                                                                                                                                                                              |
| `ipd_tally_signatures`  | tally_entry_id (unique), signed_by, signed_at                                                                                                                                                                                                                                                    | a doctor signs only their own entries                                                                                                                                                                                                                    |
| `ipd_doctor_visit_fees` | doctor_profile_id, fee_paise, effective_from                                                                                                                                                                                                                                                     | dated, like room rates                                                                                                                                                                                                                                   |
| `ipd_daily_fee_rates`   | nursing_paise, duty_doctor_paise, effective_from                                                                                                                                                                                                                                                 | only if question 6 is yes                                                                                                                                                                                                                                |

Charge kinds: ROOM_RENT, NURSING, DUTY_DOCTOR, CONSULTANT_VISIT, PROCEDURE, OTHER. A **live** charge is a CHARGE with no reversal; every check and total uses live rows.

## Changes to the existing money tables

These are the risky part, because OPD and radiology use them.

| Table                  | Change                                                                                                                                                                                                               |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `receipts`, `payments` | `bill_id` becomes nullable; add `admission_id`; CHECK exactly one of the two                                                                                                                                         |
| `ledger_entries`       | the same, plus entry type DEPOSIT_APPLIED, which carries **both** `bill_id` and `admission_id` (the check is written per entry type) and the deposit `payment_id` it uses, so a later refund keeps the original mode |
| `refund_requests`      | `bill_id` and `visit_id` nullable; add `admission_id`; CHECK (bill and visit) or admission; an admission request is only of type REFUND                                                                              |
| `refunds`              | `bill_id` nullable; add `admission_id`; one of                                                                                                                                                                       |

**Links must be replaced, not only relaxed.** Today's composite foreign keys include `bill_id`, and PostgreSQL does not check a composite key when one of its columns is NULL. Without new keys a deposit could point at any receipt, or a refund at another patient's payment. So:

- each table gets `(tenant_id, admission_id, branch_id)` to the admission;
- and `(tenant_id, receipt_id, admission_id)` from payments to receipts, `(tenant_id, request_id, admission_id)` and `(tenant_id, payment_id, admission_id)` from refunds, with the matching unique indexes and Prisma relations.

**Trigger functions that change** (all of them; missing one makes every deposit or refund fail):

| Function                                           | Change for a deposit                                                                                                 |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `receipts_before_insert`, `payments_before_insert` | lock the admission instead of a bill; refuse a cancelled or discharged admission; keep the mode and reference checks |
| `payments_after_insert`, `refunds_after_insert`    | copy `admission_id` to the ledger row                                                                                |
| `ledger_entries_after_insert`                      | no bill to recalculate, except DEPOSIT_APPLIED, which counts as paid on its bill                                     |
| `refunds_before_insert`                            | admission branch: lock the admission; request and payment must be of it; limit = deposits - refunded - applied       |
| `refund_request_assert` and its callers            | admission branch: refundable = deposits - refunded - applied - open requests                                         |
| `refund_requests_guard_update`                     | freeze `admission_id`                                                                                                |

DEPOSIT_APPLIED must also count as paid in `payments_before_insert`, or the whole final bill could be collected a second time.

## Changes to the existing code (same step as the deposits)

- **OPD refunds must not see IPD requests.** The list, count, detail, approve and reject of `/opd/refund-requests` and the dashboard count take only `bill_id` requests. Today they would crash on a request with no bill, and an IPD refund could be approved with the OPD permission. Worse, a query by an empty `billId` would match every deposit of the hospital: the IPD path reads only by `admission_id`.
- **Daily collection** joins payments to bills with an inner join, so deposits would disappear from the totals and the ledger check would show "not matching". It becomes a left join with its own "IPD deposit" group (web labels, filter and CSV too). Deposits have no doctor or department.
- **Patient overview** reads money through the visit, so it leaves IPD money out. Show IPD deposits and refunds to people with IPD permission, or label its figure as OPD only.
- **Deposit receipt** needs its own print page: today's receipt is built from a visit and a bill.
- Every reader that assumes a bill has a visit is updated when `visit_id` becomes nullable (patient overview, radiology billing).

**Bills (with the final bill, see question 10):**

- `visit_id` nullable, add `admission_id`, CHECK exactly one; CHECK `bill_type = 'IPD'` exactly when `admission_id` is set.
- New bill type IPD; new `bill_lines.kind` values for the charge kinds; the line source check becomes "exactly one of charge item, doctor fee, IPD charge".
- `discount_paise` default 0; the total check and `bill_matches_lines` become subtotal + tax - discount. Existing bills keep 0.
- **`bills_guard_update` must freeze `admission_id` and `discount_paise`.**
- One final IPD bill per admission (partial unique index).

Enum values go in their own migration, as in 3B.

## Reversals

- Nothing is edited or deleted. A wrong hand-entered or tally charge gets a REVERSAL row with the same amount, a reason and the person. A right one is then added if needed.
- **A daily charge cannot be reversed by hand** (the next catch-up would post it again). A waiver is a discount.
- **A reversal that would leave the discounts above the charges** is refused until the discount is reversed. When the system itself reverses a day, it posts it and flags the account; no further money action or discharge until an Admin reverses the discount.
- A wrong deposit is not reversed in place: it is refunded through a request and an approval, in the original payment mode. The person who asked can never approve (this database rule already exists).
- A wrong discount gets a discount reversal.

## Daily charges

**On demand, not a job.** One function, "bring this admission up to date", safe to run any number of times.

- It works out, for each finished hospital day of the stay, what should be charged, compares that with what is live, and reverses and reposts only the differences. A live daily charge outside the stay (after a correction) is reversed and not reposted. Manual and tally charges are never touched.
- It runs from the pending bill refresh, a discount and discharge, and **inside** the transfer, time correction and cancel transactions. Never as a side effect of opening a page. Taking a deposit does not depend on it. Lists and the bill alert compute unposted days on read.
- Why not a 12:05 AM job: the codebase has no scheduler; a job would have to loop over every hospital; a server that is down at midnight needs this same catch-up anyway. A nightly job can call the function later without changing it.
- **Day D is posted only after D has ended.** So the discharge day is never posted early: at discharge it is added for insurance patients and not for self-pay. No reversal is needed for the free day, and changing the insurance flag before discharge needs none either.
- **Late entries:** a transfer recorded late, or a corrected admission time, changes what a past day should be; the next run fixes it with a reversal and a new charge. A time correction is refused if a tally or hand-entered charge would fall before the new date.
- **Room of a day:** the last bed assignment that covers any part of that day; on the discharge day, the bed held at discharge. A transfer on day D therefore charges the new room for D; a move at exactly 00:00 belongs to the new day. A waiting day (no bed) has no room rent. Only someone admitted straight into a bed, whose time was then corrected to earlier, gets the first room for the added days.
- **Rate:** the category rate effective on that day (the earliest rate for a day before it), stored on the charge. A later rate change never alters a posted day. A zero amount posts no row. The new dated fee tables start early enough to cover patients already admitted.
- **Time zone:** the hospital's zone from OPD settings, default Asia/Kolkata (what IPD uses today). The web uses the same.
- **Concurrency:** lock the admission row first, then insert; the unique index is the last line of defence.

## Tally

Nurses or doctors enter visits and procedures per day and doctor (`ipd.tally.write`). The doctor signs their own entries (`ipd.tally.sign`). Signing creates the charge. Unsigned entries are shown on the pending bill as "not signed, not counted" (Assumption A). One signature per entry; "Sign the day" signs all of that doctor's entries of a day.

## Bill alert

The amount is already in IPD settings; 0 means the alert is off. An admission is marked when net charges (posted plus unposted finished days, not today) reach it, on the bed board, the admissions list and the patient file. No message is sent, and no interim bill is made.

## Permission codes

| Action                                 | Code                                          |
| -------------------------------------- | --------------------------------------------- |
| See charges and the pending bill       | `ipd.charges.read`                            |
| Take a deposit and print its receipt   | `ipd.deposits.collect`                        |
| Ask for a refund / approve or reject   | `ipd.refunds.request` / `ipd.refunds.approve` |
| Give or reverse a discount             | `ipd.discounts.approve`                       |
| Enter tally / sign it                  | `ipd.tally.write` / `ipd.tally.sign`          |
| Fees and visit fees                    | `ipd.setup.write`                             |
| Add an other charge / reverse a charge | **question 1** / **question 2**               |

## Endpoints (all under `/ipd`)

- `GET admissions/:id/account`: days, charges, discounts, deposits, refunds, unsigned tally, balance.
- `POST admissions/:id/account/refresh`: bring the daily charges up to date.
- `POST admissions/:id/charges`, `POST charges/:id/reverse`.
- `POST admissions/:id/deposits`, `GET receipts/:id/print`.
- `POST admissions/:id/refund-requests`, `GET refund-requests`, `POST refund-requests/:id/approve` and `/reject`.
- `POST admissions/:id/discounts`, `POST discounts/:id/reverse`.
- `GET`, `POST admissions/:id/tally`, `POST tally/sign`, `POST tally/:id/reverse`.
- `PUT visit-fees/:doctorId`.

Every money POST carries an idempotency key. Audit lines carry the IP number and codes, never amounts, names or reasons.

## Screens

- Patient file: a "Money" section (days, charges by kind, deposits, discounts, balance, alert, pharmacy dues marked "information only").
- Deposit window with the suggested amounts, and the receipt print.
- Charge and discount windows, each with a reason and a clear reversal action.
- Tally grid per day, with Sign for doctors.
- Refund requests list with approve and reject.
- IPD setup: visit fees per doctor.

## Also needed

- The 3B cancel check changes as answered in questions 9 and 12, and looks at live rows, not at whether any row exists. A test already fails when a new table points at admissions.
- Daily collection, dashboard and OPD refunds: see "Changes to the existing code".

## Money review gate (read these before I build, then before you merge)

1. Your answers to the questions above.
2. The migration SQL, above all the changed checks and trigger functions on the shared tables.
3. The day-count function with its table of worked examples.
4. The "bring up to date" function.
5. The refund approval path.
6. The test results, with the OPD, radiology and pharmacy tests unchanged and passing.

## Tests

- **Day counting:** insured and self-pay; same day; 23:59 and 00:01 admissions; month and year ends; corrected admission time; insurance flag changed mid-stay.
- **Room rate:** transfer mid-stay; two transfers in one day; rate change mid-stay; day with no bed.
- **Posting:** run twice posts once; two runs at once; zero rate; day before the first rate; corrected time moved later; late transfer reverses and reposts; manual charges untouched.
- **Links and leaks:** a payment, refund or request cannot point at another admission or branch; the OPD refund list works with an IPD request open; the OPD approve route answers 404 for it.
- **Money rules:** no update or delete (also for the owner login); one reversal per charge; discount not above charges; refund not above what is left; requester cannot approve.
- **Concurrency:** two deposits with one key; two refund approvals; refund against deposit at the same moment; charge against cancel; discount against reversal.
- **Rounding and limits:** all values are integers, no division anywhere; sums in 64-bit; very large quantities refused. If tax is chosen (question 5), its rounding gets its own tests.
- **Isolation and roles:** other hospital and branch; HQ reads nothing; each action refused without its code.
- **Regression:** all existing OPD, radiology and pharmacy money tests, and the daily collection matches the ledger with a deposit in it.

## Order of small steps

1. **4a** Day-count and rate functions, pure, with the worked examples. No schema.
2. **4b** `ipd_charges`, posting, account view (read).
3. **4c** Other charges, reversals, discounts.
4. **4d** Shared money tables, deposits with receipts, the OPD refund filters and the daily collection change, all together. Highest risk: its own review.
5. **4e** Refund requests and approval.
6. **4f** Tally, signatures, visit fees.
7. **4g** Bill alert, pharmacy information line, reports.
8. Later, with discharge: final bill, `bills` changes, deposit applied.
