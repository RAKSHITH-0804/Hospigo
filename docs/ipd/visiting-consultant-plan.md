# Plan: outside consultant, changing a visit fee, changing the billing type

24 December 2026. **Plan only: nothing is built, no migration is written.** Read "Answer these first", then say
"approved" or what to change.

## Answer these first

1. **List of outside doctors:** one for the whole hospital (recommended; each branch sets its own fee) or one per
   branch?
2. **Billing type:** use the existing code `ipd.insurance.manage` (recommended)? May Edit details still correct the
   insurer and card number without a reason?
3. **Changing one visit's amount:** `ipd.discounts.approve` (recommended) or `ipd.setup.write`?
4. **After a visit is signed,** may the Admin change the amount, up or down, by reversing and posting again
   (recommended), with no second signature?
5. **Whose visits can be repriced:** outside doctors' only (assumed) or staff doctors' too?
6. **The monthly payment to the doctor** is outside this system. Does it follow the changed amount? Do you need a
   monthly list of signed visits per outside doctor? (not planned unless you say so)
7. **A new ready-made role "Visiting doctor"** holding only `ipd.tally.sign`, and **only the Super Admin links a login**
   to an outside doctor: agreed?
8. **His login sees only his own patients and his own tally lines** (recommended). Agreed?
9. **Who discharges and signs the ward sheets** for an outside consultant's patient, once those are built?
   (suggested: a staff doctor or an Admin)

## How it works today

| Fact                                                                                                                                                                                                         | Why it matters                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| A doctor is a row in `doctor_profiles`, which **must** belong to a user; a user **must** have a unique email.                                                                                                | A doctor without a login cannot exist today.              |
| `ipd_admissions.consultant_id`, `ipd_tally_entries.doctor_profile_id` and `ipd_doctor_visit_fees.doctor_profile_id` are all required and point at `doctor_profiles`.                                         | All three must be able to point at an outside doctor.     |
| IPD offers only doctors who are an active user with that branch. The signature guard requires `signed_by` to be that doctor's user; an Admin can sign a take back only, never a visit.                       | "Only he signs" is already a database rule.               |
| The fee is picked at signing from the dated list. No database rule ties the charge to it. One charge per tally line, ever (`ipd_charges_tally_key`).                                                         | A new price before signing is easy; after signing is not. |
| A tally charge can be **reversed only when a signed take-back line exists**. Every charge already has `revision` 1, and each tally charge uses the unique key `tally#<line>`.                                | A price change needs both rules changed, with care.       |
| The billing type can **already** be changed after admission (Edit details, `ipd.admissions.create`), with history and audit but **no reason**.                                                               | (d) is mainly the reason and the right door.              |
| **No posted charge depends on the billing type.** The discharge day is added only at discharge, which is not built, and no rate differs by type.                                                             | Changing the type posts and reverses nothing today.       |
| `ipd.insurance.manage` ("Record the insurer and the amounts of an admission") is held by the Receptionist role, Admin and Super Admin, and nothing checks it yet.                                            | It fits (d) without a new code.                           |
| `GET /ipd/admissions/:id/tally` accepts `ipd.tally.sign` alone and returns every doctor's lines for any admission of the branch.                                                                             | Too wide for an outside doctor.                           |
| Code also tells doctors apart by the staff id alone: the fee lookup, the dashboard count, the tally rows on screen, the repeat check when a line is written, and who the caller is when listing and signing. | A shared "name" helper is not enough.                     |

## (a) Outside doctor as admitting consultant

|               | **A. A staff record that cannot sign in**                             | **B. A separate IPD list (recommended)**                                                  |
| ------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| How           | A `users` row plus a `doctor_profiles` row marked "visiting".         | New table `ipd_visiting_doctors`; IPD rows point at a staff doctor **or** an outside one. |
| Email         | A made-up email, or a change to the shared `users` table and sign-in. | None until he gets a login.                                                               |
| Other modules | He appears in OPD, radiology and staff lists unless each filters him. | He cannot appear outside IPD.                                                             |
| Work          | Small in IPD, wide and risky everywhere else.                         | A second doctor column on three IPD tables, one guard rewritten, one "which doctor" key.  |

**B** keeps the change inside Inpatient and leaves users, sign-in and OPD untouched.

**On New admission and Edit details**

- The Consultant list shows staff doctors, saved outside doctors as **"Name (visiting)"**, then **Outside doctor…**:
  name (required), phone (required), registration number (optional).
- He is saved **in the same transaction as the admission**, so a retry cannot save him twice.
- The phone is stored in one form (digits only) and is unique among active records. A repeat is refused with its own
  message and the existing doctor is offered (today any such clash in admit would be reported as "bed taken").
- **Referred by (outside)** filled and no consultant chosen: show "Make _name_ the consultant". It opens the Outside
  doctor boxes with the name filled in; the phone is still asked. "Referred by" stays as typed.
- The name with "(visiting)" must show in: the admissions list **and its Doctor filter**, patient file, history of
  changes, slip, tally and the charge line's description.

## (b) Only he signs; no login

- A nurse writes his visits in the tally as for any doctor.
- **He can sign** in a branch when his record and linked login are active, and the login has that branch and
  `ipd.tally.sign`. The database guard also compares `signed_by` with the linked login.
- **If he cannot sign** (no login, switched off, or not given this branch), the admission still works, the lines stay
  "waiting" and stay out of the bill. No one can sign for him. Say so in words: when he is chosen as consultant, when a
  visit is written for him, on the patient's tally and charges, and on the dashboard (counted apart from days a doctor
  can still sign).
- A login given later signs the old lines while the admission is open, at the fee dated for each day.

**Giving a login**

1. Once per hospital, the Super Admin creates the role from the ready-made "Visiting doctor" (an Admin cannot make
   roles). It holds only `ipd.tally.sign`: no OPD, no patient history, no doctor profile.
2. Administration → Staff: name, email, **every branch he visits**, that role.
3. IPD setup → the doctor's row → **Link login**.

**Linking is guarded**, because it hands someone the right to create charges:

- Super Admin only (`ipd.setup.write` with `role.write`).
- The login's **only** role is "Visiting doctor", checked again at every signature. Every Admin holds `ipd.tally.sign`,
  so the code alone proves nothing.
- One login to one doctor (database unique).
- Unlink or relink only by the Super Admin, with a reason, kept in a history table. Past signatures keep their signer.
- Creating, editing, switching off and linking each write an audit row. Editing a shared record needs
  `ipd.setup.write` in every branch.

**What his login sees:** a login linked to an outside doctor gets only admissions where he is consultant or has a line,
and only his own lines. Nothing changes for staff.

## (c) The visit fee

**Default fee:** the IPD setup visit-fee list also shows outside doctors, dated and per branch (`ipd.setup.write`).
With no fee, signing is refused as today, so the list says "fee not set".

|                | **Option 1: override row, then reverse and post again (recommended)**                            | **Option 2: override before signing only**                                     |
| -------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Before signing | An override row; the signature posts the override price.                                         | The same.                                                                      |
| After signing  | One transaction: override row, **reversal** of the live charge, **new charge** at the new price. | Admin takes the visit off (exists), nurse writes it again, doctor signs again. |
| Database       | New migration that changes both halves of the tally-charge guard and its index.                  | No change to any charge rule.                                                  |
| Weakness       | Touches money guards.                                                                            | Needs the outside doctor to sign twice; two lines for one visit.               |

Both keep the append-only rules: nothing is edited or deleted; a reversal takes a whole charge and the new amount is a
new row. The amount can go up or down, never to zero (to waive, take the visit off).

**Option 1 in detail**

- `ipd_visit_fee_overrides` (append-only): admission, tally line, **previous price**, new price, reason, the charge it
  replaces (empty if not signed), request key, who, when. The newest one wins. A guard on this table: the line is a
  visit (not a procedure, not a take-back), and a named charge is that line's live charge.
- Refused when: the line is taken back; the admission is cancelled or discharged; the price is unchanged; or the
  charges would fall below the discounts already given.
- Guard, new charge: the line has no live charge and `revision` is the last one plus 1. Revision 1 follows today's
  rules. **Above 1** it needs the newest override naming the earlier charge at this price, and no signed take back.
- Guard, reversal: also allowed when an override names exactly that charge.
- A check at commit time (deferred trigger): an override that names a charge must leave a replacement charge. An
  override alone can never strip a signed visit off the bill.
- The "one charge per line" index becomes one per line **and revision**. Request keys: `fee#<override>` for the
  reversal, `tally#<line>#<revision>` for the new charge.
- A later take back reverses the live charge, and the amount shown counts live charges only (today reversed ones are
  counted).

**What the signed visit shows**

- To people who see money (`ipd.charges.read`): the new amount and "fee changed from ₹X by _name_ on _date_:
  _reason_". The charge log shows the old charge, its reversal and the new charge.
- To doctors and nurses: signed by, as now. **No amount and no reason** (free text can hold an amount).
- Audit row `IPD_VISIT_FEE_CHANGE` with the IP number. No amounts, names or reason (project rule).

## (d) Changing the billing type after admission

- **New window "Change billing type"** on the patient file: Self-pay or Insurance, insurer, card number and a
  **reason (required)**. `POST /ipd/admissions/:id/billing`, with the same version check as Edit details.
- **Permission:** `ipd.insurance.manage` (recommended: it is about insurance, held by Receptionist, Admin and Super
  Admin). Other choice: `ipd.admissions.create`, the same people today, but it is for admitting. `roles:upgrade` never
  changes a hospital's own roles, so check that its Receptionist role holds the code.
- **Close the other door:** Edit details must refuse a change of billing type (its two buttons become plain text), or
  the reason can be skipped. New admission stays as it is.
- **Storage:** the history table `ipd_admission_changes` already has a reason column. **No migration.** Audit row
  `IPD_BILLING_TYPE_CHANGE`, IP number and field names only.
- **Charges already posted stay.** Room, nursing, duty doctor, visits, procedures and other charges are the same for
  both types.
- **Discharge day:** the type in force **at discharge** decides. Self-pay: admission date to the day before discharge
  (same day = 1 day). Insurance: admission date to discharge date, both counted. It cannot change after discharge.
- **Patient file:** badge and "Billing" line show the new type; the Changes table shows "Self-pay → Insurance", the
  reason, who and when. Switching to self-pay clears insurer and card (as now); the old values stay in history.
- **Bill:** there is no final bill yet. The Charges tab should name the type in force; the final bill, when built, must
  read the type at discharge and keep it on the discharge record. A slip already printed is not changed; a reprint
  shows the new type.

## Tables and migrations

All new migrations, after `20261230110000`. New tables: forced RLS, the IPD grant pattern, HQ nothing. No new
permission code or database role.

| Step | Change                                                                                                                                                                                                                                                                                            |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | None (billing type).                                                                                                                                                                                                                                                                              |
| 2    | `ipd_visiting_doctors` (name, phone, registration no., `user_id` empty until linked and unique, active, who, when; SELECT, INSERT, UPDATE, never DELETE) and its append-only link history. `ipd_admissions`: `consultant_id` may be empty, add `visiting_consultant_id`, CHECK exactly one.       |
| 3    | The same "exactly one" pair on `ipd_tally_entries` and `ipd_doctor_visit_fees`. Replace the tally-line guard (a reversal copies both columns) and the signature guard (it joins `doctor_profiles` today, so it would reject every outside line; it must also require an active record and login). |
| 4    | `ipd_visit_fee_overrides` (append-only) with its guard; new tally-charge index; both halves of the tally-charge guard; the commit-time check.                                                                                                                                                     |

## Permissions

| Action                                | Existing code                                   |
| ------------------------------------- | ----------------------------------------------- |
| Add an outside doctor while admitting | `ipd.admissions.create`                         |
| Edit or switch off one; default fee   | `ipd.setup.write` (edit: in every branch)       |
| Link or unlink a login                | `ipd.setup.write` and `role.write` (question 7) |
| Sign own visits                       | `ipd.tally.sign` (new ready-made role)          |
| Change one visit's amount             | `ipd.discounts.approve` (question 3)            |
| Change billing type                   | `ipd.insurance.manage` (question 2)             |

**Doctors see no amounts:** "Visiting doctor" has no `ipd.charges.read`. Amounts, fees, override prices and reasons are
left out on the server for anyone without it, as amounts are today. Signing and the list to sign carry no money.

## Risks to the money rules

| Risk                                                             | Guard                                                                              |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Two live charges for one visit                                   | "No live charge" in the guard, index per line and revision, admission lock.        |
| An override strips a charge and nothing replaces it              | The commit-time check.                                                             |
| Price change, take back and signing at once                      | Same admission lock; two-connection tests in both orders.                          |
| A lower price leaves discounts above the charges                 | Refused.                                                                           |
| Visits nobody can sign are never billed                          | Warnings and a separate dashboard count.                                           |
| The wrong login is linked and signs                              | Super Admin only, sole role, checked at each signature, one to one, audit, unlink. |
| Two outside doctors mixed up (fee, count, screen row)            | One "which doctor" key everywhere; test two on the same patient and day.           |
| Billing type flipped just before discharge to add or drop a day  | Reason and audit; discharge records the type it used.                              |
| Hospital pays the doctor a different amount from what was billed | Outside the system: question 6.                                                    |

## Tests

- **Database** (owner and app logins): RLS, grants, append-only; "exactly one"; signature guard (his login, another,
  switched off, Admin); an ordinary first signature still posts; second live charge refused; reversal or charge without
  its override refused; stale override; override without replacement refused; two changes at once; change against take
  back and signing.
- **API:** admit with an outside doctor (retry, repeat phone, referred by); change consultant both ways; write and sign
  his visits, in two branches; what his login can and cannot read; linking rules; default and missing fee; override
  before and after signing, double click, second change, then take back; discounts; billing change by each role, with
  no reason, stale version, cancelled, and Edit details refusing it.
- **Web:** consultant list, outside doctor boxes, Doctor filter, warnings, amounts hidden, billing window.
- **Also:** roles spec for the new role, Postman collections.

## Order of small steps (one branch and PR each)

1. Billing type change with a reason. No migration.
2. Outside doctor list and consultant on the admission.
3. Outside doctor on the tally and fees, login link, restricted view, new role.
4. Changing one visit's amount (money review before building and before merging).

## Out of scope: operation prices

Prices by operation type would attach later as a priced item written on the tally (a kind beside procedures, priced in
`ipd-tally-prices.ts`), signed by a surgeon, staff or outside. Step 4's override rows could then cover a changed price
for one patient, once allowed for that kind.
