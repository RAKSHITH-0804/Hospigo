# Decisions: visiting doctor (25 Dec 2026, branch feature/visiting-doctor)

Plan: [../ipd/visiting-consultant-plan.md](../ipd/visiting-consultant-plan.md), all four steps, design B and override
option 1. All nine questions took the recommended answer (recorded in `docs/overnight/decisions.md`).

## Migrations

- `20261231180000_ipd_visiting_doctors`: tables `ipd_visiting_doctors` and `ipd_visiting_logins`; `ipd_admissions`,
  `ipd_tally_entries` and `ipd_doctor_visit_fees` name exactly one of a staff or an outside doctor; the tally-line and
  signature guards replaced (copied from the newest definitions, every earlier rule kept).
- `20261231180100_ipd_visit_fee_overrides`: table `ipd_visit_fee_overrides` and its guard; the tally-charge index is
  now one per line **and revision**; the tally-charge guard and the signature commit check replaced; a commit check
  that an override naming a charge left its replacement.

No new enum value, permission code, database role, `EXECUTE` grant or role change. The only new role is the
ready-made **Visiting doctor** (`ipd.tally.sign` only), a template a hospital creates for itself.

## Grants, verbatim

```sql
GRANT SELECT, INSERT ON TABLE ipd_visiting_doctors, ipd_visiting_logins TO hospigo_app;
GRANT UPDATE ("active", "updated_by", "updated_at") ON TABLE ipd_visiting_doctors TO hospigo_app;
GRANT UPDATE ("active", "ended_by", "ended_at", "reason") ON TABLE ipd_visiting_logins TO hospigo_app;
GRANT ALL ON TABLE ipd_visiting_doctors, ipd_visiting_logins TO hospigo_owner;
GRANT SELECT, INSERT ON TABLE ipd_visit_fee_overrides TO hospigo_app;
GRANT ALL ON TABLE ipd_visit_fee_overrides TO hospigo_owner;
```

All three tables: `ENABLE` and `FORCE ROW LEVEL SECURITY`, one policy `FOR ALL TO hospigo_app` on
`app.tenant_id`, no DELETE or TRUNCATE (also refused by triggers), nothing for HQ, patient or security logins. The new
columns of existing tables are covered by the grants those tables already had (table-wide), so none changed.
`apps/api/src/database/ipd-visiting-db.spec.ts` pins every login's rights on each table.

## Choices the plan left open

| Choice                                                                                                                                                                      | Why                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| The API takes and returns one "doctor id"; the server finds whether it is a staff or an outside doctor                                                                      | The request shapes and screens stay as they were                                                                |
| " (visiting)" is added by the API, also in the charge description                                                                                                           | A stored charge line must say it, and one place decides it                                                      |
| A login holding only `ipd.tally.sign`, or linked to an outside doctor, is refused by every route except its sign-in, account and own tally, and may use no other permission | Some routes ask for no permission (dashboard, pictures); a later role must not open the hospital to an outsider |
| The login link is its own table, not a `user_id` on the doctor                                                                                                              | Your approval: status columns only, history kept                                                                |
| Edit details may still correct the insurer and card number; only the type needs the billing window                                                                          | The plan closes only the type                                                                                   |
| Orders (tests and scans) are always in a staff doctor's name; an outside consultant is not preselected                                                                      | An order writes a visit, which needs a staff doctor                                                             |
| Discharge and ward sheets for his patient (question 9)                                                                                                                      | Not built yet; a staff doctor or an Admin, when they are                                                        |
| A new outside doctor is added only while admitting or on Edit details; IPD setup has no add button                                                                          | The plan adds him there                                                                                         |
| An amount may be set on an unsigned visit that has no fee yet; the signature then posts it                                                                                  | The amount set for that visit is a price                                                                        |
| Outside doctors may be written for procedures too; their amount cannot be changed                                                                                           | Procedures have their own price; question 5 is about visits                                                     |
| Phone: digits only; a ten digit number is stored without +91 or a leading 0                                                                                                 | One stored form, so a repeat is found                                                                           |
| The signature's "only the Visiting doctor role" check is in the API; the database checks the link, the active record and the active login, with the rows locked             | Roles are the application's model                                                                               |
| An amount change sends the amount the window showed; if it is no longer current the change is refused                                                                       | A second Admin must not override the first without seeing it                                                    |
| A visiting login that is unlinked, never linked or whose doctor is switched off reads no patient and no line                                                                | It sees only its own patients, and only while it has a working doctor                                           |

## Self-review (attack list)

Covered by tests: another hospital; another branch; a staff doctor, an Admin or an unlinked login signing his line;
switched off doctor or user; a role added to the linked login; every route with his token; replay and double press of
admission, sign and amount change; two admissions with one new phone at once; change against signature and against
take back at once; override without replacement, reversal without override, second live charge, stale or renumbered
override, other isolation level; discounts above charges; finished admission.

Not covered by a test: a role change at the same instant as a signature (the role check is not locked; the window is
one request); an unlink at the same instant as a signature (the database locks the link row, no two-connection test).

## Tests added later (25 Dec 2026)

The change-against-signature race expects exactly one live amount; a visit of quantity 3 is changed before and after
signing and taken back; a hospital-wide custom role with `ipd.setup.write` and `role.write` cannot link or unlink.
The three indexes of the two migrations are now declared in `schema.prisma`.

## Follow-ups (not done)

- The visiting doctor sees his patients and waiting lines; there is no screen of his past signed lines.
- A monthly list of signed visits per outside doctor (question 6: payment is outside the system).
- Discharge, when built: record the billing type it used, and decide who discharges an outside consultant's patient.
- Operation prices (out of scope in the plan).
