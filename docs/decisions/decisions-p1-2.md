# Decisions, Pharmacy P1-2 (suppliers)

Branch: `feature/pharmacy-suppliers`, from `develop` at `33636c0` (merge of PR #72, P1-1). Plan: `docs/modules/pharmacy/Hospigo_Pharmacy_Module_Plan_Revised.pdf`. One branch, one PR. One migration: `20261203110000_pharmacy_suppliers`.

## What was built

1. **Migration.** Table `pharmacy_suppliers`: id, tenant_id, code (unique per hospital), name, contact_person, phone, email, address, gstin (optional text, no format check), drug_licence_no (optional text), active, created_at, updated_at. Forced RLS on tenant_id. Grants: `SELECT, INSERT, UPDATE` to `hospigo_app` (never DELETE), `ALL` to `hospigo_owner`, nothing to HQ, patient or security. Added to the RLS test list (`sampleB.pharmacy_suppliers` in `rls.tenant-hq.security.spec.ts`).
2. **Supplier code (what I chose).** The code is **typed by the person when the supplier is added, unique per hospital, and never changes**: the same as medicines, payment modes, vitals fields and tests. The numbering module is not the pattern for masters: it numbers documents (bills, visits, UHID) per financial year or day. Staff codes are the one generated master code, with their own format screen; a supplier does not need that. Add refuses a code that differs only in letter case.
3. **API** in the `pharmacy-stock` module under `/pharmacy/suppliers`: `GET` list (search by name, code or contact person; filter active; paging), `GET :id`, `POST`, `PUT :id`, and `GET export`. Read needs `pharmacy.masters.read`, changes need `pharmacy.masters.write`, module switch `PHARMACY`. The code never changes; there is no delete (switch off with `active: false`). Audit (`PHARMACY_SUPPLIER_CHANGE`) stores `kind` and field names only. Light checks only: phone (digits, plus, brackets, dash, dot, space, 3 to 30), email (one `@`, no spaces), lengths. GSTIN and drug licence are free text.
4. **Excel** (done in this PR; it was cheap because the import engine already existed): new import type `SUPPLIERS` (columns Code, Name, Contact person, Phone, Email, Address, GSTIN, Drug licence no, Active) and an export `GET /pharmacy/suppliers/export` with the same columns. A blank optional cell, or a blank Active, on an existing supplier leaves it as it is (a new supplier is active). Bad values (phone, email, too-long text, bad Active, formulas, a repeated code) become exceptions and are never saved. The import type row is made by the reference seed, so **run the reference seed on deploy** (no migration is needed for it).
5. **Who may upload suppliers.** The supplier list belongs to Pharmacy alone: `pharmacy.masters.write` opens it, `opd.masters.write` does **not** (unlike medicines, which both may use). A person with only OPD masters rights cannot read the template, upload, see, open, approve, post or cancel a supplier batch, and their upload history does not list one. This is decided in one place (`allowedTypes` in `imports.service.ts`).
6. **Web.** A Suppliers tab next to Medicines on the Pharmacy page (list, search, status filter, Add, Edit dialog, Upload and Download links, help block, all words in `config/staff-copy/pharmacy.ts`). The upload page (`/app/pharmacy/upload`) offers medicines and suppliers. The OPD settings upload screen never offers suppliers.

## Decisions that were not in the task

- Excel import and export were built here rather than as a follow-up (the engine, the template and the tests pattern already existed).
- A supplier has no branch subset: it is one hospital-wide list.
- `ImportsScreen` now hides lists in `IMPORT_PHARMACY_ONLY_TYPES` unless a screen asks for them with `onlyTypes`.
- The Pharmacy page asks for the medicine list and the supplier list together (one wait).

## Self-review (skeptical pass)

| Attack                                                    | Covered?                                                                                                                                                                 |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Wrong tenant (read, change a supplier of hospital B)      | Yes: 404, B unchanged; the same code may exist in both hospitals; a `tenantId` in the body is refused; B's export has none of A's rows                                   |
| Wrong tenant straight at the database                     | Yes: forced RLS, an insert with another hospital id is refused, an update changes 0 rows, moving a row to another hospital is refused, an unset hospital changes nothing |
| Missing permission                                        | Yes: plain 403 on every route for a receptionist and a person with no role; a Pharmacist (read) cannot add or change; module off gives MODULE_OFF                        |
| Replay                                                    | Yes: the same change again writes no audit entry; the same code again is 409                                                                                             |
| Two requests at once                                      | Yes: four creates of one code, exactly one wins; three updates of one supplier all finish with a valid row                                                               |
| Bad input                                                 | Yes: about 20 cases (code, name, text length, phone, email, active, unknown and hospital fields, non-object body, filter, ids)                                           |
| Direct database writes                                    | Yes: the app login cannot delete or truncate; HQ, security and patient hold nothing (checked by role and by a real HQ connection); free-text GSTIN is accepted           |
| Excel attacks                                             | Yes: formulas are exceptions, a repeated code makes both rows exceptions, bad values never saved, an exported name starting with `=` stays text                          |
| An OPD admin reaches the supplier list through the upload | Yes: 403 on template, upload, history, open, rows, approve, post and cancel; medicines and tests stay open to them as before                                             |
| Very long list                                            | Yes: the export reads page by page (2100 rows tested), nothing is cut                                                                                                    |
| Text typed straight into the database (no length checks)  | Not blocked: the API limits the lengths; the database keeps plain text columns (same as P1-1)                                                                            |

Verdict: **safe to approve.**

## Not done

- No stock, purchase, goods receipt or billing. No GSTIN or licence format check (a later decision, when billing needs it).
- No database length checks on the text columns.
