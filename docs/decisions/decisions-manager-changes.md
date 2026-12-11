# Decisions: the manager's changes (10 Dec 2026)

Branch `demo/manager-changes` (from `demo/ui-redesign`). The designs are the `.dc.html` files in `docs/ui-redesign/manager-changes-2026-12/` (kept untracked on purpose). Local commits only, nothing pushed.

## Online booking removed

- Tag **`before-online-booking-removal`** marks the commit just before the removal.
- Removed: the sidebar item, the public `/book/[code]` pages and their component, the `ONLINE_BOOKING` module code from the seed and the showcase hospitals, the `BOOKING` one-time-code purpose, the copy, the CSS, the tests and the docs that named it.
- Kept on purpose: every database table and every Prisma enum value (no drop migration). Old `hospital_modules` rows that point at the module code are ignored by the app (an unknown module code never reaches the menu).
- The `patient-auth` module itself stays (the patient login by one-time code, purpose `LOGIN`). Nothing else uses it yet; it is the start of the patient portal.

## Sidebar

Dashboard, Patients, OPD queue, then the other modules in their old order, for every role. One place decides it (`app/app/layout.tsx`).

## To departments removed (Pharmacy)

The menu item, the page, the `sales/department-summary` endpoint and the "Medicines go to a hospital department" option on New sale are gone. The API now refuses `kind: DEPARTMENT_SUPPLY` and `departmentName` (400). The tables, the `pharmacy.department.supply` permission code and old department bills stay readable (no migration, no permission change).

## Print sizes

- **Patient file label: 102 x 53 mm** (the patient card is now this label): built-in preset `CARD_LABEL`, sample designs `card-classic` and `card-band`, `@page` from the template. Black on white. It prints the hospital and branch (from data), the name in capitals, UHID, gender and age, phone and the registered date. The patient detail answer has a new `createdAt` for the date.
- **Bill and fee receipt: 211 x 147 mm landscape**: new preset `BILL_LANDSCAPE`, the default of `RECEIPT` and `TESTS_RECEIPT`; the OPD receipt fallback page uses `@page { size: 211mm 147mm }`; the pharmacy bill has the print layout `BILL` (old settings `A4` and `A5` print as `BILL`; `TEXT` stays). The shared header, the DUPLICATE stamp, UHID, "Paid by", the thank-you line and the rate excluding GST are kept.
- A hospital that already saved its own template keeps it; it gets the new size by choosing a new built-in design.
- **Direct printing**: the page is loaded in a hidden frame and `print()` is called on it, so no preview page opens in the app. A browser still shows its own print window unless Chrome runs with `--kiosk-printing` (noted in the manual test file).
- The small visit-token slip (80 x 50 mm) was built first and then **removed** by decision (see "Review round 2" below). The token number stays on the fee receipt.

## Screens

- Consultation: patient card, full-width Vitals band (tiles, label above value), full-width Notes with large ruled areas and a **Type | Pen · next** placeholder (no pen input yet), then the Prescription below. Save, complete and queue logic unchanged.
- Register patient: phone first; as soon as 10 digits are typed the existing patient search (this hospital) lists patients with that number (**Already registered?**: Open record, New visit); address order State, City, Address line 1 (= `addressStreet`), Address line 2 (= `addressArea`), Pincode; the City list follows the State. All states and union territories are in ONE file, `apps/web/src/data/india-states-cities.ts` (Karnataka by its 31 districts). No schema change. The old "Cross" address box is no longer shown (its value is kept on an edit).
- Patients list: no "Registered on"; an Actions column with **+** (new visit), a **printer** drop-down (Patient file label, Fee receipt, printed directly) and a **pen** (edit). Every icon button has an `aria-label`. The token and receipt are those of the patient's last visit (new proxy route `GET /api/staff/patients/[id]/visits`).
- After Take cash: one screen with the prints, a Print button each, Print all, and the three navigation buttons (first built as `/app/opd/visits/[id]/done`; see "Review round 2").

## Negative stock

Billing continues when the shelf count is short. Rules:

1. **Migration** `20261210100000_pharmacy_negative_stock` (one new migration; the old ones are untouched; no RLS or grant change). It drops the two checks `pharmacy_stock_batches_quantity_chk` (`quantity_on_hand >= 0`) and `pharmacy_stock_movements_after_chk` (`quantity_after >= 0`), and re-creates the movement trigger function with ONE changed rule: a result below 0 is allowed only for a **SALE** or for stock **added** to a batch that is already negative. **Deviation to know about:** the brief said "relax only the two checks"; the trigger function also refused a negative result (`not enough stock in the batch`), so it had to change as well. Write-offs, expired, supplier returns, transfers out and manual adjustments that lower still refuse to go below 0 (in the engine and in the trigger).
2. **Sale**: a short sale posts a normal SALE movement for the **full** quantity. The shortfall goes into the **same batch a normal sale would use**: not expired AND outside the expiry stop window (the medicine's own `expiryStopMonths`, else the hospital default), earliest expiry first (ties: the older batch); the batch may hold 0 units. It is merged into that batch's line when the sale already takes from it. No such batch (none at all, or all expired or too close to expiry): refused with `NO_SELLABLE_BATCH` (changed 10 Dec, later the same day; it was first "nearest expiry that is not expired"). **Schedule H1 and X**: refused (`STOCK_SHORT_RESTRICTED`). GST-less medicines are still refused. A line that names a batch still needs that batch to hold the units.
3. **Concurrency**: the sale takes the per-medicine-and-branch advisory lock (the same one receipts use, in id order) before it reads the batches, and the engine locks each batch row (`FOR UPDATE`) when it posts. Two sales at once are made in turn; two sales of the last units of an H1/X medicine: one is made, the other is refused.
4. **Receipt**: the normal PURCHASE movement, then (same transaction) two ADJUSTMENT movements per negative batch with the reason "Negative stock cleared by receipt <invoice>": minus on the new batch, plus on the old one, only as far as the receipt covers, nearest expiry first. -10 and a receipt of 100: 90 and 0. -10 and 6: 0 and -4 (still flagged). The preview of the receipt says it before saving (`negativeUnits`, `negativeCleared`, `unitsAfterOffset`).
5. **Returns**: a return puts units back (RETURN, a positive movement); on a negative batch it is allowed to stay below 0 (-10 + 5 = -5). There is no bill cancellation in Pharmacy, so the return is the reversal.
6. **Reports**: stock value leaves negatives out and returns `negative: { medicines, units }`; the dashboard returns `negativeStock.medicines`; the stock overview returns `negativeUnits` and `hasNegative` and has the filter `negative`; a batch status can be `NEGATIVE`. The counter list has `shortfallOk` and an out-of-stock medicine that has a usable batch can be sold (not H1/X).
7. **Screens**: amber notice under the basket line, red negative amount and "Negative stock" badge in the stock list, a dashboard line with **Receive goods**, a note on the stock value report, the info line in the receive window.

### Self-review (attacks)

- Two sales at once: serialised by the medicine lock; the batch row lock backs it. Covered by a spec (not run here, see below).
- Replay of the same sale key: handled before the lock as before; the movements carry the sale's own keys.
- Wrong tenant or branch: every batch query is scoped by tenant and branch, row level security is untouched; a spec tries another hospital's medicine id.
- H1/X: refused in the plan (the engine flag is never set for them). The database trigger still lets any SALE go below 0, so the H1/X rule lives in the sale service (as the register rules already do).
- Stop window: the shortfall batch is outside the expiry stop window like any sale (the engine checks it again with `minExpiry`); expired and near-expiry batches are never used.
- A negative batch that later expires still shows (and is offset by a receipt).
- Not done: stock audits (counts) and transfers ignore negative batches (they only list positive ones); a hospital-wide report of negative history.

## Stock audit with a negative batch (10 Dec 2026, later)

- **Migration `20261210110000_pharmacy_audit_negative_lines`** (after `20261210100000_pharmacy_negative_stock`): drops `pharmacy_stock_audit_lines_system_chk` (`system_units >= 0`) and re-creates `pharmacy_stock_audit_lines_snapshot_chk` without its `count_system_quantity >= 0` part (the "counted and its snapshot are set together" part stays). No table, column, trigger, RLS or grant change. The counted figure keeps its 0 to 1,000,000 limits.
- Starting an audit lists batches below 0 as well as batches above 0 (`quantity_on_hand <> 0`), with the negative number as the system figure. Approval is unchanged: it posts counted minus the figure held when the count was typed. System -10, counted 0 posts +10 (batch 0); counted 4 posts +14 (batch 4). The result is never below 0, so the engine and the trigger accept it. A sale made after the count still gives `STOCK_MOVED_SINCE_COUNT`; a second approval posts nothing.
- The count sheet shows the system figure as a red minus with the "Negative stock" badge.

## Transfers refuse negative stock (10 Dec 2026, later)

- A transfer line for a medicine that has ANY batch below 0 in the sending branch is refused with the reason `NEGATIVE_STOCK` ("... is at negative stock here. Receive the goods first, then send."). The shelf count of such a medicine cannot be trusted until a receipt clears the negative. The whole transfer is refused and nothing is written; other medicines can be sent in their own transfer.
- A negative batch is never sent from (the stock engine only issues from batches above 0); the new check also covers a medicine that has a negative batch AND a positive one.

## Not run on this machine

A Windows Application Control policy now blocks `pgcrypto.dll` of PostgreSQL 16 (`could not load library ... An Application Control policy has blocked this file`), so `hospigo_test` cannot be rebuilt: **no API test that needs the database and no Playwright run could be executed on 10 Dec 2026**, and `npm run dev:reset` was not run. The pure tests (web, the sample-template and rules specs, the negative-stock rules, the showcase data) did run. The database specs (`pharmacy-negative-stock.endpoints.spec.ts`, the updated sales, print and print-template specs) and the Playwright specs (`manager-changes.spec.ts`, `pharmacy-negative-stock.spec.ts`) are written but **unrun**: run `npm test -w @hospigo/api`, `npm run e2e:fresh`, `npm run e2e:stack` and `npm run e2e` once the policy allows the library.

## Review round 2 (10 Dec 2026, later): v2 designs

The approved v2 designs are `RegisterPatient`, `PatientsList`, `NewVisitPaid` and `PatientOverview` (`.dc.html`) in `docs/ui-redesign/manager-changes-2026-12/`; `AfterCash.dc.html` is deleted. One commit per numbered item of the review.

### 3. After Take cash: the same page

- The separate page `/app/opd/visits/[id]/done` is **removed** (it now answers 404). After Take cash the New visit page (`/app/patients/<id>/visits/new`) replaces itself in place: the client calls `router.replace('<same route>?visit=<id>')` (the history entry is replaced, so Back never returns to a form that could bill again) and the SERVER page draws the paid view from the saved visit.
- A reload of `...?visit=<id>` therefore shows the same paid view, never an empty form. The visit must belong to the patient in the address; another patient's visit, or one that does not exist, shows "Visit not found" and no form. The submit itself is unchanged (one idempotency key per attempt, the in-flight guard, the server's idempotent create).
- The paid view: green banner, a locked Visit card (patient, UHID, visit type, symptoms, doctor, a large token, fee, paid, receipt number), the Print card (Fee receipt, Patient file label, a Print button each, Print all (2); direct printing, no preview page) and the three buttons. The doctor's department is not on the visit answer, so only the doctor's name is shown (assumption).

### 2. Print drop-down; Visit token and the registration slip removed

- One component, `components/print/print-menu.tsx`, serves the Patients list (icon button) and the patient page (labelled **Print** button; it replaces "Print slip" and "Print patient card"). The panel is a portal on the page body, fixed under the button (flips upward near the bottom of the window), so a table row never changes height. It closes on a click outside, Escape, a choice, a scroll or a resize; arrow keys, Home and End move between the items; roles `menu` and `menuitem`.
- Items: **Patient file label** (10.2 x 5.3 cm) and **Fee receipt** (21.1 x 14.7 cm, the last visit). The last visit is looked up when the menu opens; with no visit the Fee receipt item is disabled with the hint "No visit yet".
- **Visit token removed**: its slip page and route, its print path, the page CSS, its copy, tests and docs. The token number is printed on the Fee receipt (the fallback receipt page and the `Token` line of the built-in bill designs).
- **Registration slip removed** from the web app: the page `/app/patients/[id]/slip`, the `PatientSlip` component, `slipItems` and their tests and copy. The `REGISTRATION_SLIP` template kind stays in the API and in the Printing designer (removing it needs an enum and data decision); a hospital that designs one can no longer print it. Logged as a follow-up.

### 1. Row action buttons

35 px buttons, 16 px icons, 6 px gap (tokens in `globals.css`); the row padding is the table's 8 px (already so). Labels, tooltips and the role-based visibility are unchanged (a doctor sees only the printer).

### 4. Register patient (the design `RegisterPatient`)

- One full-width card of 12 columns (6 on a medium screen, 1 on a phone) with the blocks **PATIENT** (sections Personal and Contact), **NEXT OF KIN AND REFERENCE** (Relative and Other) and **ADDRESS**. Nothing is collapsed any more. Which fields appear comes from the hospital's field settings (enabled, required, label, order, section); the code only knows the **order and width** of the well-known fields (`config/patients.ts`): Phone, Title, Full name, Gender, Date of birth, Age, Email, Registration date; the address runs State, City, Address line 1, Address line 2, Pincode (the old Cross box is not shown; its value is kept on an edit).
- **Date of birth and Age side by side, no toggle.** The typed digits become `dd-mm-yyyy` (`dd/mm/yyyy` is accepted). A real date works the age out as `20 y 7 m 0 d` and the Age box is read-only; a date that does not exist, or is in the future, is refused when Register is pressed. With no date of birth the Age box takes years and only the age is sent, as before. The age maths (`lib/patients/age.ts`): whole months first, then days; a day the month does not have (29 February, 31 January) counts on the month's last day. Edit uses the same boxes.
- **NEXT UHID box** (top right, register only): new API route `GET /patients/uhid/next` (`patients.registry.write`, the register permission) returns only `{ nextUhidPreview }`. The existing `GET /patients/uhid/start-number` already returned the formatted number but needs `hospital.settings.read`, which reception does not have, and it also shows the running number and reset rule. The box is a **preview**: the server gives the real number when Register is pressed. It is read on the server for the first paint, again when the tab becomes visible and after every registration.
- **Phone match strip** across the top of the form (the existing search by phone): the names with **Open record** and **New visit**; it replaces the old panel at the right.
- **New fields, new migration `20261210120000_patient_registration_fields`.** Checked what exists: only the dev seed of one test hospital had Title, Relation and Relative name (as custom fields); **Consultant existed nowhere**; Referred by, Category, Organisation and Staff number existed only as the one-click "reference set" an Admin presses per hospital. The migration adds all eight as ordinary OPTIONAL custom fields to every existing hospital that does not already have a field with the same code or name (any letters); nothing is overwritten, no table, column, policy or grant changes (RLS untouched). Title is in the Personal section, Relation and Relative name in Relative (the patient label prints that section as "the relative"), the others in Other. New hospitals: the hospital starter has a new option `--registration-fields`, and the showcase (dev data) uses it. Fax and Validity date are not added; Mobile is the Phone field.
- A follow-up fix in the same round moved **Consultant** from the Relative section to Other (the label would have printed it as the relative). The migration was not pushed, so it was edited in place.

### 5. Patient overview (the design `PatientOverview`)

- Header: avatar with initials, name, one line (UHID, gender, age, phone), **New visit**, the **Print** drop-down, **Edit**. Tabs stay Overview, Visits, Bills; **View all visits / bills** switch tabs of the same page (a small React context in `record-tabs.tsx`).
- Cards: Demographics, Contact, Address, Latest visit, Recent bills, Registration, Recent visits (spans two columns), Same phone number (hidden when none), plus "Additional fields" for custom fields the cards do not already show. Rows of well-known fields (Category, Staff number, Consultant, Referred by, Organisation) appear only when the hospital's form has that field.
- **One summary call:** new `GET /patients/:patientId/overview` (`patients.registry.read`), one database transaction, fixed limits (last 3 visits, last 3 bills, 3 other patients with the same phone). Branch scope: the active branch (like the Visits tab); a doctor without billing sees only their own visits. A part the caller may not see is `null` and the page hides that card: visits need `opd.visits.read`; the fee, the bills and the total paid need `opd.billing.read`; the diagnosis of a completed visit needs `opd.notes.read`. Reception never gets a diagnosis or notes (the key is not in the answer), only the symptoms line. Other patients with the same phone are this hospital's, never the same person, active only.
- **Free follow-up note:** shown only while the hospital's free follow-up days are still running after the patient's latest COMPLETED visit in this branch (the same rule the follow-up price uses): "Free follow-up with Dr ... until <date> (hospital setting: N days)". The design shows the note beside a Waiting visit; counting from a completed visit is the rule that really makes a follow-up free, so a visit that is still waiting does not open the note.
- Total paid is paid minus refunded over all of the patient's bills in this branch (not only the 3 listed).

### Assumptions of this round

- The doctor's department is not part of the saved visit answer, so the after-cash page shows only the doctor's name (the Recent visits table has the department because the summary call returns it).
- The note "Doctor wants a slip too? Print it later from the Patients list." of the design was reworded ("Need a copy later? Print it from the Patients list or the patient page.") because there is no slip any more.
- The `REGISTRATION_SLIP` template kind stays in the API and in the Printing designer (removing an enum value needs its own decision). A hospital that designs one cannot print it from the app any more. Follow-up.
- `GET /patients/uhid/next` is under the register permission (`patients.registry.write`), not the settings one.
- The CSS of the age toggle, the in-row print menu, the token slip and the old record grid was removed with the code that used it.

## Pen writing, direct printing and the flowing prints (11 Dec 2026)

Designs: `docs/ui-redesign/manager-changes-2026-12/` (ConsultNotesType, ConsultNotesPen, PenWriting, PatientReport, Prescription).

### Direct printing, no preview pages

- Every document prints from a hidden frame (`printDirect`). The frame loads a **bare print-only page** under `/print/...` (no sidebar, top bar or links): file label, fee receipt, investigation receipt, prescription, patient report. Each page asks for the normal login and the same permission as before. None is in a menu, a back route or a link (a test checks the back rules).
- `printDirect` now says whether it worked (the page must carry `data-print-ready`, and load within 20 s). A failure shows a small message on the same page.
- **Deleted:** the OPD queue Receipt page, the Prescription and Patient report preview pages, the investigation receipt preview and the patient-card preview under `/app`. Callers (Visits list, Bills list, tests screens, consultation, print menu) now print directly.
- **Open point:** the Receipt page held the Symptoms box reception used to correct the symptoms after billing. That box is gone with the page; the component `reception-symptoms-editor.tsx` is kept but not shown anywhere yet (see follow-ups).
- The prescription and the patient report are now one **flowing A5 page** (`ClinicalSheet`): header, doctor and patient once, sections one under the other, empty sections left out, long words break, sections never split, the signature stays with the last section. Paper = the hospital's template for the document (A5 default); the designed boxes of those two templates are no longer used for printing. Header and footer lines come from print values with the codes `header_address`, `header_contact` and `footer_note`.

### Pen writing

- Blocks: Symptoms, Diagnosis, Advice. Each remembers how it was filled (typed or pen); they can be mixed. Follow-up date and the prescription stay typed.
- The writing page replaces the consultation in place (the consultation stays mounted, hidden: nothing is lost). Pointer Events: only `pen` draws; touch never draws and scrolls the page by hand; a mouse draws only with the hospital setting **Allow mouse writing on computers**. Strokes keep x, y, pressure, time; saved as JSON, never as pictures.
- API order: strokes saved first, then a background job converts. Block shows Converting, then text; if it fails or the engine is off the strokes stay and the doctor types. A conversion PENDING for more than 10 minutes reads as FAILED; **Convert again** queues it once more.
- The converted text is written into the old note column (complaints, diagnosis, advice) so search, amend versions and old reports work. Typed text never gets overwritten by a late conversion. Printing a pen block uses the strokes; a typed block uses the text.
- Limits: 2 MB and 50,000 points per block (API and database CHECK; the web route and the API accept a larger body only on the ink route).
- Permissions: ink follows `opd.notes.write` (save, convert, status) and `opd.notes.read`. Reception cannot read ink on the notes screen. **The print-data route (`opd.prints.clinical`, reception and nurse) carries the strokes of a COMPLETED note, because they are what gets printed** (the same people already receive the note text there).
- Audit: `OPD_NOTE_INK_SAVE`, `OPD_NOTE_INK_CONVERT`, `OPD_NOTE_INK_AMEND`: ids, field names, point counts, status and milliseconds. Never the writing or the text.

### Versions (Admin amend)

Table `consultation_note_inks`: one live row per block, history rows with `version_id`. In an amend the API creates the version row, **copies the live ink to a history row, then updates the live row**. The trigger refuses the update unless, in the same transaction, a version row exists (its `xmin` is the current transaction) and a history row holds the old state; history rows are never changed or deleted; nothing is deleted. A conversion finishing on a completed note is allowed only for a row that was PENDING with unchanged strokes. The old `consultations_content_chk` was replaced by the same rule inside `consultations_guard` (a finished note needs text OR pen writing in Symptoms or Diagnosis), keeping the doctor-details copy.

### OCR on our own server

- Provider interface `HandwritingEngine` (like the mail provider); engine `TrocrEngine` (TrOCR small handwritten, ONNX, `onnxruntime-node`, CPU) in a **worker thread**, one job at a time (queue concurrency 1), per-line timeout (`HANDWRITING_LINE_TIMEOUT_MS`, default 20 s). No outside call at runtime.
- Model folder from `HANDWRITING_MODEL_DIR`. `npm run ocr:install -w @hospigo/api` downloads once (on a PC with internet) and checks every big file against the SHA-256 the publisher lists, then writes `SHA256SUMS`; the API checks that file when it starts to use the engine. To use an offline server: copy the whole folder by hand and set the variable there. `npm run ocr:check -w @hospigo/api` is the real-engine check (CI never downloads a model; tests use a fake engine).
- Model licence: TrOCR is published by Microsoft under the MIT licence (the ONNX conversion by Xenova follows it). Confirm on the model card before shipping to a hospital.
- Limits: English/Latin script only; one line at a time; accuracy on fast doctor handwriting is fair, which is why the text is always editable. Speed per line was not measured by me (estimate 1 to 3 s on a normal CPU).
- Hospital switch **Convert pen writing to text** (opd_settings.handwriting_conversion, default on). If no model is installed the switch is disabled in Settings with a message.

### Follow-ups after merge (11 Dec 2026)

- **(a) Counter list `canSell`.** The pharmacy counter list must show `canSell: false` when the only unexpired stock of a medicine is inside the expiry stop window (today `sellableUnits` ignores the window, so it says `true` while the sale itself is refused with NO_SELLABLE_BATCH). The spec that states the rule, in `pharmacy-negative-stock.endpoints.spec.ts`, is marked `it.failing`; it stays until this is fixed and turns red when the behaviour is fixed, so the marker is removed then.
- **(b) "Negative stock" filter chip on the stock batches list.** The batches list hides negative batches under its default filter `available` (they show under `all`). Add a "Negative stock" filter chip. Needs a design first; no code until then.
- **(c) e2e not run.** The Playwright e2e specs (`e2e/`) were not run for this work (they need the dev servers). Their paths for the receipt were updated to the `/print/...` pages by hand and are unverified.
