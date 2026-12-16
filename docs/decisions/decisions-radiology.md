# Decisions: Radiology (16 Dec 2026)

Plan: `docs/modules/radiology/plan.md`. Local commits on three stacked branches, nothing pushed. This file grows with each branch.

## PR1 (`feature/radiology-r0-r2`): R0 scaffold, R1 catalogue, R2 orders

### Decided while building (not in the plan, or different from it)

- **Admin permissions.** Pharmacy does not exclude any of its codes from Super Admin or Admin, so they already receive every Pharmacy code. Radiology does the same, and only `radiology.report.replace` is added to both exclusion lists. The existing roles spec lists were updated deliberately.
- **A fourth starting set, `RADIOLOGY_COUNTER`** (dashboard, orders, bills), so a reception person can be made a Radiology counter in one click. Billing still needs the OPD collect permission until R3 decides otherwise.
- **The modality check stays in the API.** `charge_items_modality_chk` only demands a modality text of 1 to 40 characters, so the three new kinds (Mammography, DEXA, Fluoroscopy) needed no database change. The single list is `RADIOLOGY_MODALITY_CODES` in `radiology.config.ts`; `masters-admin` reads it from there.
- **No separate scan search for doctors.** The doctor's Tests box already searches the tests list; it now asks for `withCategory=true` and marks a scan with "Scan · X-ray". A second box would have clobbered the doctor's tests because the save replaces the whole set.
- **Minimal touches of other modules** (regression test: `opd-investigations.regression.endpoints.spec.ts`):
  - `investigations.service.ts`: a `TestScope` (`ALL`, `LAB_ONLY`, `RADIOLOGY_ONLY`). Default `ALL` is what OPD did before. When Radiology is on for the branch the OPD pending list and the OPD bill use `LAB_ONLY`, so the lab desk never bills a scan; Radiology uses `RADIOLOGY_ONLY`. A hospital that never switched Radiology on behaves exactly as before.
  - The test search and the visit's tests list take an optional `withCategory=true`; without it the answers are key for key the same as before.
  - `imports`: one new list type `RADIOLOGY_SCANS`, opened by `radiology.import` only (not by `opd.masters.write`).
  - `indigo`: two routes (`GET` and `PUT /indigo/hospitals/:id/radiology/modalities`) in their own controller and service; permission `hq.modules`, hospital must hold the Radiology module, audited.
  - `staff.config.ts`, `app.module.ts`, `system-roles.ts`: one-line registrations.
- **Indigo's switch** writes through the hospital's own database door (the HQ database role has no grant on Radiology tables), like the starter masters.
- **Prices.** A scan's price is set through the existing OPD price history (`PricesService.changeChargeItemPriceInTx`): a new price is a new version, an unchanged price makes none, bills keep the price they were made at.
- **Contrast and film counts** change in ONE conditional `updateMany` (the database row lock queues two corrections; a change that would go below zero changes nothing), then a move row is appended. No raw SQL (the safety-net scan forbids it).
- **Low stock** means: active, a level above 0, and count at or under the level. A level of 0 never alerts.
- **Sidebar.** Radiology has its own page `/app/radiology` and its own sidebar mode; the "Lab and radiology" placeholder (`/app/lab`, module LAB) is unchanged. A person who holds only Pharmacy and Radiology permissions no longer sees the shared IPD and Lab placeholders.
- **Settings.** A new group Radiology: Scans and prices, Contrast and film, Upload scan list. A person with a Radiology set-up permission reaches them without `hospital.settings.read` (like the Pharmacy Admin).
- **Dev data (`npm run dev:reset`).** Nandavana gets four invented Radiology people (a radiologist, a technician, a counter and an admin), the kinds X-ray, USG, CT and MRI, five scans with prices (the chest and knee X-rays and the abdomen ultrasound of the tests list are moved to Radiology), and four contrast and film items per branch. No order, bill or report is invented. The real-hospital starter script creates nothing for Radiology.

### Self-review (permissions, RLS, migrations, money)

Attacked and covered by tests: no token (401), no Radiology permission (403), module off for the branch even with every code (403), another hospital's scan or item (404), another branch's stock, a technician and a counter person writing the catalogue (403), the HQ routes with a hospital token (401), an admin uploading a lab list (403), unknown or hostile input (unknown field, bad code, markup in a name, negative or decimal price), the same code in another letter case, two corrections at the same moment (five at once, balances chain), a count below zero, an adjustment without a reason (also directly in the database), UPDATE, DELETE and TRUNCATE on the move history (refused by triggers), RLS from the application door (nothing visible without a tenant), audit rows holding ids and numbers only.

Not covered here (later steps): refund after a scan is done, consent before the scan, report file rules, report views, WhatsApp.

### What this branch does not do

Billing a scan (R3), the work list (R4), reports (R5), sharing (R6), totals (R7). Until R3 lands, a scan ordered in a hospital that has Radiology on waits on the Radiology list and cannot be billed anywhere (the lab desk skips it by design).

## PR2 (`feature/radiology-r3-r5`): R3 billing, R4 work list, R5 reports

### Answer to the open question (decided by the builder, as instructed)

The Radiology counter bills with `radiology.bills.collect` ALONE (no OPD collect permission). `InvestigationsService.billInvestigations` checks `radiology.bills.collect` (module RADIOLOGY) when its scope is `RADIOLOGY_ONLY` and `opd.billing.collect` (module OPD) otherwise. Only the Radiology controller can ask for `RADIOLOGY_ONLY`; the OPD routes never do. The regression spec was extended: a Radiology-counter-only person gets 403 on the OPD lab bill, the lab bill still needs the OPD code, and a lab bill creates no scan work item. The Counter starting set no longer says it needs the OPD code.

### R3: billing and payment

- **One billing system.** `RadiologyBillingService` calls the OPD bill code (bill, lines, receipt, payments, ledger by trigger, number series, idempotency) with a hook `afterBilled` that runs in the SAME transaction and writes one `radiology_studies` row per paid scan (status BILLED). Nothing in the request can set a price, a discount or a total (a wrong `expectedTotalPaise` is refused with PRICE_CHANGED and nothing is written; unknown price fields are never used).
- **Change to OPD billing (minimal):** a hook parameter and the collect-permission switch above. OPD passes no hook and behaves as before (regression spec).
- **Bill list and receipt.** `GET /radiology/bills` (paged, search by bill number, name or UHID), `GET /radiology/bills/:id`, `GET /radiology/bills/:id/print-data`. Every print is audited; a later print is marked DUPLICATE. The receipt is a bare page under `/print/radiology/bills/:id/receipt` printed from the hidden frame (direct printing, no preview page). It uses an own receipt layout (not a new `PrintDocType`, which would touch a CODEOWNER file).
- **No refund once the scan is done.** The database refuses it: a trigger on `refund_requests` and on `refunds` raises a check violation when any scan of the bill is DONE or REPORTED, so a request made earlier cannot be approved after the scan was done. The OPD refund code already turns a check violation into a clean 409 `RULE_REFUSED`; `opd-refunds` was NOT touched, so that route shows its generic "the situation just changed" sentence. The clear sentence "Scan is done, refund not allowed" is shown on the Radiology bill list and bill answers (`refundBlocked: true`). **Limit:** the whole bill is blocked as soon as ONE of its scans is done (the refund request has no per-scan figure).
- **The scan record.** `radiology_studies` moves forward only (BILLED, IN_PROGRESS, DONE, REPORTED), its identity columns never change, it is never deleted, and a finished scan's technician, time and contrast answer cannot be rewritten (trigger). `pacs_ref` is the only room left for PACS.

### R4: technician work

- **Work list** `GET /radiology/studies` (paid scans, oldest first, `status=BILLED,IN_PROGRESS` by default, search, paged). No money on it. Readers: `worklist.read`, `report.upload` or `report.read`. Writers: `scan.perform` only.
- **Consent first.** `POST /radiology/studies/:id/consent` writes one append-only row per scan (the written note stays in the record, never in the audit). Contrast (`contrastUsed = true`) is refused by the service AND the database when the scan's profile says contrast is not possible or no consent row exists.
- **Start and done** are ONE conditional update on the status, so two clicks or two technicians cannot both win. A scan can be finished without a start. Done takes the contrast and film used: each line is one conditional decrement (never below zero, even with two scans at once), one `USAGE` stock move and one usage row pointing at it; the whole step is one transaction, so a refusal (`NOT_ENOUGH_STOCK`) changes nothing. Contrast stock is used only when contrast is used with a consent. The answer lists the items that are now running low.

### R5: reports

- **File rules** (`report-file.ts`, constants in `REPORT_LIMITS`): the real type is read from the bytes. PDF: `%PDF-` start, `%%EOF` near the end, refused when encrypted or holding `/JavaScript`, `/JS`, `/Launch`, `/EmbeddedFile` or `/RichMedia`. Word: a zip with `[Content_Types].xml` and `word/document.xml`; every part is really unpacked under a hard limit (a small stated size hiding a big file is refused), encrypted parts, macros (`vbaProject`, macro-enabled content type), embedded or ActiveX parts and external template links are refused. An old Word file (OLE2, which is also how an encrypted .docx looks) is refused; `.doc`, `.dot`, `.docm`, `.dotm`, `.dotx` and `.rtf` names are refused with their own reason; the file name must match the real type. Limit 10 MB (a constant, like the other upload limits). The type the browser sends is never looked at.
- **Storage.** `StorageService` under the hospital's own prefix, key `radiology/reports/<study>/<uuid>.<ext>` (no file name in the key), original kept, nothing in the database but the key, type, size, sha256 and the shown file name. The file is written first and removed again if the record cannot be saved.
- **Versions.** `radiology_reports`: versions 1, 2, 3 without gaps (trigger), one current version per scan (partial unique index), the only change allowed afterwards is an older version stopping being current, never deleted; version 2 and later need a written reason (check). A report is added only to a scan that is DONE, and the scan becomes REPORTED (a scan cannot be REPORTED without a current report: trigger). Two reports for the same scan at the same moment queue on the scan's row.
- **Who.** First report: `report.upload`. Replace: `report.replace` (Radiologist only; the Super Admin and Admin do not get it). Versions list: `report.read` or `report.upload`. Open: `report.read`.
- **Viewing.** `GET /radiology/reports/:id/file` streams the file with `Cache-Control: no-store`, `nosniff` and a sandbox CSP. A PDF is shown inline, a Word file is an attachment. Every opening writes a row to `radiology_report_views` (append only) and an audit row (version and kind only). The browser reaches it through a Next route handler with its cookie; no token is ever in an address.
- **Typed templates later.** `format = 'TEMPLATE'` (no file) is allowed by the table now.

### Self-review (money, RLS, tokens, file upload)

Attacked and covered by tests: wrong tenant and wrong branch on every route, replay of the same bill key (same bill, one work item), the same key for other scans (409), two clicks at the same moment, two keys for the same scan at the same moment (one wins), a lab test on the scan bill and a scan on the lab bill, short and split payments, a forced price or discount in the body, a refund asked before and approved after the scan was done, a status moved backwards or deleted in the database, contrast without consent (service and database), contrast on a scan that cannot use it, usage above stock, two scans competing for the last unit, finishing the same scan twice at once, items of another hospital or branch, hostile usage input, uploads of renamed programs, old Word, macro Word, encrypted files, zip bombs, PDFs with scripts or a launch action, cut-short PDFs, empty, no and oversized files, path tricks in the file name, replacing by a non-radiologist (including a real Admin with every other code), a replacement without a reason, two replacements at once, opening by people without the code, another hospital opening a report, every opening logged, and a database that refuses a report on a scan not done, a gap in versions, a second current version, any change to a version and any delete.

Not covered by an automated test here: a real browser upload (Playwright was not run in this stage), printing from the hidden frame, and a Windows antivirus scanning stored files.

### What this branch does not do

The doctor's view of the report, the patient copy and the WhatsApp message (R6), the admin totals, Postman, the manual test file and the browser smoke (R7). The Nandavana dev data has no billed scan, finished scan or report yet.

---

## PR3 (branch `feature/radiology-r6-r7`): R6 doctor view, patient copy, WhatsApp; R7 admin totals, tests, Postman

### R6

- **Who sees which scan (new rule, `radiology-scope.ts`).** Radiology staff (anyone with `worklist.read`, `report.upload` or `reports.read`) see every scan of the active branch. Anyone else who may read reports (the doctor) sees ONLY the scans of visits that are their own (the visit's doctor profile is theirs); a person with no doctor profile sees none. Applied in `GET /radiology/visits/:id/studies`, `GET /radiology/reports/:id/file` and `GET /radiology/studies/:id/reports`; everything else answers 404, as if it did not exist, so a doctor cannot even tell which ids exist.
- **PR2 gap closed.** The work list (`GET /radiology/studies`, `:id`) no longer accepts `report.read` alone (it did in PR2), because the Doctor starting set now carries `radiology.report.read`: a doctor would have seen every scan of the branch with patient names. The list needs `worklist.read` or `report.upload`. The Admin still reads it (`worklist.read`).
- **The Doctor starting set gets `radiology.report.read`** (one line in `staff.config.ts`, plus the fixture doctor). It is a code with the Radiology prefix but opens no Radiology menu: the web ignores it for the sidebar and the landing page (`RADIOLOGY_NOT_A_SECTION`). The report block appears under the consultation only when Radiology is on and the person holds the code.
- **WhatsApp.** `POST /radiology/reports/:id/share` sends "the report is ready, please collect it from the hospital" through `MESSAGE_PROVIDER` (the dev driver only; the module still refuses anything but the dev driver). **No link and no file** in the message (a link would be a new unauthenticated endpoint). The patient's phone is read for that one call (Indian mobile rule of the platform) and is **never stored**: `radiology_report_shares` holds channel, SENT or FAILED, who and when; the audit row holds the same. Only the CURRENT version can be sent. A patient with no valid mobile number is refused (409 `PATIENT_PHONE_MISSING`) before anything is sent. A failed send writes a FAILED row (no number, no error text) and answers 502 `SEND_FAILED`. **Replay and double click:** the same report is not sent again within 60 seconds (`REPORT_SHARE.cooldownSeconds`); two sends at the same moment queue on the scan's row so exactly one goes out. Rate limit: 20 sends per person per minute (`RADIOLOGY_RATE_LIMIT_SHARE_PER_MIN`).
- **`patientHasPhone`** is returned to a person who may send (so the button can be switched off with a calm sentence), never the number, and never to a doctor.
- **Patient copy.** A PDF is printed straight from a hidden frame (`printReportFile`, same timings as direct printing, no page of the app); a Word report is opened (downloaded) to print from Word. Staff and the doctor both have it. Opening for print goes through the same file route, so it is logged like any other opening.
- **Upload rate limit (PR2 gap).** 20 uploads and replacements per person per minute (`RADIOLOGY_RATE_LIMIT_UPLOAD_PER_MIN`, 429 with Retry-After). Uploads are still read into memory up to 10 MB (the limit stays; streaming to disk is a follow-up).

### R7

- **Totals** (`radiology-totals`): range of the hospital's days (the time zone of the OPD settings; default the last 30 days; at most 366 days; bad dates, from after to and too long are 400 before any read). Money is whole paise from the bill lines of the scans billed in the range, refunds from the bills' own refunded figure, never recomputed. Turnaround is an average of whole minutes over the newest 5000 finished scans. **Admin only:** `radiology.reports.read`, which the Super Admin and Admin hold automatically (Pharmacy excludes nothing: the same rule). Nobody else gets a rupee figure from the summary, its Excel file or the dashboard (the dashboard builds the `totals` block only for the holder); tests assert that no `Paise` appears in the technician's, radiologist's or counter's dashboard or work list.
- **Dashboard.** A `work` block (waiting for the scan, in progress, waiting for a report) for the people who work on scans; the `totals` block (today) for the admin.
- **Radiology-only staff land on the Radiology home** after sign-in (`landing.ts`, like Pharmacy-only staff). The dev-accounts guide already said so; the code did not do it until now.
- **Sidebar.** New item Totals (admin). Reports is shown to the radiologist and to an admin who may read reports; a technician no longer gets it.
- **Dev data (`dev:reset`).** `showcase-radiology-history.ts` takes about four weeks of scans through every step with the application's own HTTP routes and a controllable clock: patient, visit, doctor orders the scan, counter bills it (cash or UPI), technician consent/start/done with contrast and film use, radiologist uploads a real tiny PDF (`tinyPdf`), the doctor opens it, some are sent. The newest scans are left in each earlier step (ordered, billed, in progress, done). It runs only where the history is made (a hospital that already has visits is skipped, like the rest of the showcase) and the starter for real hospitals still creates nothing. Proven in a test on `hospigo_test` against a hospital made by the test kit; **`npm run dev:reset` itself was not run** (it drops the dev database `hospigo`).
- **Browser people.** `prisma:seed-browser-people` (part of `e2e:fresh`) now switches Radiology on at the fixture hospital with four kinds-and-scans and makes four Radiology people (names in `fixture-catalog.ts`). `e2e/helpers.ts` knows the roles `radiologist`, `radiotech`, `radiocounter`, `radioadmin`.
- **Postman** (`postman/collections/hospigo-radiology.postman_collection.json`): 47 requests, values inside the collection, only `baseUrl` and `staffPassword` come from the environment. The report upload is a real tiny PDF sent as a multipart body that a pre-request script builds (Postman cannot ship a binary file); a Jest spec runs that exact script against the API. The collection targets the dev database `hospigo` (Nandavana). It was **run with a small stand-in runner against the isolated stack** (Lakeshore people, 76 assertions, 0 failed) but **not in Postman or newman** (not installed).

### Self-review (adversarial pass, PR3)

Attacked and covered by tests: a doctor of another visit opening the visit list, the file and the versions (404; no view row written); a doctor listing the work list (403); a person with no role, a technician, a counter person, a Radiologist asking for totals (403) and the dashboard (no money); a hospital without Radiology, a branch with Radiology off, another hospital's visit and report (404); a double click and two simultaneous sends (one send); a replay after the cooldown boundary; an older version sent (409); a patient without or with a bad phone (nothing sent); a provider that throws (502, FAILED row, no text in the answer or the table); the phone number and the message text never in the table, the audit row or any answer; changing or deleting a share record (the database refuses); the upload rate limit (429); a bad, reversed or over-long range and an injection-looking date for the totals; two hospitals' totals apart; an Excel formula in a scan name (written as text).

Not attacked here, to watch: a doctor who also holds `report.upload` (a radiologist who is also a doctor) sees every scan, by design; a Super Admin sees every scan of the branch; the list endpoints return patient names to the work-list holders (the same as PR2).

### What ran and what did not (PR3)

Ran: API and web suites (counts in the changelog), lint, prettier, the migration order check, Playwright on the isolated stack (`e2e/radiology-smoke.spec.ts` 5 of 5; `pharmacy-landing` and `login` 11 of 11 as a regression check), and the Postman flow through the stand-in runner. Not run: the whole Playwright suite, `npm run dev:reset`, the Postman collection in Postman or newman, a real printer, printing a PDF from the hidden frame in more than the one browser Playwright uses (Chrome opens its print window; a PDF viewer that refuses `print()` in a frame is handled by the "could not be printed" sentence), and any real WhatsApp provider (none exists).

### Follow-ups (noticed, not fixed)

1. **OPD refund screen** still shows its generic "the situation just changed" sentence when a scan is done; the clear sentence "Scan is done, refund not allowed" shows on the Radiology bill list only. Fixing it means touching `opd-refunds` (a decision).
2. **Report upload memory:** files are read into memory (10 MB limit, 20 a minute per person). Streaming to disk would lower the peak.
3. **Hidden-frame print of a PDF** is checked in Chrome only. Check your hospital's browser and kiosk-printing mode.
4. **"Lab and radiology" placeholder** label on `/app/lab` should become "Lab" when the Lab module is built (Radiology has its own page now).
5. **Category on investigation orders** is still a join, not a snapshot column; if scans are re-categorised later, old orders follow the charge item.
6. **Real WhatsApp driver** (with an attachment or a safe link) is not built; the message says "collect it from the hospital".
7. A technician who is also a doctor of the visit is not special-cased.
8. The Postman collection leaves one real patient, visit, bill and report per run in the dev database (append only: nothing can be deleted by design).
