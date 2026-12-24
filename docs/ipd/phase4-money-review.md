# IPD Phase 4: money review (4d to 4g)

For Rakshith's review before merging. Not committed. Plan: `phase4-plan.md`.

## Verdict

**Ready for your review, not for merging unread.** No money defect is left that the reviews or tests could show. Read sections 2 to 5 (they change tables OPD and radiology use), section 9 (the two fixes after your answers), and decide the one point still marked **your decision** in section 8.

**Merge the four branches together.** The fixes from the last review of 4d, 4e and 4f are on `feature/ipd-p4g-alerts` only, and the final test counts apply to its tip, not to the earlier branches alone.

Branches, stacked and not pushed: `feature/ipd-p4d-deposits` (from `feature/ipd-ui-match`), `feature/ipd-p4e-refunds`, `feature/ipd-p4f-tally`, `feature/ipd-p4g-alerts`.

**Your dev database does not have the new migrations yet.** Before you open the Inpatient screens on these branches run:

```powershell
npm run prisma:migrate -w @hospigo/api
```

## 1. Migration SQL (all under `apps/api/prisma/migrations/`)

| File (`/migration.sql`)                     | What it does                                                                                                |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `20261229100000_ipd_deposit_applied_entry`  | New ledger entry type `DEPOSIT_APPLIED` (alone, as an enum value must be). Nothing writes it yet            |
| `20261229100100_ipd_money_admission_links`  | **Shared tables:** receipts, payments, ledger entries can belong to an admission                            |
| `20261229100200_ipd_refund_admission_links` | **Shared tables:** refund requests and refunds can belong to an admission                                   |
| `20261229100300_ipd_deposit_money_rules`    | **Shared triggers:** receipts, payments, ledger                                                             |
| `20261229100400_ipd_refund_money_rules`     | **Shared triggers:** refund requests and refunds; new `ipd_deposit_left`, `refund_request_assert_admission` |
| `20261229110000_ipd_visit_fees`             | New table: dated visit fee for each doctor                                                                  |
| `20261229110100_ipd_tally`                  | New tables: tally entries and signatures, with their guards                                                 |
| `20261229110200_ipd_tally_charges`          | A tally charge must belong to a signed entry                                                                |

New tables have forced RLS and SELECT and INSERT only for `hospigo_app`; `hospigo_hq` gets nothing. No new role, no new grant outside that pattern, no new permission code.

## 2. What changed on the shared tables

### Columns, checks, indexes and links

| Table                        | Before                                 | After                                                                                                                                                      |
| ---------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| receipts, payments           | every row had a bill                   | `bill_id` may be empty; new `admission_id`; a check requires **exactly one** of the two                                                                    |
| ledger_entries               | every row had a bill                   | per entry type: `PAYMENT` and `REFUND` need exactly one of bill or admission; `DEPOSIT_APPLIED` needs both; every other type needs a bill and no admission |
| ledger_entries, payment link | `payment_id` set exactly for `PAYMENT` | also for `DEPOSIT_APPLIED`                                                                                                                                 |
| ledger_entries, unique       | one row for each payment               | one `PAYMENT` row for each payment; one `DEPOSIT_APPLIED` row for each payment and bill                                                                    |
| refund_requests              | bill and visit required                | either bill and visit, or an admission (and then the type must be `REFUND`)                                                                                |
| refunds                      | every row had a bill                   | exactly one of bill or admission                                                                                                                           |
| all five                     | links by bill                          | new links by admission, with branch; payment to receipt, ledger row to payment, refund to request and refund to payment must be of the **same admission**  |

The extra links matter because PostgreSQL does not check a link when one of its columns is empty: without them a deposit could point at any receipt.

### Trigger functions

| Function                        | Before                                                | After                                                                                                                                                                                                                                                                       |
| ------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `receipts_before_insert`        | locked the bill                                       | for an admission: locks the admission, refuses another branch and a cancelled or discharged admission, stamps the time itself. For a bill: unchanged                                                                                                                        |
| `payments_before_insert`        | bill checks, mode and reference checks                | admission branch as above (also stamps `paid_at`); bill checks unchanged; mode and reference checks now run for both                                                                                                                                                        |
| `payments_after_insert`         | copied the bill to the ledger                         | also copies `admission_id`                                                                                                                                                                                                                                                  |
| `ledger_entries_after_insert`   | recalculated the bill's paid and refunded             | does nothing for a row with no bill; "paid" now counts `PAYMENT` and `DEPOSIT_APPLIED`                                                                                                                                                                                      |
| `refund_requests_before_insert` | checked the bill                                      | admission requests go to `refund_request_assert_admission`; bill requests unchanged                                                                                                                                                                                         |
| `refund_requests_guard_update`  | froze the request, one decision, not by the requester | also freezes `admission_id`; on approval checks the admission or the bill. The requester still can never decide                                                                                                                                                             |
| `refunds_before_insert`         | bill lock and bill limits                             | admission branch: locks the admission, stamps the time; request and payment must be of that admission; a payment can return what was paid less refunded **less applied**; the total can not be more than the deposits left. Bill limits and the consultation rule unchanged |
| `refunds_after_insert`          | copied the bill to the ledger                         | also copies `admission_id`                                                                                                                                                                                                                                                  |

New: `ipd_deposit_left(tenant, admission)` = deposits less refunds less applied (not callable by the app role on its own), and `refund_request_assert_admission`: the amount must be within what is left and, **when a request is made**, also within what is left after other open requests (not checked again at approval).

Deposit receipts take numbers from the hospital's existing `RECEIPT` series, so OPD receipt numbers are no longer consecutive on their own.

Unchanged and checked as harmless for a row with no bill: `receipt_matches_payments`, `refund_request_matches_refunds`, `radiology_refuse_refund_after_scan`, `refund_completes_voids_registration_fee`, and every update and delete refusal.

### Existing code that reads these tables

- OPD refunds (list, count, detail, approve, reject) and the dashboard count take only requests with a bill, so an inpatient request is 404 there.
- Daily collection joins bills with a left join, with its own "IPD deposit" group. Web labels, filter and Excel updated. **It shows deposit money to anyone with `opd.reports.read`; no IPD permission is needed.**
- Patient overview shows IPD deposits only to `ipd.charges.read`.

## 3. Refund approval, step by step (`apps/api/src/modules/ipd/ipd-refunds.service.ts`, `approve`)

1. Needs `ipd.refunds.approve`. The body names the split the approver saw: `lines: [{modeCode, amountPaise}]`, and references.
2. Reads the request of this hospital and branch with an admission (a bill request is 404), locks the admission row, reads the request again.
3. Already approved by the same person: same answer (a second press). Decided otherwise: `ALREADY_DECIDED`.
4. The requester is refused: `OWN_REQUEST` (the database refuses it too).
5. Discounts must still be covered by the charges.
6. Works out which deposits the money comes from (**latest deposit first**, each part in that payment's own mode) from payments less what each already returned. Not enough left: `REFUND_ABOVE_REFUNDABLE`.
7. If that split by mode is not the one shown: `REFUND_PLAN_CHANGED`, nothing is written.
8. A reference for a mode not in the plan is refused; a mode that needs one must have it.
9. Takes the refund number from the hospital's series; moves the request from `REQUESTED` to `APPROVED` (one row only).
10. Writes one refund row for each payment used. The database checks each again (section 2) and writes the ledger row.
11. One audit line with the IP number. All in one transaction.

## 4. "Bring up to date" and day counting

Not changed in behaviour since 4a to 4c. 4g split one function and remembers midnights. Files are in `apps/api/src/modules/ipd/`.

- `ipd-day-count.ts`: `countedDays` (which days), `bedOfDay` (which room), `dueLines` (what each day should carry). Pure. 4g: the start of a local day is remembered in memory (date and zone to instant; cleared at 5,000 entries), because the bed board works through every day of every stay.
- `ipd-bring-up-to-date.ts`: `bringUpToDate` locks the admission, computes what is due (`loadBranchRates` then `dueFrom`, together `dueNow`), compares with the live daily charges (`differences`), writes reversals and new revisions, one audit line with counts.
- Runs from: account refresh, giving a discount, admission changes (transfer, time correction and the like). `reverseDailyCharges` runs inside a cancel.
- Read only uses of the same sums: the account view (`dueNow` and `differences`) and the bill alert (`ipd-alert.ts`: `dueFrom` and `differences`, rates read once).

## 5. Tally signing (`apps/api/src/modules/ipd/ipd-tally.service.ts`, `sign`)

1. Needs `ipd.tally.sign`, and the caller must have an active doctor profile (`NO_DOCTOR_PROFILE`).
2. All named entries must be of this hospital and branch (else 404) and all the caller's own (`NOT_YOUR_ENTRY`). At most 500 in one call.
3. Locks the admissions in one fixed order, then reads the entries, their reversals and signatures again. Every admission with something to sign must be open: a discharged or cancelled one is refused and nothing in that call is signed, so days still unsigned at discharge can not be charged.
4. An already signed entry is skipped (a second press signs nothing). A withdrawn entry is refused; a take back whose original is not signed is refused.
5. Price of that day: visit fee of the doctor, or the price of the test item. None or zero: refused.
6. New charges first, then take backs; discounts must be covered before and after.
7. Each signature is written, then its charge (`source = TALLY`) or the reversal of its charge. The database refuses a signature by anyone but that doctor's user, and a tally charge without a signed entry of the same date, quantity and kind.

## 6. Test results

Final, on the tip of `feature/ipd-p4g-alerts`:

| Check                                         | Result                                                                |
| --------------------------------------------- | --------------------------------------------------------------------- |
| API tests (whole suite)                       | 199 suites, 2546 tests, all pass                                      |
| Web tests (whole suite)                       | 287 suites, 2915 tests, all pass                                      |
| Type check (API, web), lint, Prettier         | clean                                                                 |
| Web production build (into a separate folder) | passes                                                                |
| Nine IPD Postman collections                  | all pass (my own runner, not Postman or newman, on the test database) |

Earlier full API runs, each before that step's review fixes: 4d 196 suites / 2512, 4e 197 / 2524, 4f 198 / 2535. Under load one older test (`patients/uhid.db-level.spec.ts`, 50 registrations at once) once timed out waiting for a connection; it passed alone and in both later full runs.

### Existing tests touched

Two expectations changed, both because the behaviour changed on purpose:

- Web `lib/ipd/routes.spec.ts`: the deposit call was expected to be refused; it exists since 4d and is now expected to be allowed.
- `postman/collections/hospigo-ipd-admissions.postman_collection.json`: the nurse's dashboard now also has `tallyDaysToSign` and `tallyDaysMine`; the check stays exact, so it still shows that a nurse gets no money.

Everything else added tests or sample data to existing files: `database/rls.tenant-hq.security.spec.ts` (rows for the three new tables), `ipd-admissions.endpoints.spec.ts` (the tables that point at an admission), `ipd-account.endpoints.spec.ts` (discount against reversal), `opd-reports/report-xlsx.spec.ts` (the IPD deposit row), and web `money-section`, `admission-screens`, `ipd-screens`, `patient-overview`, `data-table` specs.

**No OPD, radiology or pharmacy money test was changed.**

## 7. Decisions the plan did not state

Money and database:

- All shared table and trigger changes, the refund ones included, are in 4d; 4e adds only the API and screens.
- `ledger_entries` had two rules the plan did not list that would have blocked `DEPOSIT_APPLIED`: "one row per payment" became "one PAYMENT row per payment" plus one applied row per payment and bill, and `DEPOSIT_APPLIED` may carry a payment.
- The Prisma child relations now join on two columns; the three-column links stay in SQL.
- A deposit is one amount in one mode and does not post daily charges. A deposit on a discharged admission is refused; a refund is not.
- Deposit money still held blocks a cancel (`HAS_DEPOSIT`). Unsigned tally entries do not (a signed one blocks through its charge).
- "Deposit held" is deposits less refunds; the words say "To pay so far".
- Deposit receipts, payments, refunds and their ledger rows are stamped by the database. Charges, discounts, refund requests and decisions, and tally rows carry the application's time.
- The approver sends the split they were shown, and approval is refused if it changed.
- A refund comes out of the latest deposit first, each part in that deposit's mode. One reference number for each mode.
- Approve, decline and sign take no idempotency key (the plan says every money POST does): a repeat is made safe by state.

Tally and visit fees:

- Procedures are the existing priced test items (kind INVESTIGATION).
- Signing names the entries shown, and is all or nothing. A take back is signed by its own button, never by "Sign all", and cannot be declined.
- Amounts in the tally are hidden from anyone without `ipd.charges.read`: a nurse, and also the ready-made **Doctor, who signs without seeing the amount** (the design shows it).
- The visit fee is set on IPD setup, per doctor and dated (the design says the Staff page); zero is refused; a future first fee is not charged early.
- The doctor's list is its own "Billing tally" tab; no "My IPD patients", no pen signature box, no separate price list card.
- The ready-made Doctor keeps `ipd.tally.sign` without `ipd.tally.write`.

Screens, alert and reports:

- The approvals list is for `ipd.refunds.approve` only. Words are "Decline" and "Declined". No discount requests, no bill column.
- The receipt shows the attender (there is no payer field), has no "adjusted in the final bill" line and no duplicate mark.
- The alert uses the same sum as the account screen and is worked out on each read. The mark is also shown for patients waiting for a bed.
- "Money today" is inpatient money only, since the hospital's midnight.
- "Tally days to sign" counts your own days if you are a signing doctor, else the branch's.
- The only report change is the daily collection (4d). The pharmacy line is left out (question 11).
- Lists that show only a part say so. A deposit with no clear answer is called "not known", never "not saved". Amounts keep their column name on a phone.

## 8. Risks left

1. Closed (section 9): an Admin can now take a signed charge back when its doctor cannot.
2. Closed (section 9): the database now refuses to cancel an admission that holds deposit money.
3. **Your decision:** the ready-made Doctor has no dashboard row for tally days (no `ipd.board.read`); they use the Billing tally tab. No role was changed.
4. `DEPOSIT_APPLIED` is allowed and already counts as paid on its bill, but nothing writes it. The final bill step must also subtract applied deposits in the API's held, refundable and refund-split sums, decide how a bill paid from a deposit is refunded, and test that it cannot be collected twice.
5. A custom role with the deposit right but without `ipd.charges.read` can take a deposit but sees no history and cannot reprint a receipt. One with only the refund-request right has no button to ask with.
6. The daily collection needs the OPD module: a branch with IPD on and OPD off sees its deposits only on the Inpatient screens.
7. Deposits now show in the main dashboard's collections. Its "all branches" view has an older weakness: someone who may read bills on one branch but visits on several gets money counted over the visit branches (`dashboard.service.ts`, `summary`). Worth a separate fix.
8. No printed refund voucher; no count badge or bell for waiting refunds or unsigned days.
9. Procedures must exist as priced test items.
10. The bed board and admissions list work out the alert on every read. Not load tested with hundreds of long stays.
11. The admissions page also asks for the dashboard figures it does not show.
12. The Postman collections have not been run on your dev database.
13. The "By doctor" table of the collection report is cut off at the right on a 1440 px screen. It was so before; not changed.
14. Left out on purpose: final bill, discharge, claims, sheets, orders, the pharmacy information line.

## 9. After your answers: the two fixes (branch `feature/ipd-p4h-fixes`, from 4g)

Migrations: `20261230100000_ipd_tally_admin_take_back` and `20261230110000_ipd_cancel_deposit_guard`. No OPD or radiology table or function changed.

| What                                                     | Before                             | After                                                                                                                                    |
| -------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `ipd_tally_signatures`                                   | tally entry, signer, time          | also `by_admin`, `reason`, `idempotency_key`; check `ipd_tally_signatures_admin_chk` (all three together or none)                        |
| `ipd_tally_signatures_guard_insert`                      | only the doctor of the entry signs | the same, or a `by_admin` signature on a take back only                                                                                  |
| `ipd_admissions_guard_cancel` (new, on `ipd_admissions`) | only the API refused the cancel    | refuses `CANCELLED` while `ipd_deposit_left` is above zero, for every login; refuses a cancel written in REPEATABLE READ or SERIALIZABLE |

**Take back without the doctor** (`IpdTallyService.takeBackWithoutDoctor`): `ipd.discounts.approve`; finds the entry by hospital and branch; locks the admission; refuses a reversal entry, one already taken back, one not signed, the entry's own doctor when they can finish alone, a closed admission, and a result where discounts would exceed charges; uses the written reversal entry or writes one; adds the marked signature; adds the reversal charge; writes `IPD_TALLY_ADMIN_REVERSE` with the IP number. One transaction, all or nothing.

**Judgement you should know about:** the app does not try to detect that a doctor "cannot" sign. Anyone who may approve discounts can do this with a reason, except the entry's own doctor while they can do it alone.

**Results on the final code:** API 199 suites, 2559 tests; web 287 suites, 2917 tests; lint, types, Prettier and the web build clean; the nine IPD Postman collections 0 failed checks on the test database (my own runner). No existing test was changed or weakened; the web route test gained one line.

**Found by the review of this step and fixed:** a REPEATABLE READ cancel could pass a hand-written deposit (shown by a test, then closed); an owner-doctor could be recorded as bypassing themselves; a doctor who may sign but not write was offered neither way; no test covered when the button is hidden; two API doc lines were wrong.

What to click to check it yourself: `docs/guides/manual-test-ipd-money.md`.
