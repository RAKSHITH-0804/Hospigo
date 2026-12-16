# Radiology: manual test (dev database `hospigo`, Nandavana)

Run this after `npm run dev:reset` (it makes the Radiology people, the scans with prices, the contrast and film counts, and about four weeks of scans in every step). Use `http://127.0.0.1:3001` (never `localhost`). Passwords are in `.env` (`SEED_STAFF_PASSWORD`); never type them anywhere else. Access code: `nandavana-hubballi`.

People (all use `SEED_STAFF_PASSWORD`):

| Role                 | Email                                   | Lands on / sees                                                       |
| -------------------- | --------------------------------------- | --------------------------------------------------------------------- |
| Receptionist         | `anitha.gowda@nandavana.example.org`    | The dashboard (OPD); menu: Investigations (bills lab tests and scans) |
| Doctor               | `vinayak.hegde@nandavana.example.org`   | The dashboard; no Radiology menu                                      |
| Nurse                | `mercy.thomas@nandavana.example.org`    | OPD queue; raises a Report review; never sees a report                |
| Radiology Technician | `ganesh.hiremath@nandavana.example.org` | Radiology: Work list, Reports (uploads the file)                      |
| Radiologist          | `anand.joshi@nandavana.example.org`     | Radiology: Work list, Reports                                         |
| Radiology Admin      | `swati.kulkarni@nandavana.example.org`  | Radiology: everything, Totals                                         |

There is no Radiology Counter any more: the reception bills lab tests and scans from **Investigations**. (The Radiology Counter starting set stays in the code for a big hospital that wants a scan-only billing desk; `dev:reset` does not create it.) After pulling this change run `npm run dev:reset` again, so the Receptionist gets the scan billing codes.

Each section says what to click and what you should see. Mark each line when it matches.

## 1. Menus show only what the role can use

1. Sign in as the **Technician**. You land on Radiology. The menu holds Dashboard, Work list and Reports (the technician uploads the report file) and no Totals. Type `/app/radiology/totals` in the address bar: you are sent back with a "no permission" notice.
2. Sign in as the **Receptionist**. The hospital menu has **Investigations** (after the OPD queue) and **no Radiology** entry and no "Lab and radiology" entry. Open it: tabs **Tests to bill** and **Receipts**. The old address `/app/opd/tests` brings you to the same page, and the OPD queue no longer has a "Tests to bill" tab.
3. Sign in as the **Radiologist**. Menu: Dashboard, Work list, Reports. The dashboard has a "Scan work" block and **no money anywhere**. `/app/radiology/totals` sends you back.
4. Sign in as the **Radiology Admin**. Menu: Dashboard, Work list, Reports, Totals (no Scans to bill or Scan bills). The dashboard has a "Today" block with the number of scans and money.
5. Sign in as the **Doctor**. There is no Radiology entry and no Investigations entry in the menu.

## 2. Scans and prices (Radiology Admin)

1. Settings, Radiology, **Scans and prices**: X-ray chest, X-ray knee, ultrasound abdomen, CT head, MRI brain, each with a price. Change a price: the new price shows "from" its date, the old one stays in the history. A kind that Indigo has not switched on cannot be chosen.
2. Settings, Radiology, **Contrast and film**: the counts per item. Use **Adjust** with a number and a reason: without a reason it is refused. A count can never go below zero.
3. Settings, Radiology, **Upload scan list**: download the template, add one scan, upload: the preview shows it, approve and post.

## 3. One scan, from the doctor to the report

1. **Receptionist**: register a new patient with a real-looking mobile number (10 digits starting 6 to 9) and book a visit with Dr. Vinayak Hegde; take the cash.
2. **Doctor**: open the visit (Start consultation). In the **Tests** box type "chest": the X-ray appears tagged "Scan". Add it, save the note.
3. **Receptionist** (Investigations, Tests to bill): the visit appears with the scan (tagged "Scan") and any lab test the doctor also ordered. Open the patient, take the payment (cash, or UPI with a reference): **one bill and one receipt** for both. The same panel now says **Paid**, with the bill and receipt number and a **Print receipt** button (no new page). Press it: the browser print window opens (A5 landscape, with the hospital's logo, name, address, phone and licence numbers, the patient's age and sex, UHID, doctor, the lines with their rates, the total, the payment mode, who billed, and "No refund once the scan is done"). In **Receipts**, search by the bill number, the receipt number, the UHID or the name, and print it a second time: it says DUPLICATE next to the bill number. Nothing lets you type a price or a discount.
4. **Technician** (Work list): the scan is "Waiting". Choose **Start** (contrast: no), then **Done**, picking one film sheet. The film count goes down by one (check in Settings, Contrast and film). A CT scan with contrast refuses to start until the contrast consent is recorded.
5. **Receptionist** (Investigations, Receipts): the row of that bill shows "Scan is done, refund not allowed" and no refund button (the database refuses it too). Before the scan is done the row offers **Request refund** (an administrator decides on the OPD Refund requests screen, which stays in OPD).
6. **Radiologist** (Reports, To report): the scan is listed. **Upload report**, choose a small PDF: it moves to Reported and the line under the list says what happened to the message to the patient ("The patient was told on WhatsApp that the report is ready.", because **Send reports automatically** is on by default; the dev driver only logs it). Try a renamed `.exe`, an old `.doc` and a `.docm`: each is refused with a clear sentence.
7. **Radiologist**: **New version** (a PDF file) needs a reason. **Versions** shows version 1 and 2 with who saved each and why; version 2 is the current one. The **Technician** does the same with **New version** (file) but has no Type or Edit button.
8. **Doctor**: open the same visit again. Under the consultation a **Scan reports** block shows the scan with "Version 2 · PDF". **Open** shows the PDF in the browser. A Word report is downloaded instead.
9. **Doctor**: **Print copy** opens the browser print window for the PDF without leaving the page.
10. **Radiologist** (Reports, Reported): the report was already sent automatically, so **Send to patient** straight after says "This report was just sent. Wait a minute…" (the double-send guard). After a minute it sends again. (This is the dev driver: nothing leaves the server; the API log shows the text.) On the Doctor's visit page the time it was sent shows next to the report.
11. **Another doctor** (for example Dr. Meenakshi Iyer): open the same visit address: the visit is not found. They never see Dr. Hegde's patient's scans or reports.

## 3b. The typed report, the technician's report part and the doctor's notice

1. **Radiologist** (Reports, To report): for a done scan press **Type report**. Fill **Findings** and **Impression** (both are needed) and **Save report**. The scan moves to Reported. Press **Edit report**: the text is filled in; a reason is needed; **Save as new version**. **Versions** lists version 1 and 2, both Typed, with who saved them and why.
2. **Radiologist**: open the typed report (**Open**): a PDF made on the hospital letterhead (logo, name, address, contact, the footer note) opens in the browser. **Print copy** opens the browser print window (A4 portrait) for the same letterhead page without a preview page of the app.
3. **Technician** (Work list, Done tab): **Open** a done scan: the **Report** part is on top (**Open**, **Print copy**, **Download**, **Send**, **New version** and, if no report yet, **Upload report**), the contrast and film used are below it. There is no **Type report** or **Edit report** button, and the API refuses a technician who tries (403).
4. **Doctor** (Dr. Hegde): on the **OPD** menu item a small number shows how many new scan reports wait; the visit row in the queue shows **New scan report**. Open the visit: under the consultation the report is tagged **New**. Press **Open** on it: the number and the chip go away (within a few seconds). Another doctor's number is not affected.
5. **Admin** (Settings, Radiology, **Report sending**): turn **Send reports automatically** off. Save a new report: the screen says "Press Send when the report has been checked.", the doctor still gets the notice, nothing is sent. Press **Send** on the report: it is sent. Turn the setting on again.
6. A patient with no mobile number on file: the report is saved and the line says "Not sent: the patient has no valid mobile number on file." (Correct the number in the patient record, then press **Send**.) With no WhatsApp number of the hospital set up (comes with the next step) it would say "Not sent: no WhatsApp number is set up for this hospital."

## 3c. Scan status, Date sort, search by bill or receipt, and the hospital WhatsApp number

(Run `npm run dev:reset` first. For "sent" to show you need `MESSAGING_SECRET_KEY` in `.env`; without it every report shows "not sent: no WhatsApp number set up", which is also a good thing to check once.)

1. **Receptionist** (Anitha Gowda): the **Investigations** page has a third tab **Scan status**. Chips **All, Waiting, In progress, Done, Reported**, a **Doctor** list and a search box. Each row: date, token, patient and UHID, doctor, scan, step, **Report sent** (sent with the time, or "Not sent: no WhatsApp number set up" / "no phone number on the patient" / "sending failed" / "not sent yet"), times. There is no button that starts, finishes or changes a scan. Press **Reported**: only reported scans. Press the **Date** heading: the order flips (an arrow shows which way).
2. On a reported row press **Open report** (a PDF opens in a new tab; a typed one is made on the letterhead) and **Print copy** (the print window for the file opens; a Word report is downloaded instead and a line says so).
3. Type a patient's name, UHID, part of the scan name or a token number in the search: the list narrows. A wrong word gives "No scan matches your search."
4. **Technician** (Mercy Thomas... the Radiology technician): there is **no Scan status tab**, and no **Settings** in the hospital menu any more. On the Radiology dashboard the stock block has no "Change counts in Settings" link. Open the **Work list**: press **Date**: oldest and newest first swap. Search for a bill number or a receipt number from a patient's paper: the scan is found.
5. **Radiologist**: **Reports** (To report and Reported): press **Date** in each tab.
6. **Technician and Radiology Admin without queue rights**: the general **Dashboard** does not show **New patients today** any more. The Receptionist, a Doctor and a Super Admin still see it.
7. **Admin** (Settings, Radiology, **Report sending**): under the switch a line **WhatsApp number** says "Not set up..." or "Reports are sent from your hospital WhatsApp number ending 4417." The hospital cannot change it.
8. **Indigo** (sign in with an empty access code as the Indigo admin): open the hospital, the **Modules** tab: the block **WhatsApp number for reports**. Type the sender number (for example +91 83622 24417) and the provider credentials, keep **Send reports from this number** on, press **Save**: the status says "On, number ending 4417" and the credentials box is empty again (it is never filled). Press **Save** again with only a changed number and no credentials: the old credentials stay. **Remove the number** wipes both. If `MESSAGING_SECRET_KEY` is not in `.env` the block says the server has no key to store credentials with.
9. Save a new report as the radiologist: the status list shows "Sent" (or the reason). The API console shows a `[dev-message]` line: the file name, type and size, never the phone number.

## 4. Admin totals (Radiology Admin)

1. Totals: pick a range (the last 30 days by default). Scans billed, billed money, refunded, after refunds, scans done, reported, by kind of scan, the top scans, how long it takes (billed to done, done to report), what is waiting now, and what is running low.
2. **Download Excel**: the file holds the same figures. Choose "From" later than "To": a calm sentence says so and the page stays.
3. Sign in as the Technician, Receptionist and Radiologist: none of them can reach this page or see any rupee figure on the dashboard.

## 5. Browser print and the Windows setting

The browser always shows its own print window unless Chrome runs in kiosk-printing mode (see `docs/guides/manual-test-pen-and-printing.md`). Check the bill receipt and the PDF copy both open that window without a preview page of the app. The hidden-frame print of a PDF depends on the browser's PDF viewer: if your browser does not open the print window for a PDF, use **Open** and print from there (tell Claude which browser).

## 6. Batch 2 (after pulling: `npm run dev:reset`, the dev database gets three new migrations)

### 6a. Windows and buttons (Technician, Radiologist)

1. **Technician**, Work list, **Open** a scan that is waiting. You see three labelled groups, each with a one-line hint: "1 Contrast consent", "2 Contrast and film used" (Item, Quantity and Remove in ONE aligned row, **Add item** below it), "3 Scan status" with **Start the scan** (hint: the patient is on the table, status In progress) and **Scan done** (hint: saves and deducts the stock used). One **Close** button only.
2. Open a **Done** scan: the Report part comes first (Open, Print copy, Download, Send, Upload, New version), the stock used is below it.
3. **Radiologist**, Reports, open a reported scan. Three groups: **View** (Open, Download), **Print and send** (Print copy, Send to patient, with the last sent status next to it), **Change** (New version, Versions). All of them are buttons; Versions has a **Back to the report** button.
4. Check the Work list, To report and Reported lists: click the **Date** column heading; the order flips.

### 6b. Menus (every role)

1. **Technician** and **Radiologist**: ONE sidebar with Dashboard, Work list, Reports directly (no "Hospital menu" link), and you land on the Work list, not on a "Good evening" page.
2. **Radiology Admin** and the hospital admins (Super Admin, Admin): the two-level menu (the hospital menu, then the Radiology menu with a "Hospital menu" link).
3. **Receptionist**, **Doctor** and **Nurse**: no Radiology items. The Receptionist has Investigations.

### 6c. The reception opens every report (Receptionist)

1. Sign in as the **Receptionist**, Investigations, **Scan status**, chip **Reported**.
2. **Open** a typed report, a PDF report and a Word report (the dev data has all three). The PDF and the typed report open in the browser; the Word file downloads. You must NOT see `{"code":"NOT_AVAILABLE"}` on any of them.
3. **Print copy** on a typed report: the letterhead copy (A4, portrait).

### 6d. A scan without a doctor visit (Receptionist)

1. Investigations, **Tests to bill**, **New scan order**. Search a patient by UHID, name or phone. For a new patient choose **Register** with only name, age, gender and phone.
2. Pick a scan. Leave "Referred by doctor" empty = **Walk-in** (the report goes to the patient only). Tick **Emergency**. Save.
3. The order appears on Tests to bill tagged Walk-in and Emergency. Bill it (cash): one bill, one receipt.
4. **Technician**, Work list: the emergency scan is at the TOP and carries an Emergency tag.
5. Raise a second order with a **Referred by doctor** chosen. Once its report is saved that doctor gets the "New scan report" chip (OPD queue row and the OPD menu count); another doctor sees nothing.
6. Check the walk-in does NOT appear in: the doctor's OPD queue, the patient's Latest visit and Recent visits cards, the OPD dashboard counts and the daily collection's visit and doctor numbers. It DOES appear in the patient's **Visits** tab, tagged **Scan order** (no Consultation view).
7. As **Doctor** or **Technician** there is no "New scan order" button.

### 6e. The patient page (Receptionist, Doctor)

1. Patients, open a patient who has scans. New tab **Reports** beside Bills: scan, date, doctor (empty = Walk-in), status, **Open**, **Print copy**. A scan with no report yet shows its status and no buttons.
2. As the **Doctor** (history right): you see ALL the patient's reports, including another doctor's.
3. **Visits** tab: new column **Consultation** after Symptoms with **View** on a completed visit: symptoms, diagnosis, advice, prescription, tests, and the pen notes drawn. A scan order shows the "Scan order" tag and no View.

### 6f. Report review (Nurse, Receptionist, Doctor)

1. Use the patient `dev:reset` prints at the end ("back with a ready report"): a completed consultation (inside the 14-day window) with a REPORTED scan.
2. **Nurse**, OPD queue, **Report review for a patient**, search the name. You see "Report ready" and nothing else: no scan name, no report. Click **Raise Report review**.
3. **Doctor** (the doctor of that consultation): the OPD queue has a separate **Report review** strip at the top, tagged, with NO token. Open it: you see the old consultation and the new scan report together. **Start**, write notes and a prescription, order a test if you like, **Complete**.
4. The review is in the patient's Visits tab tagged **Report review** with its own Consultation view. It is not counted as a new patient, a doctor fee or revenue (OPD dashboard, daily collection). The prescription shows in the Pharmacy inbox as usual. A test ordered on it is billed at the Receptionist's Tests to bill as usual.
5. **Receptionist**: the same from the patient header, or the button on a **Reported** row in Scan status.
6. Try a patient whose scan was a walk-in or emergency scan order: the screen says there is no recent paid consultation and to raise a normal paid visit.
7. A second review for the same earlier visit is refused (one review per visit).

## Postman

`postman/collections/hospigo-radiology.postman_collection.json` runs sections 3, 3b, 4 and 6 (folders 9 to 12: the reception opens every report type, a scan order without a doctor visit, the patient's Reports tab, the Report review) against this database in one go (Run collection with the "Hospigo Local" environment: `baseUrl` and `staffPassword`). Each run adds one real patient, visit, bill and report named `MT-<run id>`: nothing is ever deleted (bills and reports are append only).
