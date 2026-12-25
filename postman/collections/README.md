# Postman collections

One collection per step (3d to 8c). Import a collection and press **Run collection**. Every request
has checks; a green run is the proof for the step.

**No secrets in here.** Passwords, tokens and keys are never stored in a collection: every login uses
a `{{variable}}`. The environment file (with the demo passwords from `.env` and `dev-accounts.md`) is
**never committed** (`*.postman_environment.json` is git-ignored). Keep it on your own PC.

Variables each collection needs in your environment (names only):

- `baseUrl` (the API, for example `http://127.0.0.1:3000`)
- the passwords of the demo logins the collection uses, for example `receptionPassword`,
  `superPassword`, `nursePassword`, `doctorPassword`, `branchAdminPassword`, `southPassword`
  (open the collection, tab Variables, to see which ones it reads)

The 11 **Pharmacy** collections (`hospigo-p1-0-pharmacy-access` and `hospigo-pharmacy-*`) hold no hospital, branch code or login: `branchCode` and the emails are collection variables with the Nandavana defaults (same method as the OPD collections), the passwords (`staffPassword`, and `superadminPassword` for access, suppliers and medicines) come from the environment. So they run on `Hospigo Local` as it is; for the isolated stack import `postman/environments/hospigo-isolated.postman_environment.json` (no secrets, overrides with the Lakeshore values). Their data starts with `MT-` and is new on each run.

Exact steps, the environment files, the run order and the 65-second spacing: `docs/guides/postman-run.md`. The tiny PNG used by 7e is `postman/fixtures/logo-64.png` (run Newman from the repository root).
Before adding a collection, scan it: no `eyJ` tokens, no `Bearer <literal>`, no password literals.

## Rate limit on login

The login endpoints allow about 20 requests per minute per address, and every collection logs in
several times. Run collections **one at a time**, or wait a minute between them. A `429` on a login
request means this; it is not a bug.

## Notes on shared dev data

- Collection 7 (reports and print templates) removes any leftover receipt template at branch and
  hospital level in its Setup folder, so it runs on a dev database that has been used by hand.
- Collection 7e accepts a hospital that already has a logo (logos cannot be deleted).
- The older "Patients registry v2 (P2 Step 3a)" collection is not in this folder (it was never
  committed); it needs a pasted token and is replaced by the patient checks in 3d and 4a.

## One file for all of Phase 2

`hospigo-phase2-all.postman_collection.json` holds all 14 collections above as folders (557
requests), in order. Import it and press **Run collection** once; logins are throttled by a
collection script, so a full run takes a few minutes and never hits the 429. Rebuild it after any
collection changes with `node scripts/build-postman-phase2.mjs`. Do not edit it by hand.
It is **frozen as Phase 2**: new modules do not go into it. A module collection is named
`hospigo-<module>-*.postman_collection.json` (for example `hospigo-pharmacy-sale...`) and runs on its own.

`hospigo-radiology.postman_collection.json` (Radiology R0 to R7) runs on the development database `hospigo` (Nandavana, after `npm run dev:reset`): the whole path of a scan from the doctor's order to the report, WhatsApp (dev driver), and the admin totals. Environment: `baseUrl` and `staffPassword` only; the emails and branch code are collection variables. Each run adds one patient, visit, bill and report named `MT-<run id>` (append only, nothing is deleted).

`hospigo-ipd-setup` and `hospigo-ipd-admissions` run on the development database (Nandavana): environment `baseUrl`, `superadminPassword`, `staffPassword`. The setup one removes what it made; the admissions one leaves `MT-` patients admitted (there is no discharge yet).

The IPD money collections (`hospigo-ipd-charges`, `-deposits`, `-refunds`, `-tally`, `-alerts`) use the same environment. Each admits its own `MT-` patient; money rows are append only and stay. The alerts one changes the branch's alert amount and puts it back.

`hospigo-approvals` (same environment, plus `branchAdminPassword`) shows the waiting numbers, a refund by one Admin with its limit and the two-person rule. It refunds what it took, cancels its admissions and puts the limit back.

`hospigo-money-guards` (same environment) shows the two refusals: an admission time moved back into another patient's stay, and a change that would leave discounts above charges. Each run adds its own `MT-` rooms and patients, cancels the admissions and switches its rooms off.

`hospigo-ipd-orders` (same environment) orders a lab test and a scan from an admission, tries the double-bill stops, cancels and marks not done; every charge is reversed. It needs Radiology on.

`hospigo-ipd-earlier-results` (environment `baseUrl`, `superadminPassword`, `staffPassword`; needs Radiology) pays for a scan and a lab test at OPD, reports the scan, admits the patient and reads "Results from before this admission". Each run adds one `MT-` patient; its bills stay.

`hospigo-procedure-items` (same environment) adds, prices and switches an inpatient procedure, puts one on a tally and marks a test not taken. It does not move a lab test, which cannot be undone.

`hospigo-hospital-numbers` (environment `baseUrl`, `superadminPassword`, `staffPassword`) checks the two numbers a hospital sets itself: how far back an admission may be dated, and when a wait is long. It puts both back.
