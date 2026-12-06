# Prescription printing (base: `feature/pharmacy-p2a-prescription-inbox`)

**Title:** `feat(pharmacy): P2a(b) prescription printing (print data route, print page on the existing template, print holders can find prescriptions)`

**Base:** `feature/pharmacy-p2a-prescription-inbox` (stacked: merge the inbox PR first, then change this PR's base to `develop`).

## What this is

A **Print prescription** link in the prescription window, for anyone who holds `pharmacy.prescriptions.print` (for example a receptionist, so the patient can buy outside). It opens `/app/pharmacy/prescriptions/:id/print`, which prints through the hospital's existing **PRESCRIPTION** template: the same document the doctor's side prints (hospital, patient, doctor as completed, medicines, signature). Lines the pharmacy has marked carry the word, for example `[Bought outside]`. The API writes a **PRINT** row to the view log. People with only the print tick can now also find and open prescriptions (they could not print what they could not find).

## Shared files (CODEOWNER areas)

- `print-templates` (API): **no file changes.** The print page only reads the existing template, extra values and logo routes, which need a signed-in person.
- Hardcoded counts in tests and Postman: **none changed** (no print field was added). The `PRINT_FIELDS` list is untouched.
- `schema.prisma` and migrations: **no change** in this PR.
- OPD files: none.

## How to try it (no new migration)

1. Sign in as a pharmacist or the PharmacyAdmin, Pharmacy, Prescriptions. Open a prescription, mark one medicine **Bought outside**, press **Print prescription**: a new tab shows the sheet with `[Bought outside]` after that medicine and the doctor's details and signature as completed. Press Print.
2. As admin, open **Who opened what**: a **Printed** row has your name.
3. Create a role with only the print tick (Administration, Roles) and sign in as that person: the Prescriptions tab shows (search, open, mark, print) but no log and no days field. A person with only the inbox tick sees no Print link and the print page sends them home.
4. Open an expired prescription: it still prints (a copy), but its lines cannot be marked.

## Self-review

| Failure                                  | What stops it                                                                                                                  | Test                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Print data of another branch or hospital | Tenant and branch filter plus forced RLS; a miss is a 404 and writes no log row                                                | Endpoint spec "another branch, another hospital, a draft, a made-up id" |
| Printing with no permission              | `print-data` needs `pharmacy.prescriptions.print` (inbox-only, receptionist and nobody get 403); the page redirects without it | Endpoint spec (who may call), page spec "without the print permission"  |
| A print with no log                      | The PRINT row is written in the same transaction as the read                                                                   | Endpoint spec "one PRINT row per call"                                  |
| Phone or other patient data on the copy  | The route returns no phone; the print items hold only the template fields                                                      | Endpoint spec (no phone), helper spec "never prints a phone number"     |
| A newer doctor profile on an old copy    | The doctor's details are the copy taken at completion; the signature id is that note's                                         | Endpoint spec (doctor print name), page spec (signature)                |
| Replay or refresh                        | Each load logs another PRINT row (honest: it counts page opens); nothing else changes                                          | Endpoint spec                                                           |
| OPD data changed                         | Read only; the OPD snapshot test now also calls `print-data`                                                                   | Endpoint spec "OPD is only read"                                        |
| Bad input                                | Ids are checked (400); an unknown id is a 404                                                                                  | Endpoint spec                                                           |

**Not covered by tests:** a real paper print; very long medicine lists across two pages (the template decides); Playwright (not added).

**Verdict: safe to approve.** The one decision for you: the print tick now also lets a person find and open prescriptions (decision 3 in the decisions file).

## Files changed

| Area    | Files                                                                                                                                                      |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API     | `pharmacy-prescriptions.service.ts` (print data, richer read), `.controller.ts` (print-data route; find/open accept print)                                 |
| Web     | `app/app/pharmacy/prescriptions/[id]/print/page.tsx`, `lib/pharmacy/rx-print.ts`, `rx-inbox.tsx` (Print link), Pharmacy page (tab for print holders), copy |
| Tests   | endpoint spec (+5, matrix updated), print page and helper spec (6), inbox spec (+1), page spec (+1, three old specs adjusted)                              |
| Postman | print-data checks added to `hospigo-pharmacy-prescription-inbox`                                                                                           |
| Docs    | decisions, tracker, CURRENT STATE, CHANGELOG, API reference, pharmacy README                                                                               |

## Module checklist

- [x] Zero hardcoding (copy file, existing print copy reused)
- [x] No new table; the view log stays insert only
- [x] Token never in the browser; the print page is a server page using the session cookie
- [x] Pharmacy imports nothing from `print-templates` (the page uses the web print kit)
- [x] Nothing writes to OPD tables
- [x] Print sheet works on the paper the template sets; the screen part uses the shared print stage

## Tests (before to after)

API 1604 to 1609 tests (121 suites). Web 2200 to 2209 tests (196 to 197 suites).

## Deploy

Nothing to run. No migration.

## Not done

Dosage labels and the pharmacy receipt (with dispensing and billing); a PRINT row at the moment the paper comes out; Playwright.
