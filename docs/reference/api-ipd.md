# Inpatient (IPD) API

All under `/ipd`, hospital token, module IPD on for the active branch. Money is integer paise. Errors: `IPD_INVALID` {field, reason}, `IPD_CONFLICT` {reason}, `IPD_NOT_FOUND`.

## Setup and bed board

| Method and path                   | Permission        | What                                                        |
| --------------------------------- | ----------------- | ----------------------------------------------------------- |
| GET `/ipd/bed-board`              | `ipd.board.read`  | Wards in use with their beds                                |
| GET `/ipd/setup`                  | `ipd.setup.write` | Categories with rate history, wards, beds, amounts          |
| POST `/ipd/categories`            | `ipd.setup.write` | `{name, ratePaise}`                                         |
| PUT `/ipd/categories/:id`         | `ipd.setup.write` | `{name?, active?}`                                          |
| POST `/ipd/categories/:id/rates`  | `ipd.setup.write` | `{ratePaise, effectiveFrom}` (today or later)               |
| POST `/ipd/categories/:id/remove` | `ipd.setup.write` | No ward, never a patient                                    |
| POST `/ipd/wards`                 | `ipd.setup.write` | `{name, categoryId, gender, beds}`                          |
| POST `/ipd/wards/bulk`            | `ipd.setup.write` | `{prefix, from, to, categoryId, gender, beds}`; all or none |
| PUT `/ipd/wards/:id`              | `ipd.setup.write` | `{name?, categoryId?, gender?, active?}`                    |
| POST `/ipd/wards/:id/remove`      | `ipd.setup.write` | Never a patient                                             |
| POST `/ipd/wards/:id/beds`        | `ipd.setup.write` | `{count}`                                                   |
| PUT `/ipd/beds/:id`               | `ipd.setup.write` | `{active}`                                                  |
| POST `/ipd/beds/:id/remove`       | `ipd.setup.write` | Never a patient, not the last bed                           |
| PUT `/ipd/settings`               | `ipd.setup.write` | The five amounts                                            |

Tables: `ipd_room_categories`, `ipd_room_rates`, `ipd_wards`, `ipd_beds`, `ipd_settings` (forced RLS; no DELETE grant; no grant for HQ or patient logins). Postman: `postman/collections/hospigo-ipd-setup.postman_collection.json` (environment: `baseUrl`, `superadminPassword`, `staffPassword`).

## Admissions and beds

| Method and path                     | Permission                                                   | What                                                                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `/ipd/dashboard`                | `ipd.board.read`                                             | Beds in use, free, being cleaned, admitted today, waiting                                                                                             |
| GET `/ipd/doctors`                  | `ipd.admissions.read`                                        | Doctors of the branch                                                                                                                                 |
| GET `/ipd/admissions`               | `ipd.admissions.read`                                        | `status=in                                                                                                                                            | discharged | all`, `doctorId`, `categoryId`, `q`(name, IP number, ward or room),`page` |
| GET `/ipd/admissions/:id`           | `ipd.admissions.read`                                        | Patient file with bed history                                                                                                                         |
| GET `/ipd/admissions/:id/slip`      | `ipd.admissions.read`                                        | Same data, logged as a print                                                                                                                          |
| POST `/ipd/admissions`              | `ipd.admissions.create` (with `bedId` also `ipd.beds.allot`) | `{patientId, source, consultantId, reason, mlc, insured, idempotencyKey, bedId?, admittedAt?, referredBy?, insurerName?, policyNumber?, attender...}` |
| POST `/ipd/admissions/:id/bed`      | `ipd.beds.allot`                                             | `{bedId, at?}` for a waiting patient                                                                                                                  |
| POST `/ipd/admissions/:id/transfer` | `ipd.beds.allot`                                             | `{bedId, fromBedId, reason, at?}`; 409 `BED_CHANGED` when the patient is no longer in `fromBedId`                                                     |
| POST `/ipd/beds/:id/cleaned`        | `ipd.beds.allot`                                             | The bed is available again                                                                                                                            |

Tables: `ipd_admissions`, `ipd_bed_assignments` (partial unique indexes: one open row per bed and per admission), `ipd_beds.cleaning_since`. Web: `/app/ipd` (dashboard), `/app/ipd/beds`, `/app/ipd/admissions`, `/app/ipd/admissions/new`, `/app/ipd/admissions/:id`, `/print/ipd/admissions/:id/slip`. Postman: `hospigo-ipd-admissions.postman_collection.json` (also needs `patients.registry.write` for the receptionist, which the role has).

## Read-only fields of the screens

| Call                  | Permission                                  | What was added                                                                              |
| --------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `GET /ipd/dashboard`  | `ipd.board.read`                            | `admissionsByDay`: 7 `{date, count}`, oldest first; cancelled left out, corrected time used |
| `GET /ipd/admissions` | `ipd.admissions.read`                       | `insured` on each row, `insuredInHospital`, query `billing=insurance` or `selfpay`          |
| `GET /ipd/bed-board`  | `ipd.board.read`                            | `occupant.admittedAt` (the occupant is given only with `ipd.admissions.read`)               |
| `GET /ipd/room-rates` | `ipd.admissions.create` or `ipd.beds.allot` | `{items: [{categoryId, name, ratePaise}]}`: the rate in force today, null when none         |

Postman: `postman/collections/hospigo-ipd-screen-fields.postman_collection.json`.

## Asking to cancel, and what waits

| Call                                             | Permission              | Body and result                                                                                                     |
| ------------------------------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `POST /ipd/admissions/:id/cancellation-requests` | `ipd.admissions.create` | `{reason, idempotencyKey}`. 409 `HAS_DEPOSIT`, `HAS_DISCOUNT`, `HAS_CHARGES`, `CANCELLATION_ALREADY_ASKED`          |
| `GET /ipd/cancellation-requests`                 | `ipd.setup.write`       | Waiting (bed, daily charges with `ipd.charges.read`, unsigned tally entries, `mine`) and decided in the last 7 days |
| `POST /ipd/cancellation-requests/:id/approve`    | `ipd.setup.write`       | `{note?}`. Cancels, with the checks of the one-step cancel. 409 `OWN_REQUEST`, `ALREADY_DECIDED`                    |
| `POST /ipd/cancellation-requests/:id/reject`     | `ipd.setup.write`       | `{note}`                                                                                                            |
| `GET /ipd/waiting/cancellations`                 | `ipd.setup.write`       | `{count}` of the requests others made in this branch                                                                |

The patient file also gives `cancelRequests`, the latest first.

## Cancel and correct

| Call                                     | Permission              | Body and result                                                                                     |
| ---------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------- |
| `PUT /ipd/admissions/:id/details`        | `ipd.admissions.create` | `version` and all the detail fields of an admission. 409 `DETAILS_CHANGED`, 400 `NOTHING_TO_CHANGE` |
| `POST /ipd/admissions/:id/admitted-time` | `ipd.setup.write`       | `version`, `at`, `reason`. 400 `CORRECTION_TOO_EARLY`, `AFTER_FIRST_MOVE`, `AFTER_BED_GIVEN`        |
| `POST /ipd/admissions/:id/cancel`        | `ipd.setup.write`       | `reason`. Frees the bed to cleaning                                                                 |

A correction answers 409 `BED_NOT_FREE_THEN` when the earlier time would charge a bed another patient had, and 409 `DISCOUNT_ABOVE_CHARGES` when it would leave the discounts above the charges; a transfer dated back to a cheaper room answers the second one too. Nothing is saved.

A cancel is refused while the admission holds deposit money (409 `HAS_DEPOSIT`); the database refuses it too, for every login, and refuses a cancel written in a REPEATABLE READ or SERIALIZABLE transaction, whose older snapshot could miss a deposit (trigger `ipd_admissions_guard_cancel`, migration `20261230110000`).

Any change to a cancelled admission answers 409 `ADMISSION_CANCELLED`. The patient file also returns `recordedAdmittedAt`, `version`, `cancelled` and `changes`. `status=all` on the list includes cancelled admissions.

## Charges and discounts

All amounts are integer paise. Every money POST carries `idempotencyKey`; the same key with the same values answers what it made, with other values 409 `REQUEST_KEY_REUSED`.

| Call                                       | Permission              | Body and result                                                                      |
| ------------------------------------------ | ----------------------- | ------------------------------------------------------------------------------------ |
| `GET /ipd/admissions/:id/account`          | `ipd.charges.read`      | Charges, discounts, finished days not yet added (`pending`), balance. Writes nothing |
| `POST /ipd/admissions/:id/account/refresh` | `ipd.charges.write`     | Adds or corrects the daily charges; answers `{posted, reversed}`. Safe to repeat     |
| `POST /ipd/admissions/:id/charges`         | `ipd.charges.write`     | `description`, `quantity`, `unitPricePaise`, `date` (admission to today)             |
| `POST /ipd/charges/:id/reverse`            | `ipd.discounts.approve` | `reason`. Hand-entered charges only (409 `DAILY_CHARGE`, `ALREADY_REVERSED`)         |
| `POST /ipd/admissions/:id/discounts`       | `ipd.discounts.approve` | `amountPaise`, `reason`. 409 `DISCOUNT_ABOVE_CHARGES`                                |
| `POST /ipd/discounts/:id/reverse`          | `ipd.discounts.approve` | `reason`                                                                             |

Money on a cancelled admission answers 409 `ADMISSION_CANCELLED`, on a discharged one `ADMISSION_CLOSED`. A cancel answers 409 `HAS_DISCOUNT` or `HAS_CHARGES`; a time correction 400 `CHARGES_BEFORE_TIME`. Tables: `ipd_charges`, `ipd_discounts`, `ipd_daily_fee_rates` (append-only, forced RLS, SELECT and INSERT only). Code: `ipd-day-count.ts` (pure rules), `ipd-bring-up-to-date.ts` (posting). Postman: `postman/collections/hospigo-ipd-charges.postman_collection.json`.

## Deposits (4d)

A deposit is a receipt and one payment in the shared money tables, with `admission_id` instead of `bill_id`. Its ledger row, daily collection and receipt number series (RECEIPT) are the same as for OPD money.

| Call                                | Permission             | Body and result                                                                                                           |
| ----------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `GET /ipd/deposit-options`          | `ipd.deposits.collect` | `{modes: [{code, name, requiresReference}], suggestedPaise, suggestedSurgeryPaise}` (0 = none set)                        |
| `POST /ipd/admissions/:id/deposits` | `ipd.deposits.collect` | `amountPaise`, `paymentModeCode`, `referenceNo` (when the mode needs it), `idempotencyKey`; answers `{id, receiptNumber}` |
| `GET /ipd/receipts/:id/print`       | `ipd.deposits.collect` | What the receipt prints. A deposit receipt of the branch only                                                             |

- The account (`GET /ipd/admissions/:id/account`) also gives `depositPaise`, `refundedPaise`, `depositHeldPaise`, `toPayPaise` (balance less deposit held) and `deposits`.
- `GET /ipd/admissions` gives `depositPaise` on each row and `depositsHeldPaise` only to people with `ipd.charges.read`.
- Refused: 409 `ADMISSION_CANCELLED`, `ADMISSION_CLOSED`, `DISCOUNT_ABOVE_CHARGES`, `REQUEST_KEY_REUSED`, `NUMBER_SERIES_NOT_CONFIGURED`; 400 `PAYMENT_MODE_NOT_AVAILABLE`, `REFERENCE_REQUIRED`.
- A cancel answers 409 `HAS_DEPOSIT` while any deposit money is held.
- OPD: the refund request list, count, detail, approve and reject, and the dashboard's approvals count, take bill requests only. The daily collection has an `IPD_DEPOSIT` group in "by bill type" (and that filter where deposits exist). The patient overview gives `ipdDeposits` to people with `ipd.charges.read`.

Migrations: `20261229100000` (ledger entry type `DEPOSIT_APPLIED`), `20261229100100` (receipts, payments, ledger links), `20261229100200` (refund links), `20261229100300` and `20261229100400` (trigger rules). Postman: `postman/collections/hospigo-ipd-deposits.postman_collection.json`.

## Deposit refunds (4e)

| Call                                       | Permission            | Body and result                                                                                                                                      |
| ------------------------------------------ | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /ipd/admissions/:id/refund-requests` | `ipd.refunds.request` | `amountPaise`, `reason`, `idempotencyKey`; answers `{id}`                                                                                            |
| `GET /ipd/refund-requests`                 | `ipd.refunds.approve` | `{counts, waiting, decided}`; each waiting row has `lines` (amount by payment mode it would go back in) and `mine`; `decided` covers the last 7 days |
| `POST /ipd/refund-requests/:id/approve`    | `ipd.refunds.approve` | `lines` (`[{modeCode, amountPaise}]`, as shown), `references` (by mode code, where the mode needs one), `note`                                       |
| `POST /ipd/refund-requests/:id/reject`     | `ipd.refunds.approve` | `note`                                                                                                                                               |

- The limit is deposits less refunds less open requests (409 `REFUND_ABOVE_REFUNDABLE` with `refundablePaise`, `pendingPaise`).
- The person who asked can never decide (409 `OWN_REQUEST`; the database refuses it too). A decided request answers 409 `ALREADY_DECIDED`, except the same person repeating the same decision.
- The approvals list gives at most 100 waiting (`counts.waiting` is the true number) and the latest 100 decided (`moreDecided: true` when there are more).
- Money goes back from the latest deposit first, each part in that payment's mode. If that split differs from the `lines` sent, nothing happens: 409 `REFUND_PLAN_CHANGED`.
- Voucher numbers come from the REFUND series. A refund is allowed after discharge, never on a cancelled admission.
- The account also gives `refundablePaise`, `refunds` and `refundRequests`.

Postman: `postman/collections/hospigo-ipd-refunds.postman_collection.json`.

## Billing tally and visit fees (4f)

| Call                             | Permission                                                | Body and result                                                                                               |
| -------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `GET /ipd/setup`                 | `ipd.setup.write`                                         | also `visitFees`: each doctor of the branch with the fee in force and the next one                            |
| `PUT /ipd/visit-fees/:doctorId`  | `ipd.setup.write`                                         | `feePaise` (1 or more), `effectiveFrom` (today or later)                                                      |
| `GET /ipd/procedures`            | `ipd.tally.write`                                         | priced test items; `pricePaise` only with `ipd.charges.read`                                                  |
| `GET /ipd/admissions/:id/tally`  | `ipd.tally.write`, `ipd.tally.sign` or `ipd.charges.read` | entries with their state and `canSign`; `amountPaise` only with `ipd.charges.read`                            |
| `POST /ipd/admissions/:id/tally` | `ipd.tally.write`                                         | `date`, `kind` (`VISIT` or `PROCEDURE`), `doctorId`, `quantity`, `chargeItemId` (procedure), `idempotencyKey` |
| `POST /ipd/tally/:id/reverse`    | `ipd.tally.write`                                         | `reason`, `idempotencyKey`                                                                                    |
| `POST /ipd/tally/:id/take-back`  | `ipd.discounts.approve`                                   | `:id` is a signed entry. `reason`, `idempotencyKey`; the charge comes off now, without the doctor             |
| `POST /ipd/tally/sign`           | `ipd.tally.sign`                                          | `entryIds` (1 to 500); all or none; answers `{signed}`                                                        |
| `GET /ipd/tally/unsigned`        | `ipd.tally.sign`                                          | the caller's own entries that can be signed, by admission and day; at most 500 entries, then `more: true`     |

- Only the doctor of an entry signs it (409 `NOT_YOUR_ENTRY`, `NO_DOCTOR_PROFILE`); the database refuses anything else, apart from the marked signature of a take back without the doctor (below). A signature creates the charge (`source = TALLY`); the database refuses a tally charge without one.
- A visit is charged at the doctor's IPD visit fee of that day, a procedure at the item's price of that day. Without one: 409 `NO_VISIT_FEE`, `NO_PROCEDURE_PRICE`.
- A take back is a reversal entry: an unsigned entry is then withdrawn; a signed one stays charged until the reversal is signed. A tally charge cannot be reversed by hand (409 `TALLY_CHARGE`).
- The database also refuses a signature without its charge (or a signed take back without its reversal) at commit, any tally entry, signature or tally charge on a discharged admission, and these writes in a REPEATABLE READ or SERIALIZABLE transaction (migration `20261231130200`).
- When the doctor cannot sign, a holder of `ipd.discounts.approve` takes a signed entry off (`take-back`). The take back is its own reversal entry (the one already written, or a new one); the signature on it is marked `by_admin` and holds that person's own reason. Refused: 409 `OWN_ENTRY` (the caller is the entry's doctor and can finish their own way: they may sign, and the take back is written or theirs to write), `NOT_SIGNED`, `NOT_REVERSIBLE`, `ALREADY_REVERSED`, `DISCOUNT_ABOVE_CHARGES`, `ADMISSION_CLOSED`, `REQUEST_KEY_REUSED`. The log gets `IPD_TALLY_ADMIN_REVERSE` with the IP number. The tally view gives `canTakeBack` to such a holder, and `signed.byAdmin` with `signed.reason` on the reversal entry of one taken off this way.
- The account also gives `unsigned` (not counted in the balance). A time correction that would leave an unsigned entry, still signable, before the admission is refused with 400 `TALLY_BEFORE_TIME`.

Tables `ipd_doctor_visit_fees`, `ipd_tally_entries`, `ipd_tally_signatures` (append-only, forced RLS, SELECT and INSERT only). Migrations `20261229110000`, `20261229110100`, `20261229110200`, `20261230100000`. Postman: `postman/collections/hospigo-ipd-tally.postman_collection.json`.

## Bill alert and dashboard figures (4g)

No new call and no migration: four reads answer a few more fields.

| Call                              | New fields                                                                          | Who receives them                                              |
| --------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `GET /ipd/admissions/:id/account` | `billAlertPaise` (the branch's amount, 0 is off), `billAlert`                       | `ipd.charges.read` (the whole call)                            |
| `GET /ipd/admissions`             | `items[].billAlert` for patients in the hospital                                    | `ipd.charges.read`                                             |
| `GET /ipd/bed-board`              | `occupant.billAlert` and `waiting[].billAlert`                                      | `ipd.charges.read` (and `ipd.admissions.read`, like the names) |
| `GET /ipd/dashboard`              | `money {depositsPaise, refundsPaise, discountsPaise}` since the hospital's midnight | `ipd.charges.read`                                             |
| `GET /ipd/dashboard`              | `refundsToApprove`                                                                  | `ipd.refunds.approve`                                          |
| `GET /ipd/dashboard`              | `tallyDaysToSign`, `tallyDaysMine`                                                  | `ipd.tally.write` or `ipd.tally.sign`                          |

- The alert is reached when the net charges (charges added, plus finished days not yet added, less discounts) are at least the branch amount. Today's room rent and daily fees are not counted yet; other charges and signed visits dated today are. It only marks; nothing is sent and no bill is made.
- A field that is not for the caller is absent, not false or zero.
- `tallyDaysToSign` counts patient and day pairs of each doctor. For a signing doctor (`ipd.tally.sign` and an active doctor profile) it counts their own days and `tallyDaysMine` is true; for others it is the branch's.

Postman: `postman/collections/hospigo-ipd-alerts.postman_collection.json`.
