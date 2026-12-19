# HQ console batch: manual test (dev database `hospigo`, Nandavana and Sagarika)

Run after `npm run dev:reset` (it applies the new migrations). Start `npm run dev -w @hospigo/api` and `npm run dev -w @hospigo/web`, open `http://127.0.0.1:3001`. Logins: `docs/guides/dev-accounts.md` (passwords are in `.env`). Mark each line when it matches.

| Role                  | Login                                   | Access code          |
| --------------------- | --------------------------------------- | -------------------- |
| HQ Admin              | `hq.admin@indigo.example.org`           | (empty)              |
| HQ Staff              | `hq.staff@indigo.example.org`           | (empty)              |
| Super Admin           | `ramesh.kulkarni@nandavana.example.org` | `nandavana-hubballi` |
| Admin (both branches) | `shobha.patil@nandavana.example.org`    | `nandavana-hubballi` |
| Receptionist          | `anitha.gowda@nandavana.example.org`    | `nandavana-hubballi` |
| Technician            | `ganesh.hiremath@nandavana.example.org` | `nandavana-hubballi` |

## 1. Receptionist

1. Investigations, **Scan status**: the table has a column headed **Actions**. On every row the buttons Open report, Print copy and Report review sit in the same places, in the same order, and not beside the Times text. Make the window about 1000 px wide: the Actions column is still fully visible (the buttons stack).
2. **Register patient**: the blocks are **Patient details**, **Address**, **Relation details**. Register a patient with the usual fields: it works as before. Open an existing patient, **Edit**: the same three blocks in the same order.
3. The top-right chip shows your initials in a round circle (not clipped). Open the menu: there is no **Activity log** entry. Type `/app/activity` in the address bar: you are sent back to the dashboard with a notice.

## 2. Technician (profile photo)

1. Chip menu, **My profile**. The block **Your photo** shows your initials and **Add photo**.
2. Choose a JPG: a window **Crop your photo** opens. Drag the picture and use the zoom bar; **Use this photo**. You see "Your photo was saved", and the chip and the menu show the photo.
3. **Change photo** with a PNG. Then **Remove photo**: the initials come back.
4. Refusals: a `.gif` file, a file over 2 MB, and a text file renamed to `.jpg` are each refused with a plain sentence, and no crop window opens.
5. Sign in as the Receptionist in a private window: your photo is visible to them in no place you cannot see yourself (people of the same hospital may see it; nobody else). Another hospital's person (Sagarika) gets nothing for the same address.

## 3. Super Admin (activity log and photo)

1. Menu: **Activity log** is there. Open it: lines newest first with Who and role, Branch, Module, Action, Record and Result. A record shows only a number (UHID or bill number), never a name.
2. Make events: sign out and try a wrong password once; sign in; open a patient record; register a patient. Open the log again: the failed sign-in, the sign-in, the record opening (with the UHID) and the registration are there.
3. Filters: Person, Role, Module, Kind of action, Result (Failed), From and To days, Branch, and the search box (type a UHID). **Show older lines** loads more without repeating lines. **Clear filters** resets.
4. Add and remove a profile photo as in section 2 (profile page of the Super Admin).

## 4. Admin (branch scope)

1. Sign in as Shobha Patil. **Activity log** shows only lines of her branches (the page says so). Switch the branch to Dharwad Clinic and do something there (save your phone number on My profile): that line shows under Dharwad. A Super Admin sees it too; an Admin who has only Hubballi does not.
2. The Branch filter lists only her branches.

## 5. HQ Admin

1. **Hospitals** list: each hospital name is a link; each row has **Open**, **Modules** and **Users** shortcuts that open the right tab.
2. A hospital page, **Modules**: **Starter masters** and **WhatsApp number for reports** are boxes, each with a bold heading, a one-line description and a divider. **Print design and logo** and **Users** are boxed the same way.
3. **Terminology** tab: a table of the terms, the standard wording and this hospital's wording; the link below it opens the Terminology page.
4. **Data upload** tab: the upload order (Staff and doctors, Doctor fees, Tests and prices, Scans, Medicines, Suppliers) with what the hospital already holds; a warning if there are no doctors, or a module is off. Choose **Tests and prices**, download the sample file, fill two rows (real test names), **Upload and check**, look at the preview, **Approve**, **Save**. Upload the same file again: refused as the same file. Change a price and upload again: the test is updated (not made twice).
5. **Staff and doctors**: download the sample, fill a Receptionist and a Doctor (use the role names of the hospital and its branch codes). Add one row with the role **Super Admin**, one with **Pharmacy Admin** (or any role you made yourself) and one with an email that is not an email: all are listed as problems (the role ones say "This role cannot be given by an HQ upload. Ask the hospital's Super Admin to create this user.") and nothing is saved for them. The sample's **How to fill** sheet lists the roles an upload can give. After saving a Doctor fees or Tests list, open the hospital's price history of a changed price: the author reads **HQ: your name**. Approve and save. A box **One-time passwords** appears: **Show the passwords (once)**. Note them or **Download as a file now**. Reload the page and try again: it says they cannot be shown again. Sign in as one of the new people with their password: you must choose a new password at once. No email was sent.
6. The hospital's own Super Admin (Upload lists in Settings) sees the batches marked with the HQ person's name and **(HQ)**, and the new people in Administration. The staff list is not offered on the hospital's own upload screen.
7. **My profile** (chip menu): photo block and your details. Add and remove a photo.
8. **Activity log**: lines of both hospitals and of HQ, newest first. Filter by Hospital, Person, Role, Module, Kind of action, Result, days, and search. Look hard: **no patient name, no UHID, no bill number and no money appears anywhere**, and there is no Record column. The uploads you just made show as HQ lines under your name, and in the hospital's log (as the Super Admin) under your name with the module HQ.

## 6. HQ Staff

1. Without the tick **Data upload** (HQ Staff, edit the permissions as HQ Admin): the Data upload tab says the permission is missing. With the tick, for a hospital assigned to them, it works; for another hospital the page cannot be opened.
2. The **Activity log** is not in their menu and `/admin/activity` refuses them.

## 6b. Fix round 2 (19 Dec 2026)

1. **Upload lists** (Settings): one page, a List dropdown with only the lists you may use, the sample link on the same row, the file chooser level with Upload and check. Open the old `/app/settings/radiology-upload`: it lands here. Download the Tests sample: the Data sheet has headings only; How to fill shows the example, the date format and the Modality and Active rules.
2. **Blank Active:** upload a test as Active No, then again with the Active cell empty: it stays inactive.
3. **HQ Data upload:** each step has Download sample and Upload; choose a file on a row, the check appears once below.
4. **Scan status** at 1440 and 1024 px: Started, Done, Reported as labels; no sideways scrolling.
5. Open `/app/settings` and `/app/administration`: they open the first page you may use.
6. **Radiology dashboard** (Super Admin, Admin): tiles in one row, Reported today, a Scan status link.
7. **Bell:** click it, the panel lists the kinds with numbers; Escape closes it.
8. **HQ hospital, Users tab:** Super Admins and Admins; the one-time password button only on a Super Admin. **HQ Staff** page: New one-time password and Change email on a staff person (shown once); the HQ Admin cannot do it to their own account. The Activity log shows the lines.

## 7. After the manual test

Report what did not match. Known limits: the one-time passwords live in the server's memory for 15 minutes (a restart forgets them); the patient app's own events are not logged yet; the cost of the extra line per write is not measured under load.
