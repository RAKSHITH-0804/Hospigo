# Decisions, Pharmacy P1-1 (medicine master)

Branch: `feature/pharmacy-medicine-master`, from `develop` at `3799fe1` (merge of PR #71, P1-0). Plan: `docs/modules/pharmacy/Hospigo_Pharmacy_Module_Plan_Revised.pdf`. One branch, one PR. One migration: `20261203100000_pharmacy_medicine_master`.

## What was built

1. **Migration.** Enum `medicine_schedule` (NONE, H, H1, NARCOTIC). New columns on `medicines`: `strength`, `unit`, `pack_size` (integer, at least 1, default 1), `manufacturer`, `schedule` (default NONE, a label only), `hsn_code` (optional text, no GST rate), `reorder_level` (integer, at least 0, default 0, hospital-wide). Existing rows get the defaults. Two CHECK constraints (`pack_size >= 1`, `reorder_level >= 0`). The table-level grants already covered new columns; they are restated in the migration.
2. **Branch subset (decided by Rakshith).** Lab tests do **not** have a branch subset: `charge_items` is one hospital-wide list and there is no branch table for it. So the plan wording "same as lab tests" had no pattern to copy. Decision: a new table `pharmacy_branch_medicines` (tenant, branch, medicine, `enabled`), **opt-out rows**: no row means the medicine is on in every branch; a row with `enabled = false` hides it in that branch. New medicines and Excel uploads need no extra step. Composite foreign keys make a branch or medicine of another hospital impossible. Forced RLS, `SELECT, INSERT, UPDATE` for the app login (never DELETE), `ALL` for the owner, nothing for HQ, patient or security.
3. **Allowed units** are a fixed list in API config (`pharmacy-medicines.config.ts`), sent in the answer of `GET /pharmacy/medicines` together with the schedules and the branches. The web only has the words for each code (`config/staff-copy/pharmacy.ts`); a code the web has no word for shows as the code.
4. **API** in the `pharmacy-stock` module under `/pharmacy/medicines`: list (search name or code, filter active, schedule, enabled in a branch, paging), get one, create, update, switch a branch, export. Read needs `pharmacy.masters.read`, changes need `pharmacy.masters.write`, module switch `PHARMACY`. The code never changes (a different code is `CODE_CANNOT_CHANGE`; the same code is accepted). Nothing is deleted (there is no delete route), only switched off. Audit (`PHARMACY_MEDICINE_CHANGE`) stores `kind` and field names only.
5. **Excel.** The MEDICINES upload has seven new optional columns (Strength, Unit, Pack size, Manufacturer, Schedule, HSN code, Reorder level). An old five-column file works unchanged. For the new columns a blank cell, or a column the file does not have, leaves an existing medicine as it is (a new medicine gets the default); bad values (unknown unit or schedule, pack size below 1 or not whole, negative or fractional reorder level, too-long text, formulas) become exceptions and are never saved. A new export `GET /pharmacy/medicines/export` writes the same columns as xlsx (text is always stored as text, never as a formula; it has no row limit and reads the list page by page).
6. **Shared upload permission (approved).** The import routes now use the new `@RequireAnyPermission` (opd.masters.write OR pharmacy.masters.write, each with its own module switch). The service then decides per list: `opd.masters.write` may use every list as before; a person with only `pharmacy.masters.write` may use MEDICINES and nothing else (templates, upload, list, open, approve, post and cancel of a batch of another type are 403). Their upload history shows medicine batches only.
7. **Web.** The Pharmacy page has tabs; the Medicines tab shows the list with search, status, schedule and branch filters, Add, Edit (with the per-branch switches), an Upload link (to `/app/pharmacy/upload`, the shared upload screen offering medicines only), a Download link and a help block. The first page is fetched on the server. Without `pharmacy.masters.read` the page keeps the P1-0 empty state.

## Decisions that were not in the task

- **Case-insensitive duplicate check on Add** (`pcm500` is refused when `PCM500` exists), because two codes that differ only in letter case would confuse people. The Excel upload still matches codes exactly, as before.
- **"Blank means unchanged" applies to the new columns only.** The five old columns keep their old behaviour (a blank Composition or Form clears it; a blank Active means Yes), because changing that would change what existing uploads do.
- **A Pharmacy-only person who calls an upload route on a branch where Pharmacy is off** gets a plain 403 when OPD is on there (`MODULE_OFF` is said only when every way in is off).
- **Branch switches** are limited to the branches the caller holds `pharmacy.masters.write` on (module on). A Branch Admin cannot switch another branch; a hospital-wide admin can.
- **Doctors' medicine picker (OPD) is unchanged**: it still shows every active medicine of the hospital, whatever a branch has switched off. The branch subset is for Pharmacy (stock, sales) from P1-3 on.
- **`SettingsHelp`** takes an optional `page` so a module can bring its own help text; the labels stay shared. **`ImportsScreen`** takes an optional `onlyTypes`.
- **Existing browser test changed on purpose:** `pharmacy-landing.spec.ts` expected the empty Pharmacy home for a Pharmacist; a Pharmacist has `pharmacy.masters.read`, so the Medicines tab shows instead.

## Self-review (skeptical pass)

| Attack                                                     | Covered?                                                                                                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Wrong tenant (read, change, switch a branch of hospital B) | Yes: 404 for B's medicine, 400 for B's branch, no row made; the same code may exist in both hospitals; a `tenantId` in the body is refused                                     |
| Wrong tenant straight at the database                      | Yes: RLS (forced) on both tables, composite foreign keys refuse another hospital's branch or medicine, an insert with another hospital id is refused, an update changes 0 rows |
| Missing permission                                         | Yes: plain 403 for a receptionist and a person with no role on every route; a Pharmacist (read) cannot add, change, switch or upload; module off gives MODULE_OFF              |
| Replay                                                     | Yes: the same change again writes no audit entry; the same branch switch again keeps one row; the same code again is 409                                                       |
| Two requests at once                                       | Yes: four creates of one code, exactly one wins; three updates of one medicine all finish with a valid row; three first-time switches of the same branch leave one row         |
| Bad input                                                  | Yes: 20+ cases (code, name, text length, unit, schedule, pack size, reorder level, active, unknown and hospital fields, a non-object body, filters, bad ids)                   |
| Direct database writes                                     | Yes: pack size 0 or below, negative reorder level and an unknown schedule are refused by the database; the app login cannot delete; HQ, security and patient hold nothing      |
| Excel attacks                                              | Yes: formula cells are exceptions; text starting with `=` is exported as text; bad values never saved; a Pharmacy-only person cannot reach the OPD lists                       |
| A person reaches another list through the shared upload    | Yes: 403 on template, upload, history, open, rows, approve, post and cancel of a TESTS or DOCTOR_FEES batch                                                                    |
| Unit text typed straight into the database                 | Not blocked: `unit` is text and the allowed list lives in the API (same as `charge_items.modality`'s words). Only the API writes it                                            |

Verdict: **safe to approve.** One thing to know: a medicine's code is matched case-insensitively on Add but exactly in the Excel upload.

## Not done

- No stock, supplier, purchase or billing (P1-2 onward). No GST rate. Schedule is a label only.
- The doctors' picker does not look at the branch subset (see above).
- No database length checks on the new text columns (the API limits them).
