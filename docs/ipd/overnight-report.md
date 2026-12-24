# Overnight run: IPD Phase 2 and Phase 3 (23 Dec 2026)

Both phases are built and committed. Nothing is pushed, merged or rebased. Your dev database was not touched. Phase 4 and later were not started.

## Read these first

1. **A wrong admission cannot be undone.** There is no cancel and no discharge yet, so that patient stays admitted and cannot be admitted again. Decide before anyone uses it for real.
2. **The screens have not been opened in a browser.** They are covered by screen tests only. The admission slip has not been printed, and neither new Postman collection has been run.
3. **The design file did not contain the IPD screens you listed** (it holds the pre-op checklist and operative notes sheet). I built from your written scope in the look of the existing pages.
4. **Another session shared this folder.** When your message arrived I was on `feature/ipd-p1-foundations` with my work intact. I recreated `feature/ipd-p2-wards-beds` and rebuilt `hospigo_test` before the first API test run.

## Built

### Phase 2 (feature/ipd-p2-wards-beds)

- Room categories with rate per day; rate history is append only; a new rate starts today or later.
- Wards and rooms (Anyone, Male only, Female only), numbered beds, many rooms at once (all or none).
- The five Inpatient amounts per branch.
- IPD setup screen and a bed board with room category filters.
- Example set of 70 beds in the development seed only (`dev:reset`). The hospital starter creates none.

### Phase 3 (feature/ipd-p3-admissions)

- New admission, with a bed or on the waiting list. IP number given at confirm.
- Bed board with patients, waiting list, "Mark cleaned".
- Transfer, with bed history that cannot be changed.
- Admissions list with filters and search, patient file, dashboard counts, A5 admission slip.
- The Phase 2 "has had a patient" check is real now.

## Migrations

1. `20261226100000_ipd_wards_beds`
2. `20261226110000_ipd_admissions`

Both add forced row level security and the OPD grant pattern. No grant for HQ or patient logins, no DELETE, no new role, no new permission code, no pushed migration changed.

## Tests

| Run                                                | Result       |
| -------------------------------------------------- | ------------ |
| API, end of Phase 2                                | 2425 of 2426 |
| API, end of Phase 3                                | 2441 of 2442 |
| Web, end of Phase 3                                | 2846 of 2846 |
| Type check, lint, Prettier on `apps` and `postman` | pass         |

The one API failure both times is `radiology-reception-orders.endpoints.spec.ts`: it asks for the UTC date, so it fails between midnight and 5:30 am India time. It is older than this work and I did not change it.

Each phase then had a read-only adversarial review with a second pass to refute it. Fixed before committing:

- **Phase 2:** a corrected future rate still showed the old figure; "Try again" could save zeros over the stored amounts; a dead number series link for a branch Admin; and smaller screen faults.
- **Phase 3:** a transfer from an old screen could move a patient twice; a role with only the board permission saw patient names; choosing a bed was logged as opening the bed board; a repeated request could answer "bed taken"; a time typed without seconds was refused; search did not find "ward, bed 3"; a half typed date was saved as "now"; details typed for one patient carried over to the next.

## Decisions I took (change any of them)

- A patient can have one active admission in the whole hospital, not one per branch.
- Male only and female only wards also refuse "Other" and not recorded.
- "Admitted at" and transfer time: up to 30 days back, never in the future.
- Required: patient, source, consultant, admission reason, transfer reason. Attender, referred by, insurer and policy are optional.
- The IP number year follows the moment of confirming, not a backdated time.
- Names on the bed board need `ipd.admissions.read`; `ipd.board.read` alone shows free or taken.
- Doctors have no `ipd.board.read`, so no dashboard or board; they read the list and patient files.
- IPD setup is a screen under Inpatient, not a Settings section.
- A switched off category takes no new ward; its existing wards stay in use.
- "Remove" hides a row (`removed_at`); nothing is deleted.
- The slip is a fixed A5 page. A designable template needs a new print document type.

## Skipped, and why

- **Deposit, billing, discharge, insurance:** later phases.
- **Excel export** of wards or admissions: not asked for.
- **Editing or cancelling an admission:** not in the scope (see "Read these first").
- **Playwright sweep entries and `docs/ui-sweep/ROUTES.md`** for the new pages: not added, and the browser tests were not run.

## Limits

- Patient search on New admission needs the OPD module and `patients.registry.read`. A branch with Inpatient on and OPD off cannot search patients. Changing that is a permission decision.
- Changing the IP number reset rule also needs OPD on.
- Typed dates and times use the web app's hospital time zone setting; the API uses the hospital's OPD time zone. They must be the same, as for offers today.
- A screen reached with the browser's Back button can show old data until refreshed.

## What you must do for your dev database

The API will not start in development until the migrations are applied.

**Choice A, fresh data (wipes your dev database).** Gives the roles their codes, the IP series and 70 example beds:

```powershell
npm run dev:reset
```

**Choice B, keep your data.** Run in this order:

```powershell
npm run prisma:migrate -w @hospigo/api
```

```powershell
npm run prisma:seed -w @hospigo/api
```

```powershell
npm run roles:upgrade -w @hospigo/api -- --apply
```

Once per hospital, with its code in place of `CODE` (creates the IP number series):

```powershell
npm run hospital:starter -w @hospigo/api -- --hospital CODE
```

Then tick the `ipd.*` permissions on the Receptionist, Nurse and Doctor roles on the roles screen, and add room categories and wards in Inpatient, IPD setup.

Restart the API and web servers afterwards.

## Commits

```
7da2b78 docs(ipd): record the admission step and add its Postman collection
7e71bf3 feat(ipd): add new admission, the bed board with patients, transfers, the patient file, dashboard and admission slip
7c3472c feat(ipd): add admission, bed allotment, transfer, cleaning, list and patient file endpoints
7714126 feat(ipd): add the tables for admissions and bed history, and being cleaned on a bed
51046ff docs(ipd): record the wards and beds step and add its Postman collection
ed95ee5 feat(ipd): add the IPD setup screen and the bed board
a327136 feat(ipd): add the setup and bed board endpoints, with example rooms in the development data
bc3da94 feat(ipd): add the tables for room categories, rates, wards, beds and Inpatient amounts
cee87eb fix(ipd): take ipd.discharge off the floor permissions, so only a holder can give it
f8f94ad test(postman): count the three money series without the IP numbers row
47d82d3 feat(ipd): add the IP number series (IP_ADMISSION), as 2026/0409
5a7a9f8 feat(ipd): add the 20 Inpatient permissions, the role starting sets and the menu gate
0bd61a7 feat(ipd): add the Inpatient words to terminology so a hospital can rename them
```

## git status --short

```
?? docs/ipd/
?? docs/plans/pr-merge-2026-12/
?? docs/ui-redesign/API-inventory.csv
?? docs/ui-redesign/CLAUDE_IMPLEMENTATION.md
?? docs/ui-redesign/Hospigo.html
?? docs/ui-redesign/README.md
?? docs/ui-redesign/Screen-inventory.csv
?? docs/ui-redesign/data.json
?? docs/ui-redesign/ipd/
?? docs/ui-redesign/review-round-2-diff.txt
```

## git log --oneline: feature/ipd-p2-wards-beds

```
51046ff docs(ipd): record the wards and beds step and add its Postman collection
ed95ee5 feat(ipd): add the IPD setup screen and the bed board
a327136 feat(ipd): add the setup and bed board endpoints, with example rooms in the development data
bc3da94 feat(ipd): add the tables for room categories, rates, wards, beds and Inpatient amounts
cee87eb fix(ipd): take ipd.discharge off the floor permissions, so only a holder can give it
f8f94ad test(postman): count the three money series without the IP numbers row
47d82d3 feat(ipd): add the IP number series (IP_ADMISSION), as 2026/0409
5a7a9f8 feat(ipd): add the 20 Inpatient permissions, the role starting sets and the menu gate
0bd61a7 feat(ipd): add the Inpatient words to terminology so a hospital can rename them
```

## git log --oneline: feature/ipd-p3-admissions

```
7da2b78 docs(ipd): record the admission step and add its Postman collection
7e71bf3 feat(ipd): add new admission, the bed board with patients, transfers, the patient file, dashboard and admission slip
7c3472c feat(ipd): add admission, bed allotment, transfer, cleaning, list and patient file endpoints
7714126 feat(ipd): add the tables for admissions and bed history, and being cleaned on a bed
51046ff docs(ipd): record the wards and beds step and add its Postman collection
ed95ee5 feat(ipd): add the IPD setup screen and the bed board
a327136 feat(ipd): add the setup and bed board endpoints, with example rooms in the development data
bc3da94 feat(ipd): add the tables for room categories, rates, wards, beds and Inpatient amounts
cee87eb fix(ipd): take ipd.discharge off the floor permissions, so only a holder can give it
f8f94ad test(postman): count the three money series without the IP numbers row
47d82d3 feat(ipd): add the IP number series (IP_ADMISSION), as 2026/0409
5a7a9f8 feat(ipd): add the 20 Inpatient permissions, the role starting sets and the menu gate
0bd61a7 feat(ipd): add the Inpatient words to terminology so a hospital can rename them
```
