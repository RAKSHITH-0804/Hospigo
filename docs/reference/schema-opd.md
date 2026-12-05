# OPD schema design (release 1)

Status: DRAFT v1 for review, 14 Nov 2026. Author: Rakshith. Input: `docs/plans/use-cases-opd.md` (v2).

Scope: the database design for the OPD block. **Names of existing tables (hospitals, branches, users, patients, audit_logs) are taken from the Phase 1 inspection and must be checked against `schema.prisma` by a read-only inspection before the build.** All other names are proposals.

---

## 1. Conventions (apply to every table below)

| Rule                | Detail                                                                                                                                                                             |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ids                 | `id` text (cuid), same style as the existing tables                                                                                                                                |
| Tenant              | `tenant_id` text NOT NULL on every table; **FORCE row level security** with the same policy as other tenant tables; no table ships without RLS                                     |
| Branch              | `branch_id` on branch-scoped tables (visits, bills, payments, counters)                                                                                                            |
| Time                | `timestamptz(3)`, stored in UTC. Rule dates (`visit_date`, `token_date`) are IST calendar dates computed in the service from the hospital time zone setting (default Asia/Kolkata) |
| Money               | integer **paise**, `CHECK (amount >= 0)`. Report sums use bigint. Never floats                                                                                                     |
| Codes               | Every master has a `code` that is unique per hospital `(tenant_id, code)`. This is the key Excel re-upload matches on                                                              |
| Delete              | No hard delete anywhere. Masters have `active`. Money, ledger, bill lines, payments and price history are **append-only** (blocked at database level)                              |
| Snapshots           | Anything printed on a document copies the name, code and unit at the time (`*_snapshot`) so later renames or price changes never alter history                                     |
| Cross-tenant safety | Foreign keys include the tenant: parents get `UNIQUE (tenant_id, id)` and children reference `(tenant_id, parent_id)` so a row can never point into another hospital               |
| Audit               | Existing `audit_logs`; every create, approval and reversal logs who, when and what                                                                                                 |
| Roles               | Tables are granted to `hospigo_app` only. `hospigo_hq` and `hospigo_patient` get nothing                                                                                           |

## 2. Entity diagram

```mermaid
erDiagram
  PATIENTS ||--o{ OPD_VISITS : has
  DOCTOR_PROFILES ||--o{ OPD_VISITS : sees
  BRANCHES ||--o{ OPD_VISITS : at
  OPD_VISITS ||--o{ VISIT_VITALS : records
  VITALS_FIELDS ||--o{ VISIT_VITALS : defines
  OPD_VISITS ||--o| CONSULTATIONS : has
  CONSULTATIONS ||--o{ PRESCRIPTION_ITEMS : lists
  MEDICINES |o--o{ PRESCRIPTION_ITEMS : from
  OPD_VISITS ||--o{ INVESTIGATION_ORDERS : orders
  CHARGE_ITEMS ||--o{ INVESTIGATION_ORDERS : for
  OPD_VISITS ||--o{ BILLS : billed_by
  BILLS ||--|{ BILL_LINES : contains
  BILLS ||--o{ PAYMENTS : paid_by
  PAYMENT_MODES ||--o{ PAYMENTS : mode
  BILLS ||--o{ LEDGER_ENTRIES : posts
  PAYMENTS ||--o| LEDGER_ENTRIES : posts
  BILLS ||--o{ BILL_REVERSALS : reversed_by
  CHARGE_ITEMS ||--o{ CHARGE_ITEM_PRICES : priced
  DOCTOR_PROFILES ||--o{ DOCTOR_FEES : fees
  DOCTOR_PROFILES ||--o{ DOCTOR_TIMINGS : has
  DOCTOR_PROFILES ||--o{ DOCTOR_LEAVE : has
  PATIENTS ||--o| PATIENT_REGISTRATION_FEES : charged
```

Groups: **masters and settings** (section 3), **counters** (4), **visit and clinical** (5), **money** (6).

## 3. Masters and settings (Excel-synced, codes unique per hospital)

### doctor_profiles

| Column          | Type    | Rule                                                            |
| --------------- | ------- | --------------------------------------------------------------- |
| user_id         | text    | the staff account; `UNIQUE (tenant_id, user_id)`                |
| code            | text    | unique per hospital                                             |
| department      | text    | optional                                                        |
| availability_on | boolean | the Admin's switch; default true. Off means "Not Available Now" |
| active          | boolean |                                                                 |

A doctor works across branches. "Not Available Now" = switch off, or on leave today.

### doctor_timings and doctor_leave

| Table          | Columns                                                           | Rule                                              |
| -------------- | ----------------------------------------------------------------- | ------------------------------------------------- |
| doctor_timings | doctor_profile_id, branch_id, weekday (0-6), start_time, end_time | warn only when a visit is created outside timings |
| doctor_leave   | doctor_profile_id, from_date, to_date, reason                     | `CHECK (to_date >= from_date)`                    |

### charge_items and charge_item_prices

| Column                            | Type        | Rule                                                                  |
| --------------------------------- | ----------- | --------------------------------------------------------------------- |
| charge_items.code, name           | text        | unique code per hospital                                              |
| charge_items.kind                 | enum        | CONSULTATION, REGISTRATION, INVESTIGATION                             |
| charge_items.taxable              | boolean     | default false                                                         |
| charge_items.tax_rate_bp          | int         | basis points (1800 = 18 percent); default 0; used only when tax is on |
| charge_items.active               | boolean     |                                                                       |
| charge_item_prices.charge_item_id | text        | FK                                                                    |
| charge_item_prices.amount_paise   | int         | `>= 0`                                                                |
| charge_item_prices.effective_from | timestamptz | `UNIQUE (tenant_id, charge_item_id, effective_from)`                  |
| charge_item_prices.created_by     | text        | only Admin/SuperAdmin (permission)                                    |

**Prices are versioned.** A change inserts a new row; the price in force is the latest row with `effective_from <= now`. Rows are append-only. Registration and investigation prices live here.

### doctor_fees

| Column            | Type        | Rule                                                                             |
| ----------------- | ----------- | -------------------------------------------------------------------------------- |
| doctor_profile_id | text        | FK                                                                               |
| visit_type        | enum        | NEW, FOLLOW_UP                                                                   |
| amount_paise      | int         | `>= 0`                                                                           |
| effective_from    | timestamptz | `UNIQUE (tenant_id, doctor_profile_id, visit_type, effective_from)`; append-only |

### medicines, vitals_fields, payment_modes

| Table         | Columns                                                                                  | Notes                                                                       |
| ------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| medicines     | code, name, composition, form, active                                                    | Excel-synced; doctors may also type free text (flagged unlisted)            |
| vitals_fields | code, name, unit, value_kind (NUMBER or TEXT), display_order, warn_min, warn_max, active | blood pressure is two NUMBER fields (systolic, diastolic); ranges only warn |
| payment_modes | code, name, requires_reference, active                                                   | seeded CASH, UPI, CARD; reference number required when `requires_reference` |

### opd_settings (one row per hospital)

| Column                        | Default      | Used for                                                                                                                        |
| ----------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| follow_up_free_days           | 7            | free follow-up window                                                                                                           |
| repeat_visit_free_hours       | 0 (off)      | same doctor again inside N hours of the last paid consultation: no consultation fee (0 to 8760, added in the Step 4a migration) |
| token_prefix                  | `T`          | token label                                                                                                                     |
| timezone                      | Asia/Kolkata | rule dates and token day                                                                                                        |
| tax_enabled                   | false        | tax on bills                                                                                                                    |
| tax_name, tax_registration_no | null         | printed on receipts                                                                                                             |
| tax_inclusive                 | false        | price includes tax or tax is added                                                                                              |

### number_series_settings

| Column         | Type  | Rule                                                                                               |
| -------------- | ----- | -------------------------------------------------------------------------------------------------- |
| series         | enum  | BILL, RECEIPT, REFUND (UHID already has its own format builder)                                    |
| format         | jsonb | building blocks like the UHID builder: fixed text, financial year, separator, running number width |
| reset_rule     | enum  | YEARLY (financial year) or NEVER                                                                   |
| fy_start_month | int   | 1-12; default 4                                                                                    |

`UNIQUE (tenant_id, series)`.

### print_templates

| Column    | Type      | Rule                                                                       |
| --------- | --------- | -------------------------------------------------------------------------- |
| branch_id | text null | null means the whole hospital                                              |
| doc_type  | enum      | REGISTRATION_SLIP, RECEIPT, PRESCRIPTION                                   |
| enabled   | boolean   | the slip can be off completely                                             |
| paper     | enum      | A4, A5, A6, LABEL, CUSTOM; `width_mm`, `height_mm`, `orientation`, margins |
| mode      | enum      | FULL or PREPRINTED                                                         |
| layout    | jsonb     | field visibility, font size, offsets in mm; validated in code              |

One active template per `(tenant_id, branch_id, doc_type)`.

## 4. Counters (gap-free, safe under simultaneous use)

| Table          | Key                                   | Columns         |
| -------------- | ------------------------------------- | --------------- |
| number_series  | `(tenant_id, series, financial_year)` | last_number int |
| token_counters | `(tenant_id, branch_id, token_date)`  | last_token int  |

The next number is taken **inside the same transaction as the row that uses it**, with a row lock (the same approach as the UHID counter). A rolled-back transaction leaves no gap. Bill and receipt numbers are hospital-wide; tokens are per branch per IST day, **one series across all doctors**.

## 5. Visit and clinical

### opd_visits

| Column                                       | Type             | Rule                                                             |
| -------------------------------------------- | ---------------- | ---------------------------------------------------------------- |
| branch_id, patient_id, doctor_profile_id     | text             | FKs (with tenant)                                                |
| visit_type                                   | enum             | NEW, FOLLOW_UP                                                   |
| visit_date                                   | date             | IST date; used by the follow-up window                           |
| status                                       | enum             | AWAITING_PAYMENT, WAITING, IN_CONSULTATION, COMPLETED, CANCELLED |
| is_emergency                                 | boolean          | default false                                                    |
| emergency_reason                             | text null        | `CHECK (NOT is_emergency OR emergency_reason IS NOT NULL)`       |
| previous_visit_id                            | text null        | follow-up link                                                   |
| token_date, token_no                         | date, int        | null until the visit enters the queue                            |
| queued_at                                    | timestamptz null | queue order (payment time, or emergency time)                    |
| consultation_started_at                      | timestamptz null | **a refund is refused once this is set**                         |
| completed_at, cancelled_at, cancelled_reason |                  |                                                                  |
| created_by                                   | text             |                                                                  |

Constraints: `UNIQUE (tenant_id, branch_id, token_date, token_no)` where `token_no` is not null; `CHECK (status = 'AWAITING_PAYMENT' OR token_no IS NOT NULL)`.
Indexes: doctor queue `(tenant_id, branch_id, doctor_profile_id, status, queued_at)`; follow-up lookup `(tenant_id, patient_id, doctor_profile_id, visit_date DESC)`; patient history `(tenant_id, patient_id, created_at DESC)`.

A visit enters the queue (status WAITING, token issued) when its consultation bill is **PAID**, **PART_PAID by exception**, **zero total** (free follow-up), or the visit is **Emergency**.

### visit_vitals

| Column                                      | Type | Rule                                                                   |
| ------------------------------------------- | ---- | ---------------------------------------------------------------------- |
| visit_id, vitals_field_id                   | text | FKs                                                                    |
| name_snapshot, unit_snapshot                | text |                                                                        |
| value_number numeric(10,2), value_text text |      | one of them, by `value_kind`                                           |
| version int, superseded_at                  |      | a correction inserts version+1 and sets `superseded_at` on the old row |
| recorded_by, recorded_at                    |      |                                                                        |

Partial unique index `(tenant_id, visit_id, vitals_field_id) WHERE superseded_at IS NULL` gives exactly one current value.

### consultations and prescription_items

| Table              | Columns                                                                                                                                        | Rule                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| consultations      | visit_id (unique), doctor_user_id, complaints, diagnosis, advice, follow_up_on date, completed_at                                              | one per visit                                 |
| prescription_items | consultation_id, line_no, medicine_id null, medicine_name_snapshot, composition_snapshot, is_unlisted, dose, frequency, duration, instructions | `CHECK (is_unlisted = (medicine_id IS NULL))` |

### investigation_orders

| Column                              | Type      | Rule                                  |
| ----------------------------------- | --------- | ------------------------------------- |
| visit_id, branch_id, charge_item_id | text      | FKs                                   |
| name_snapshot                       | text      |                                       |
| status                              | enum      | ORDERED, BILLED, NOT_TAKEN, CANCELLED |
| not_taken_reason                    | text null | required when NOT_TAKEN               |
| bill_line_id                        | text null | set when billed; one line per order   |
| ordered_by, ordered_at              |           |                                       |

Index for the reception list: `(tenant_id, branch_id, ordered_at) WHERE status = 'ORDERED'`.

## 6. Money (three parts that never mix)

**Bills** say what is owed. **Payments** say what was paid. The **ledger** is the append-only record of every money movement. The amount due is always calculated, never typed.

### bills

| Column                                 | Type        | Rule                                                                                         |
| -------------------------------------- | ----------- | -------------------------------------------------------------------------------------------- |
| branch_id, visit_id                    | text        |                                                                                              |
| bill_type                              | enum        | CONSULTATION, INVESTIGATION                                                                  |
| bill_number                            | text        | from BILL series; `UNIQUE (tenant_id, bill_number)`                                          |
| bill_date                              | timestamptz |                                                                                              |
| subtotal_paise, tax_paise, total_paise | int         | `CHECK (total_paise = subtotal_paise + tax_paise)`                                           |
| paid_paise, refunded_paise             | int         | **maintained only by triggers from the ledger**; the app role has no UPDATE on these columns |
| payment_status                         | enum        | UNPAID, PART_PAID, PAID; trigger-maintained                                                  |
| idempotency_key                        | text        | `UNIQUE (tenant_id, idempotency_key)`: a repeated submit returns the same bill               |
| created_by                             | text        |                                                                                              |

Constraints: `CHECK (paid_paise <= total_paise)` (payments can never exceed the bill); `CHECK (refunded_paise <= paid_paise)`; one consultation bill per visit: `UNIQUE (tenant_id, visit_id) WHERE bill_type = 'CONSULTATION'`.
Indexes: `(tenant_id, branch_id, bill_date)`; pending dues `(tenant_id, branch_id, payment_status) WHERE payment_status <> 'PAID'`.

### bill_lines (append-only)

| Column                              | Type      | Rule                                      |
| ----------------------------------- | --------- | ----------------------------------------- |
| bill_id, line_no                    |           |                                           |
| kind                                | enum      | CONSULTATION, REGISTRATION, INVESTIGATION |
| charge_item_id, doctor_fee_id       | text null | the price source                          |
| code_snapshot, description_snapshot | text      |                                           |
| quantity                            | int       | default 1                                 |
| unit_price_paise                    | int       | the price **at that moment**              |
| tax_rate_bp, tax_paise              | int       | 0 when tax is off                         |
| line_total_paise                    | int       |                                           |
| pricing_note                        | text null | e.g. FOLLOW_UP_FREE_WINDOW                |
| investigation_order_id              | text null |                                           |

### payments (append-only)

| Column               | Type      | Rule                                                                                                          |
| -------------------- | --------- | ------------------------------------------------------------------------------------------------------------- |
| bill_id, branch_id   | text      |                                                                                                               |
| receipt_number       | text      | from RECEIPT series; unique per hospital                                                                      |
| payment_mode_id      | text      |                                                                                                               |
| amount_paise         | int       | `> 0`                                                                                                         |
| reference_no         | text null | required when the mode requires it                                                                            |
| partial_reason       | text null | required when the bill is still unpaid after this payment (the part-payment exception, permission-controlled) |
| paid_at, received_by |           |                                                                                                               |
| idempotency_key      | text      | `UNIQUE (tenant_id, idempotency_key)`: a double click never charges twice                                     |

### ledger_entries (append-only)

| Column                  | Type        | Rule                                          |
| ----------------------- | ----------- | --------------------------------------------- |
| bill_id, branch_id      | text        |                                               |
| entry_type              | enum        | CHARGE, PAYMENT, REFUND, CHARGE_REVERSAL      |
| amount_paise            | int         | `> 0`; the effect is defined by `entry_type`  |
| payment_id, reversal_id | text null   | link to the source row; `UNIQUE (payment_id)` |
| posted_at               | timestamptz |                                               |

Every bill, payment, refund and reversal inserts exactly one ledger row **in the same transaction**. Triggers update `bills.paid_paise`, `refunded_paise` and `payment_status` from these rows. Balance of a bill = CHARGE - CHARGE_REVERSAL - (PAYMENT - REFUND). A view `bill_balances` exposes it.

### bill_reversals (refunds and cancellations)

| Column                                   | Type | Rule                                                                                          |
| ---------------------------------------- | ---- | --------------------------------------------------------------------------------------------- |
| bill_id, branch_id                       | text |                                                                                               |
| kind                                     | enum | VISIT_CANCEL, LINE_NOT_TAKEN, WRONG_BILL                                                      |
| reason                                   | text | required                                                                                      |
| status                                   | enum | REQUESTED, APPROVED, REJECTED                                                                 |
| requested_by, requested_at               |      |                                                                                               |
| decided_by, decided_at, decision_note    |      | approver needs the refund-approve permission; **default: not the same user as the requester** |
| refund_amount_paise                      | int  | `<= paid_paise - refunded_paise`                                                              |
| refund_payment_mode_id, refund_reference |      | refunds follow the original mode                                                              |
| refund_number                            | text | from REFUND series on execution                                                               |
| idempotency_key                          | text | unique per hospital                                                                           |

Rule: a reversal on a consultation bill is **refused when the visit has `consultation_started_at` set**. Enforced in the service and by a database check, and tested.

### patient_registration_fees

| Column       | Type             | Rule                         |
| ------------ | ---------------- | ---------------------------- |
| patient_id   | text             |                              |
| bill_line_id | text             |                              |
| charged_at   | timestamptz      |                              |
| voided_at    | timestamptz null | set if that bill is reversed |

Partial unique index `(tenant_id, patient_id) WHERE voided_at IS NULL` makes the registration fee **once per patient across all branches**, guaranteed by the database. **Decided (Step 7f):** after a cancelled first visit the patient is charged the registration fee again on the next visit, but only when the cancelled visit's bill was refunded in full (a database trigger voids the record; a partial refund keeps it).

## 7. Append-only protection (same idea as the audit log)

Triggers block UPDATE and DELETE on: `ledger_entries`, `payments`, `bill_lines`, `charge_item_prices`, `doctor_fees`. `bills` may change only the three trigger-maintained columns. `visit_vitals` may change only `superseded_at`. `hospigo_app` is granted INSERT and SELECT on these tables only; masters get no DELETE either.

## 8. Required tests (written with the build)

- 50 parallel bill numbers, receipt numbers and tokens: all distinct, consecutive, no gaps; a rolled-back request leaves no gap.
- Two simultaneous payments that together exceed the bill: the second is refused.
- The same `idempotency_key` sent twice: one bill or payment only.
- Cross-hospital reads and writes are blocked on every new table; the HQ and patient roles cannot read any of them.
- UPDATE and DELETE on the append-only tables fail, even for the app role.
- The registration fee is charged once per patient across two branches.
- A refund is refused after `consultation_started_at` is set.
- A price change does not alter old bills; the follow-up window gives a zero fee inside 7 days and the normal fee outside.
- A part payment without the permission or reason is refused; the amount due is correct afterwards.

## 9. Not in this schema (later)

Discounts, insurance and organisation billing, lab results, pharmacy stock, appointments and online booking, full emergency and MLC data, prescription templates, day-closing. Each adds tables later without changing the ones above.

## 10. Build order (small pull requests, each with tests and the end-of-step checklist)

1. **Masters, settings and mock seed:** doctor profiles, price tables, medicines, vitals fields, payment modes, settings, series settings, with RLS and mock data. Excel upload comes after the first working flow.
2. **Counters, patient search and registration:** bill, receipt and token counters; search and register APIs and screens (UC-01 to UC-03).
3. **Visits, billing and payments:** visit creation, consultation bill, payments, tokens and the queue gate (UC-04 to UC-06, UC-16).
4. **Vitals, doctor queue, consultation and prescription** (UC-07, UC-08).
5. **Investigation orders and bills, refunds, reports, print templates** (UC-09 to UC-13).

## 11. Open items

| #   | Item                                                          | Default used                                             |
| --- | ------------------------------------------------------------- | -------------------------------------------------------- |
| 1   | Refund approver: may the requester approve their own request? | No; a different user with the permission                 |
| 2   | After a reversed registration fee, charge again next visit?   | Yes (built in 7f, only after a full refund of that bill) |
| 3   | Branch-specific prices                                        | Not supported; prices are hospital-wide                  |
| 4   | Tax rules                                                     | Off; columns exist                                       |

## As built (Step 2)

Migration `20261114100000_opd_masters_and_settings` implements sections 1, 3 (masters/settings only) and 7 (append-only on `charge_item_prices` / `doctor_fees`). Differences from this document:

| Topic                               | Document                                   | As built                                                                                                  |
| ----------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `number_series_settings.reset_rule` | YEARLY / NEVER                             | Reuses existing `uhid_reset_rule`: `FINANCIAL_YEAR` (≡ YEARLY) / `NEVER`                                  |
| `print_templates`                   | Listed in §3                               | Not in Step 2 (deferred to Step 7)                                                                        |
| Consultation prices                 | Could be read as charge_items CONSULTATION | Consultation fees live in `doctor_fees` only in mock seed; REGISTRATION + INVESTIGATION in `charge_items` |
| Permissions                         | Not named in schema doc                    | `opd.masters.read/write`, `opd.prices.write`, `opd.settings.write`                                        |
| HTTP API                            | Implied later                              | Services only in Step 2 (no controllers)                                                                  |
| Append-only TRUNCATE                | Implied with §7 append-only                | Statement-level `refuse_opd_price_truncate` BEFORE TRUNCATE on price tables (same idea as `audit_logs`)   |

## As built (Step 3a)

Migration `20261116100000_number_counters` + patient registry HTTP API. Differences from this document / use-cases where the Step 3a prompt wins:

| Topic                       | Document (§4 / UC)                    | As built                                                                                          |
| --------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `number_series` PK          | `(tenant_id, series, financial_year)` | `(tenant_id, series, period_year)` — same meaning as `uhid_counters.period_year` (0 = NEVER)      |
| `number_series.last_number` | int                                   | `bigint` (matches UHID counter style)                                                             |
| Token service name          | TokenService                          | `TokenCounterService` (avoids clash with auth JWT `TokenService`)                                 |
| Search indexes              | Implied                               | Already existed from patients migration; not recreated                                            |
| UHID / registered branch    | Immutable by convention               | DB trigger `patients_refuse_identity_update` refuses UPDATE that changes either column            |
| Patient search phone        | May imply partial                     | Exact match after `normalizePhoneIN` only (partial later)                                         |
| Duplicate response          | UC wording varies                     | `409` + `code: POSSIBLE_DUPLICATE` + `matches[{id,uhid,name}]` unless `confirmDuplicate`          |
| PATIENT_UPDATE audit        | Could store old/new                   | Metadata `{ changedFields }` only — no personal values (DPDP)                                     |
| Permissions                 | Not fully named in schema             | `patients.registry.read/write`; start-number uses existing `hospital.settings.write`              |
| Access markers              | Not in schema doc                     | Global PermissionGuard: `@Public` / `@AuthenticatedOnly` / `@RequirePermission` (deny by default) |

## As built (Step 4a, migration `20261118100000_visits_and_billing`)

Tables: `opd_visits`, `bills`, `bill_lines`, `payments`, `ledger_entries`, `patient_registration_fees`. Enums: `visit_status`, `bill_type`, `payment_status`, `ledger_entry_type` (written in full; `charge_item_kind` and `visit_type` reused). Differences from sections 5 to 7 above:

| Topic                       | Document                                         | As built                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Emergency columns           | `is_emergency`, `emergency_reason` on visits     | Not built (Emergency flag is cut; plain ADD COLUMN later)                                                                                                                      |
| Part-payment reason         | `payments.partial_reason`                        | Not built (part payment is cut; the database still allows several payments up to the total)                                                                                    |
| Refund / reversal tables    | `bill_reversals`, `ledger_entries.reversal_id`   | Not built (Step 6a). Enum values REFUND and CHARGE_REVERSAL exist; `refunded_paise` is already maintained from the ledger                                                      |
| Clinical tables             | visit_vitals, consultations, prescription_items  | Not in this migration (Step 5a migration, with addenda)                                                                                                                        |
| Ledger rows                 | inserted by the app                              | Inserted ONLY by SECURITY DEFINER triggers (bill insert writes CHARGE, payment insert writes PAYMENT). The app role has no INSERT on `ledger_entries`                          |
| Bill paid columns           | trigger-maintained                               | Recalculated from the ledger by trigger; the app role has no UPDATE on `bills`; even the owner cannot change them outside the trigger (flag `hospigo.ledger_update`)           |
| Zero-total bill             | not specified                                    | A bill with total 0 (free follow-up) is born `PAID` and writes no ledger row (ledger amounts are > 0)                                                                          |
| Bill equals lines           | not specified                                    | Deferred constraint triggers (from the bill and the line side): at COMMIT the lines must sum to the bill (total, tax, subtotal, at least one line). A later line is refused    |
| Registration fee            | partial unique index                             | Plus a deferred check that every REGISTRATION line has its `patient_registration_fees` record, and a trigger that the record points at a REGISTRATION line of the same patient |
| Queue gate                  | service rule                                     | Also a database rule: a visit can go AWAITING_PAYMENT -> WAITING only when its consultation bill is PAID (a zero total counts)                                                 |
| Visit states                | enum + checks                                    | Guard trigger: start AWAITING_PAYMENT, forward-only transitions, completed/cancelled frozen, token / queue time / consultation start write-once, identity columns fixed        |
| Token check                 | `status = AWAITING_PAYMENT OR token_no NOT NULL` | `status IN (AWAITING_PAYMENT, CANCELLED) OR token_no NOT NULL` (a cancelled unpaid visit has no token)                                                                         |
| Foreign keys to `hospitals` | CASCADE                                          | RESTRICT on all six tables (a hospital with money rows can never be deleted)                                                                                                   |
| Branch consistency          | not specified                                    | Composite foreign keys: a bill uses its visit's branch; payments and ledger rows use their bill's branch                                                                       |
| Deletes                     | app has no DELETE                                | BEFORE DELETE / TRUNCATE refused on all six tables for every login, owner included                                                                                             |
| Counters                    | follow-up                                        | Triggers: `number_series.last_number` and `token_counters.last_token` can never decrease                                                                                       |

RLS isolates **hospitals**. Branch isolation (a user of one branch cannot read another branch's bills) is a service rule tested in the API part of 4a, not an RLS rule.

## As built (Step 5a-1): receipts

`receipts` (id, tenant_id, branch_id, bill_id, receipt_number, total_paise, issued_by, idempotency_key, created_at) is append-only with forced row level security. `payments` has `receipt_id` (no more `receipt_number`). Rules: receipt total = sum of its payments (checked at commit on both tables), one payment mode at most once per receipt, payment and receipt share the bill (composite foreign keys), receipt number unique per hospital, strong bill lock taken before the receipt's foreign key (no deadlock between parallel payers). See `docs/decisions/decisions-5a.md`.

## As built (Step 5a-2 and 5a-3): clinical tables

`consultations` (one per visit; `DRAFT` then `COMPLETED`, frozen once completed), `consultation_addenda` (append-only), `visit_vitals` (append-only, versioned, name/unit/kind copied from the master), `prescription_items` (rows of one draft note, deletable only while the note is a draft). All have forced row level security by hospital and no grants for `hospigo_hq` / `hospigo_patient`. The visit guard now also refuses `COMPLETED` before a completed note exists. Rules and decisions: `docs/decisions/decisions-5a.md` (PR 2 section).

## As built (Step 6a, migration `20261121090000_investigations_and_refunds`)

The design sections above planned `investigation_orders` and one `bill_reversals` table. As built there are three tables, all with forced row level security by hospital and no grants for `hospigo_hq` / `hospigo_patient`:

- `investigation_orders`: `ORDERED`, then `BILLED` (`bill_line_id`, one line per order) or `NOT_TAKEN` (`not_taken_reason`). No `CANCELLED` status (an order is simply removed while still `ORDERED` and the visit is in consultation). Code and name copied from the tests list. Unique per visit and test.
- `refund_requests` (instead of `bill_reversals`): `request_type` `REFUND` or `CANCEL_VISIT`, `amount_paise` (0 allowed only for a cancellation), `reason`, `status`, who and when asked and decided, `decision_note`, `refund_number` (only when money is returned), `idempotency_key`. The decider is never the asker.
- `refunds` (append-only): one row per ORIGINAL payment returned, same payment mode, `reference_no` when the mode needs one. A row writes its `REFUND` ledger entry itself; `bills.refunded_paise` is recalculated by the ledger trigger.

Rules enforced by the database: no refund of a consultation bill once `consultation_started_at` is set; refund never more than the bill's paid minus refunded and never more than that payment received; open requests count against the refundable amount; the bill is locked first; an approved request equals the sum of its refunds at commit; an approved cancellation leaves the visit `CANCELLED`; a WAITING visit becomes CANCELLED only through an approved cancellation request; an investigations bill needs a visit that is IN_CONSULTATION or COMPLETED and every line must be an ordered test. `CHARGE_REVERSAL` is not used yet. See `docs/decisions/decisions-6a.md`.

## As built (Step 7, migrations `20261122090000_print_templates` and `20261122091000_report_indexes`)

`print_templates` (one row per hospital or branch and document type; enums `print_doc_type`, `print_paper`, `print_orientation`, `print_mode`): paper, optional width and height (required for LABEL and CUSTOM, forbidden for A4, A5, A6, 20 to 1000 mm), orientation, four margins (0 to 100 mm), mode FULL or PREPRINTED, `preset`, `layout` JSON (object, at most 16 000 characters, fields validated in code), who created and last changed it. A unique index on `(tenant_id, coalesce(branch_id, ''), doc_type)`. The identity never changes (trigger, even for the owner); the app role can change only the setting columns and can delete a row (reset to the built-in default); forced row level security by hospital; no grants for `hospigo_hq` / `hospigo_patient`; truncate refused. Hospitals without a row use the code's default, so nothing is seeded.

Four indexes for the collection report: `payments (tenant, branch, paid_at)`, `refunds (tenant, branch, refunded_at)`, `ledger_entries (tenant, branch, posted_at)`, `opd_visits (tenant, branch, visit_date)`. See `docs/decisions/decisions-7.md`.

**Step 7-5:** `print_templates.layout` holds version 2 (boxes) from now on; rows saved earlier as version 1 are converted when read. The column and its checks are unchanged (object, at most 16 000 characters; the API keeps layouts under 15 000).

## Step 7c additions (doctor profile details)

| Table / column                    | Type            | Rule                                                                                                                                                                                                                                                                                   |
| --------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `doctor_profiles.printed_name`    | text, optional  | 1 to 80 characters; how the name prints (the login name when empty)                                                                                                                                                                                                                    |
| `doctor_profiles.qualifications`  | text, optional  | 1 to 150                                                                                                                                                                                                                                                                               |
| `doctor_profiles.speciality`      | text, optional  | 1 to 80                                                                                                                                                                                                                                                                                |
| `doctor_profiles.registration_no` | text, optional  | 1 to 40; typed by the doctor, not verified                                                                                                                                                                                                                                             |
| `consultations.doctor_details`    | jsonb, optional | Copy of `name, printedName, department, qualifications, speciality, registrationNo`, written by the `consultations_guard` trigger when the note becomes COMPLETED. The app role has no UPDATE right on it and the insert trigger clears it. Notes completed before this step have none |

New permissions: `opd.doctors.own` (a doctor's own profile; kept off both Admin roles), `opd.doctors.read`, `opd.doctors.write` (Admin roles).

## Step 7d additions (staff and roles, migration `20261124090000_staff_and_roles`)

| Table / column                    | Type                | Rule                                                                              |
| --------------------------------- | ------------------- | --------------------------------------------------------------------------------- |
| `users.phone`                     | text, optional      | `^[0-9+ ()-]{7,20}$` (check `users_phone_chk`); changed by the person or an Admin |
| `staff_code_settings.tenant_id`   | uuid, primary key   | One row per hospital (made on first use); foreign key to the hospital, cascade    |
| `staff_code_settings.prefix`      | text, default `STF` | Letters and digits, 1 to 6 (stored in capitals)                                   |
| `staff_code_settings.min_width`   | int, default 3      | 1 to 8; the code is the prefix plus the number padded with zeros                  |
| `staff_code_settings.last_number` | bigint, default 0   | Raised atomically for each new person; codes already used are skipped             |

Row level security is enabled and forced on `staff_code_settings` (policy `staff_code_settings_app_all`); the isolation spec has a sample row for it.

## Step 7e additions (pictures, migration `20261125090000_stored_images`)

| Table / column                         | Type               | Rule                                                                                                             |
| -------------------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `stored_images.id`                     | text, primary key  | Random id; the file is `images/<id>` under the hospital's storage folder                                         |
| `stored_images.tenant_id`              | text               | The hospital; row level security enabled and forced (policy `stored_images_app_all`)                             |
| `stored_images.purpose`                | text               | `HOSPITAL_LOGO` or `DOCTOR_SIGNATURE`                                                                            |
| `stored_images.doctor_profile_id`      | text, optional     | Set for a signature (foreign key per hospital to the doctor profile), empty for the logo (check)                 |
| `stored_images.content_type`           | text               | `image/png`, `image/jpeg` or `image/webp` only (check)                                                           |
| `stored_images.byte_size/width/height` | int                | All above zero (check); real values read from the file                                                           |
| `stored_images.sha256`                 | text               | 64 hex characters (check)                                                                                        |
| `stored_images.is_current`             | boolean            | At most one `true` per place (partial unique index); the ONLY column the app may change (column grant + trigger) |
| `stored_images.created_by/created_at`  | text / timestamptz | Who and when; no delete grant: pictures are never removed                                                        |

`consultations.doctor_details` (the copy taken at completion) now also holds `signatureImageId` (the id of the doctor's current signature at that moment, or null); `consultations_guard` was replaced to write it. The isolation spec has a sample row for `stored_images`.

## Step 8c additions (migrations `20261127100000`, `20261127110000`, `20261127120000`)

| Table / change                         | Rule                                                                                                                                                                                                                                                                             |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `number_series` (counters), protection | Triggers: a counter row cannot be deleted, emptied or re-keyed (hospital, series, period); with the older forward-only trigger a counter never goes down. `number_series_settings.reset_rule` and `fy_start_month` cannot change once a counter row of the series exists.        |
| `doctor_leave_requests`                | Hospital, doctor, first and last day, status (PENDING, APPROVED, REJECTED, CANCELLED), requester, decider, leave id. Forced RLS; SELECT, INSERT, UPDATE for the app login; no delete or truncate; closed once, never edited; composite foreign keys.                             |
| `print_values`                         | Hospital, optional branch, code, label, text, active. Forced RLS; SELECT and INSERT, UPDATE only on label, text, active and the stamps; no delete or truncate; identity guard; plain-text checks (no control or direction characters, no `<` `>`); one value per scope and code. |
| `print_templates` (no change)          | Its nullable `branch_id` and the unique key per scope and document are now used by the per-branch lookup.                                                                                                                                                                        |

## Phase 3 addition (migration `20261203090000_charge_item_category`)

| Column                | Type                                                              | Notes                                                                             |
| --------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| charge_items.category | enum charge_item_category (LAB, RADIOLOGY), NOT NULL, default LAB | Every existing row is LAB; nothing is guessed from names                          |
| charge_items.modality | text, nullable                                                    | A code from the API list (XRAY, USG, CT, MRI, OTHER); the API validates the words |

Database checks: `charge_items_modality_chk` (RADIOLOGY needs a modality of 1 to 40 characters, LAB has none) and `charge_items_radiology_is_test_chk` (only kind INVESTIGATION may be RADIOLOGY). New index `charge_items_category_idx (tenant_id, category)`. Grants are the table-level ones that already existed (`hospigo_app`: SELECT, INSERT, UPDATE; `hospigo_owner`: ALL); `hospigo_hq`, `hospigo_patient` and `hospigo_security` have none, proven by a privilege test.

## Pharmacy P1-1 addition (migration `20261203100000_pharmacy_medicine_master`)

| Column                  | Type                                                           | Notes                                                              |
| ----------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------ |
| medicines.strength      | text, nullable                                                 | For example `500 mg`                                               |
| medicines.unit          | text, nullable                                                 | A code from the API list (TABLET, CAPSULE, ML, ...); API validates |
| medicines.pack_size     | integer, NOT NULL, default 1, CHECK >= 1                       | Units (for example tablets) in one pack                            |
| medicines.manufacturer  | text, nullable                                                 |                                                                    |
| medicines.schedule      | enum medicine_schedule (NONE, H, H1, NARCOTIC), NOT NULL, NONE | A label only                                                       |
| medicines.hsn_code      | text, nullable                                                 | Optional; no GST rate yet                                          |
| medicines.reorder_level | integer, NOT NULL, default 0, CHECK >= 0                       | Hospital-wide                                                      |

New table `pharmacy_branch_medicines` (tenant_id, branch_id, medicine_id, enabled default true, stamps): the branch subset. No row means the medicine is on in every branch; a row with `enabled = false` hides it in that branch. Unique per hospital, branch and medicine; composite foreign keys to `branches` and `medicines` (so a branch or medicine of another hospital is impossible). Forced RLS and its policy; `SELECT, INSERT, UPDATE` for the app login (no delete), `ALL` for the owner, nothing for HQ, patient or security.

## Pharmacy P1-2 addition (migration `20261203110000_pharmacy_suppliers`)

New table `pharmacy_suppliers`: tenant_id, code, name, contact_person, phone, email, address, gstin (optional text, no format check), drug_licence_no (optional text), active (default true), stamps. Unique per hospital on `code` and on `id`. Never deleted, only switched off. Forced RLS and its policy; `SELECT, INSERT, UPDATE` for the app login (no delete), `ALL` for the owner, nothing for HQ, patient or security.

## Pharmacy P1-1b addition (migration `20261203120000_pharmacy_medicine_pack_structure`)

| Column                      | Type                             | Notes                                                                                     |
| --------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------- |
| medicines.units_per_pack    | integer, NOT NULL, default 1     | Renamed from `pack_size`; values kept; CHECK >= 1                                         |
| medicines.packs_per_box     | integer, nullable, CHECK >= 1    | Optional box level                                                                        |
| medicines.pack_unit         | text, nullable                   | The name of the pack, a code from the API list                                            |
| medicines.can_be_sold_loose | boolean, NOT NULL, default false | Existing rows: true when `units_per_pack > 1`. CHECK: not loose when `units_per_pack = 1` |

## Pharmacy P1-3 addition (migrations `20261203130000_pharmacy_stock_tables`, `20261203140000_pharmacy_stock_rules`)

Four tenant tables, all with forced row level security. The application login holds SELECT and INSERT (plus a column-level UPDATE on `pharmacy_stock_batches.quantity_on_hand` that only lets it lock rows; a guard trigger refuses every write of that column); the owner holds everything; HQ, security and patient logins hold nothing.

| Table                          | Holds                                                                                                                                                                                     |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pharmacy_goods_receipts`      | One row per supplier receipt: branch, supplier, `supplier_invoice_no`, `invoice_no_key` (lower case), `financial_year`, `received_date`, `total_paise`, `idempotency_key`, `request_hash` |
| `pharmacy_goods_receipt_lines` | One row per line: medicine, batch, movement, entered unit and quantity, free quantity, structure snapshot, paid/free/total units, entered price, line total, cost and MRP per pack        |
| `pharmacy_stock_batches`       | One per hospital, branch, medicine and batch number: expiry, structure snapshot, first cost, MRP, `quantity_on_hand` (a cache kept by trigger)                                            |
| `pharmacy_stock_movements`     | Append-only truth: type, signed `quantity_delta`, `quantity_after`, cost snapshot, reason, optional receipt, optional open reference (type and id), user, `idempotency_key`               |

Movement types: PURCHASE, TRANSFER_IN, RETURN (plus), SALE, TRANSFER_OUT, WRITE_OFF, EXPIRED, SUPPLIER_RETURN (minus), ADJUSTMENT (either, reason required). Functions: `pharmacy_scale_paise`, `pharmacy_entry_factor`, `pharmacy_financial_year`, `pharmacy_is_expired`, `pharmacy_zone`, `pharmacy_assert_tenant`. View: `pharmacy_stock_reconcile` (security invoker). Rules in `docs/decisions/decisions-p1-3.md`.

## Pharmacy P1-4a addition (migration `20261203150000_pharmacy_settings`)

New table `pharmacy_settings`: tenant_id (unique), `expiring_soon_days` (integer, default 90, CHECK 1 to 730), stamps. One row per hospital, made on first save; no row means 90. Forced RLS; the application login holds SELECT, INSERT, UPDATE (never DELETE).
