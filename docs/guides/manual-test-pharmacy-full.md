# Hand test: Pharmacy and Doctor-to-Pharmacy (redesigned UI)

One person, about **2.5 hours**, on the new look. Every step is one table row. Tick the box when what you see matches "Expect". If it does not match, write a line in the bug log at the end and go on.

| Part                                           | Time       | Priority |
| ---------------------------------------------- | ---------- | -------- |
| 0. Before you start                            | 5 min      |          |
| 1. Doctor to Pharmacy (Vasanthi Bhat)          | about 45 min | P1     |
| 2. Pharmacy main                               | about 40 min | P1     |
| 3. Everything else                             | about 40 min | P2     |
| 4. HQ and Super Admin quick check              | 10 min     | P2       |
| Bug log and the 5-minute demo script (at the end) |         |          |

---

## 0. Before you start (5 min)

1. Close anything that uses port 3000 or 3001 (an old API or web window).
2. In the repo folder, stop any running dev servers, then rebuild the dev database. **This deletes everything typed by hand in the dev database** (read the "Before you reset" list in `docs/guides/dev-commands.md` first):
   ```powershell
   npm run dev:reset
   ```
3. Start the API (port 3000) and the web app (port 3001), each in its own terminal:
   ```powershell
   npm run dev -w @hospigo/api
   ```
   ```powershell
   npm run dev -w @hospigo/web
   ```
4. Check the API: open `http://127.0.0.1:3000/health` (it must answer ok).
5. Open **http://127.0.0.1:3001** (never `localhost`) in an **incognito window**, then press **Ctrl+Shift+R**.
6. You need two people signed in at once in some steps. Use a second incognito window (or sign out and in). Cookies are per window group, so one incognito window holds one person at a time.

### Dev accounts used in this test

Passwords are never written here. They are the values of the variables below in the repo's `.env`. Sign in at `/login`.

| Name                  | Role                           | Email                                      | Access code          | Password variable            |
| --------------------- | ------------------------------ | ------------------------------------------ | -------------------- | ---------------------------- |
| Anitha Gowda          | Receptionist                   | `anitha.gowda@nandavana.example.org`       | `nandavana-hubballi` | `SEED_STAFF_PASSWORD`        |
| Sister Mercy Thomas   | Nurse                          | `mercy.thomas@nandavana.example.org`       | `nandavana-hubballi` | `SEED_STAFF_PASSWORD`        |
| Dr. Suresh Naik       | Doctor (Orthopaedics)          | `suresh.naik@nandavana.example.org`        | `nandavana-hubballi` | `SEED_STAFF_PASSWORD`        |
| Dr. Vinayak Hegde     | Doctor (General Medicine), spare | `vinayak.hegde@nandavana.example.org`    | `nandavana-hubballi` | `SEED_STAFF_PASSWORD`        |
| Lakshmi Prabhu        | Pharmacist (Pharmacy only)     | `lakshmi.prabhu@nandavana.example.org`     | `nandavana-hubballi` | `SEED_STAFF_PASSWORD`        |
| Mahesh Shetty         | Pharmacy Admin (both branches) | `mahesh.shetty@nandavana.example.org`      | `nandavana-hubballi` (also `nandavana-dharwad`) | `SEED_STAFF_PASSWORD` |
| Shobha Patil          | Admin (branch admin)           | `shobha.patil@nandavana.example.org`       | `nandavana-hubballi` | `SEED_BRANCH_ADMIN_PASSWORD` |
| Ramesh Kulkarni       | Super Admin, Nandavana         | `ramesh.kulkarni@nandavana.example.org`    | `nandavana-hubballi` | `SEED_SUPERADMIN_PASSWORD`   |
| Lakshmi Prabhu (other person) | Super Admin, Sagarika (no Pharmacy there) | `lakshmi.prabhu@sagarika.example.org` | `sagarika-mangaluru` | `SEED_SUPERADMIN_PASSWORD` |
| Anil Deshmukh         | HQ Admin (Indigo)              | `anil.deshmukh@indigo.example.org`         | **leave empty**      | `SEED_INDIGO_PASSWORD`       |
| Divya Menon           | HQ Staff (Indigo)              | `divya.menon@indigo.example.org`           | **leave empty**      | `SEED_INDIGO_PASSWORD`       |

Five failed sign-ins for the same code and email lock that pair for 15 minutes. Type carefully.

### What the seed gives you (so you know what to expect)

- Hospital **Nandavana Multispeciality Hospital**, branch **Hubballi Main**, Pharmacy switched on, suppliers such as **Sahyadri Medical Distributors**, **Malnad Pharma Agencies**, **Deccan Surgical and Pharma Supplies**.
- Medicines with stock on the shelf, a few low, a few expiring soon. Medicines **without a GST rate on purpose**: **Folic acid 5 mg**, **Iron and Folic acid**, **Clobetasol cream**.
- The patient **Vasanthi Bhat** (born 14/03/1968, phone 9845778899, Vidyanagar, Hubballi) already has **one finished prescription today**: Glimepiride 1 mg (15 days), Atorvastatin 10 mg (15 days), Domperidone 10 mg (3 times a day, 10 days) = **15, 15 and 30 tablets**. Part 1 makes a second, new visit for her. Part 2 and 3 use the seeded one.
- Numbers on screen (for example "44 prescriptions waiting", "7 low stock") come from the seed and can differ a little from run to run. Check the **kind** of result, not the exact number, unless a step says so.

---

## 1. Rules for the tester

- Tick the box only when the result is exactly as described. Otherwise leave it empty and write a bug.
- **Bug log (end of this file):** one row per problem. Write the step number, the screen, what you did, what you saw and what you expected. Add a screenshot name if you took one.
- **Severity**
  - **P1** blocks the demo (cannot continue, wrong money, wrong stock, wrong patient, a crash, a page that does not open).
  - **P2** wrong, but the demo can avoid it (a missing filter, a wrong label, a wrong count that a guest would not notice).
  - **P3** cosmetic (spacing, alignment, colour, a typo).
- Do the parts in order. Part 1 changes stock and creates bills that Part 2 and 3 use.
- Do not tick "Expect" from memory. Look at the screen.
- If a step says "(not sure)" in the notes, the UI could not be confirmed from the code. Write down what you actually see.

---

## 2. PART 1: Doctor to Pharmacy (P1, about 45 min)

Story: Vasanthi Bhat comes to the hospital again. Reception books a visit, the nurse takes vitals, the doctor writes four medicines, the pharmacist bills them, one medicine is blocked because it has no GST rate, the Pharmacy Admin sets the rate, and the last medicine is billed by UPI.

Medicines of the new prescription:

| Medicine           | Dose and how long                       | Units to give | GST in the seed |
| ------------------ | --------------------------------------- | ------------- | --------------- |
| Glimepiride 1 mg   | 1 tablet, Once a day, 15 days           | 15            | 5%              |
| Atorvastatin 10 mg | 1 tablet, Once a day, 15 days           | 15            | 12%             |
| Domperidone 10 mg  | 1 tablet, Three times a day, 10 days    | 30            | 5%              |
| Folic acid 5 mg    | 1 tablet, Once a day, 10 days           | 10            | **not set**     |

| Step | Who | Where | What to do | Expect | Done | Notes |
| ---- | --- | ----- | ---------- | ------ | ---- | ----- |
| 1.1 | Anitha Gowda (Receptionist) | `/login` | Access code `nandavana-hubballi`, her email, password from `SEED_STAFF_PASSWORD`. Sign in. | The hospital home opens with a greeting, visit tiles and a menu with Patients and OPD queue. | ☐ | |
| 1.2 | Anitha | Menu: Patients | Search `Vasanthi`. Open **Vasanthi Bhat**. | The record shows her UHID, phone 9845778899, address in Vidyanagar, Hubballi, and one visit today. | ☐ | |
| 1.3 | Anitha | Patient record, or OPD queue, then **New visit** | Press **New visit**. Doctor: **Dr. Suresh Naik**. Visit type: **New**. | The screen shows the doctor's fee and a **Bill** box with the total. | ☐ | If the warning "This patient already has a visit with this doctor today" shows, pick **Dr. Vinayak Hegde** instead and use his login in steps 1.6 to 1.12. (Which doctor the seed used is not sure.) |
| 1.4 | Anitha | New visit, Payment | Press **Take cash** (the button shows the amount). | The visit is created and you land on the queue. Vasanthi has a **token** and the status **Waiting**. If the fee is nothing, the button is **Create visit (nothing to pay)**. | ☐ | Write the token number here: ______ |
| 1.5 | Sister Mercy Thomas (Nurse) | Menu: OPD queue, then **Vitals** on Vasanthi's row | Enter any normal readings (for example blood pressure 130/84). Press **Save vitals**. | The message **Vitals saved.** shows. | ☐ | Optional, 2 minutes. Which fields exist depends on Settings, Vitals fields. |
| 1.6 | Dr. Suresh Naik (Doctor) | Menu: OPD queue, Vasanthi's row, **Open** | Press **Start consultation**. | The note and the Prescription box become editable. The status changes to **In consultation**. | ☐ | |
| 1.7 | Dr. Suresh Naik | Consultation | **Symptoms:** `Tiredness, acidity after meals`. **Diagnosis:** `Type 2 diabetes with raised cholesterol`. **Advice:** `Diet control, a daily walk, review in 15 days`. | The text stays. The line "Saved at ..." appears a few seconds after you stop typing. | ☐ | |
| 1.8 | Dr. Suresh Naik | Prescription, **Add medicine** | Search `Glimepiride`, pick **Glimepiride 1 mg**. Dose `1 tablet`, Frequency `Once a day`, Duration `15 days`. | The row is complete. Under the medicine a line like "In stock here: ..." shows. | ☐ | |
| 1.9 | Dr. Suresh Naik | Prescription, **Add medicine** | **Atorvastatin 10 mg**, `1 tablet`, `Once a day`, `15 days`. | Complete row, "In stock here" line. | ☐ | |
| 1.10 | Dr. Suresh Naik | Prescription, **Add medicine** | **Domperidone 10 mg**, `1 tablet`, `Three times a day`, `10 days`. | Complete row, "In stock here" line. | ☐ | |
| 1.11 | Dr. Suresh Naik | Prescription, **Add medicine** | **Folic acid 5 mg**, `1 tablet`, `Once a day`, `10 days`. | Complete row, "In stock here" line (the doctor sees stock, not GST). | ☐ | |
| 1.12 | Dr. Suresh Naik | Consultation | Press **Review and complete**, then **Complete**. | The banner "This consultation is completed. The note can no longer be edited." shows. The prescription is locked. | ☐ | |
| 1.13 | Lakshmi Prabhu (Pharmacist) | New incognito window, `/login` | Sign in with `nandavana-hubballi` and `SEED_STAFF_PASSWORD`. | She lands on the **Pharmacy dashboard**. Left menu in Pharmacy mode: Pharmacy dashboard; Sell (Prescriptions with a red count, New sale, Bills); Stock (Stock, Transfers, Stock changes); Lists (Medicines, Suppliers, Customers); Money (Dues). **No** "Hospital menu" link. | ☐ | |
| 1.14 | Lakshmi | Dashboard | Look at the tiles and the **Prescription queue** table. | Tiles: Open prescriptions, Low stock, Expiring soon (Pharmacist sees no Sales today). The queue table lists patients with token, doctor, items and an **Open** button. Vasanthi's new prescription is in the list. | ☐ | If Vasanthi is not in the first rows, use the search in step 1.15. |
| 1.15 | Lakshmi | Menu: Sell, **Prescriptions** | Search `Vasanthi`. | **Two** rows for Vasanthi Bhat: the seeded one (3 medicines, Dr. Vinayak Hegde probably) and the new one (4 medicines, Dr. Suresh Naik). Status **Open**, Pending items like "4 of 4". | ☐ | |
| 1.16 | Lakshmi | Prescriptions, new row, **Open** | Open the new prescription (4 medicines). | A window titled "Prescription of Vasanthi Bhat" shows patient, UHID, phone, doctor, completed time, advice, and a table with Medicine, Dose, How often, For, Status (all **Pending**). The note "Opening or printing this prescription is recorded." shows. Buttons **Print prescription** and **Bill this**. | ☐ | |
| 1.17 | Lakshmi | Menu: Stock, then **Batches** tab | Search `Glimepiride`, then `Atorvastatin`, then `Domperidone`. Write down the units left in the first batch of each. | You have three numbers (before the sale). | ☐ | Glimepiride ____ , Atorvastatin ____ , Domperidone ____ , Folic acid ____ |
| 1.18 | Lakshmi | Prescriptions, new row, **Open**, **Bill this** | Press **Bill this**. | The **New sale** page opens with the banner "Prescription of Vasanthi Bhat, doctor Dr. Suresh Naik. Check the quantities and make the bill." | ☐ | |
| 1.19 | Lakshmi | New sale, Basket | Read the lines. | **Three** lines: Glimepiride 1 mg **15**, Atorvastatin 10 mg **15**, Domperidone 10 mg **30**. Each shows a batch (earliest expiry first), rate, GST (5%, 12%, 5%), amount, and "Prescribed: 1 tablet ..." text. | ☐ | |
| 1.20 | Lakshmi | New sale, above the basket | Read the box "Not on this bill:". | One line: "Folic acid 5 mg: GST rate not set. Ask your pharmacy admin to set it." | ☐ | The blocked reason. |
| 1.21 | Lakshmi | New sale, Customer | Leave the bill as it is (walk-in) or fill **Walk-in name** `Vasanthi Bhat`, **Phone** `9845778899`. | The Bill box shows Price before discount, Amount before GST, GST, Round off and **To pay**. | ☐ | |
| 1.22 | Lakshmi | New sale, Payment | Press **Full amount** on **Cash**. | The Cash box shows the total. "Paid" equals "To pay". | ☐ | |
| 1.23 | Lakshmi | New sale | Press **Make the bill**. | "Bill made" with a **Bill number**, Total, Paid. Buttons **Print the bill** and **New sale**. | ☐ | Bill number: ______ |
| 1.24 | Lakshmi | Bill made, **Print the bill** | Look at the print page, then close the print window without printing. | A bill with hospital name, GSTIN, Bill number, Date, Patient, columns Qty, Particulars, Batch, Exp, Rate, GST%, Amount, totals, and "Billed by Lakshmi Prabhu". | ☐ | |
| 1.25 | Lakshmi | Menu: Stock, **Batches** | Search the same three medicines again. | Glimepiride is **15** lower, Atorvastatin **15** lower, Domperidone **30** lower, in the **same batch** (the earliest expiry). Open the batch: History shows a sale movement. | ☐ | Compare with step 1.17. |
| 1.26 | Lakshmi | Menu: Prescriptions, search `Vasanthi`, open the new one | Look at the status and the lines. | Status **Partly dispensed**. Glimepiride, Atorvastatin and Domperidone say **Given**. Folic acid says **Pending**. | ☐ | |
| 1.27 | Lakshmi | Same window, **Bill this** again | Press **Bill this**. | The basket is empty of the three given medicines. "Not on this bill:" lists them as "already given" and Folic acid as "GST rate not set". They **cannot be billed twice**. | ☐ | |
| 1.28 | Lakshmi | New sale, search box | Type `Folic`. | **Folic acid 5 mg** shows "GST not set". It cannot be added; the message tells her to ask the pharmacy admin. She has no **Set GST** button. | ☐ | |
| 1.29 | Mahesh Shetty (Pharmacy Admin) | Second window, `/login` | Sign in with `nandavana-hubballi` and `SEED_STAFF_PASSWORD`. | The **Pharmacy dashboard** opens with Sales today (the bill from step 1.23), Prescriptions waiting, Low stock, Expiring soon, a second row of money tiles, a Needs attention card and a sales chart. | ☐ | |
| 1.30 | Mahesh | Menu: Lists, **Medicines** | Search `Folic`. Press **Edit** on **Folic acid 5 mg**. Set **GST (percent)** to `5`. Press **Save**. | "Saved." The list shows GST 5% for Folic acid 5 mg. | ☐ | |
| 1.31 | Lakshmi | Prescriptions, Vasanthi (new), **Open**, **Bill this** | Reload first (Ctrl+R). | One line: **Folic acid 5 mg** quantity **10**. The "Not on this bill" box no longer lists it. The earlier three medicines still show as already given. | ☐ | |
| 1.32 | Lakshmi | New sale, Payment | Press **Full amount** on **UPI**. Reference: `UPI-TEST-001`. Press **Make the bill**. | "Bill made" with a second bill number. Paid by UPI. | ☐ | Bill number: ______ |
| 1.33 | Lakshmi | Prescriptions, open Vasanthi (new) | Look at the status. | Status **Completed**. All four lines say **Given**. **Bill this** gives nothing to bill. | ☐ | |
| 1.34 | Mahesh | Menu: Sell, **Bills** | Look at the list. | Both Vasanthi bills are there with the right totals. Open the cash one: lines, batch, GST, payments (Cash), and buttons Print, A4, A5, Plain text, Return. | ☐ | |
| 1.35 | Mahesh | Menu: Reports, report **Day collection** | Pick today's date. | A row for **Lakshmi Prabhu** with Bills 2, Cash (first bill), UPI (second bill). Cards show Cash, UPI, On credit, Net after returns. | ☐ | |
| 1.36 | Mahesh | Pharmacy dashboard | Reload. | **Sales today** includes both bills. **Prescriptions waiting** is one lower than before step 1.18. | ☐ | |
| 1.37 | Lakshmi | Pharmacy dashboard | Reload. | Vasanthi's new prescription is gone from the queue. The Open prescriptions tile is one lower. | ☐ | |
| 1.38 | Anitha | Menu: Patients, Vasanthi Bhat | Open the record. | The visit of today is shown as completed. If the record shows pharmacy bills, the two bill numbers appear and open the bill. | ☐ | (not sure) The code does not show a pharmacy-bill section on the patient record. Write down what you see. |

---

## 3. PART 2: Pharmacy main (P1, about 40 min)

| Step | Who | Where | What to do | Expect | Done | Notes |
| ---- | --- | ----- | ---------- | ------ | ---- | ----- |
| 2.1 | Mahesh | Pharmacy sidebar | Read the left menu. | Pharmacy dashboard; **Sell**: Prescriptions, New sale, Bills, Returns; **Stock**: Stock, Opening stock, Purchase orders, Transfers, Stock changes, To departments; **Lists**: Medicines, Suppliers, Customers, Offers; **Money**: Dues; **Reports**: Reports. One item has the blue edge (the page you are on). | ☐ | 17 items in all. |
| 2.2 | Mahesh | Sidebar, top | Press **Hospital menu** (arrow at the top). | The sidebar changes to the hospital menu (Dashboard, Pharmacy, Settings). Press **Pharmacy** and you are back in Pharmacy mode. | ☐ | (not sure) the exact items of the hospital menu for a Pharmacy Admin. |
| 2.3 | Lakshmi | Pharmacy sidebar | Read the menu. | Only: Pharmacy dashboard; Prescriptions, New sale, Bills; Stock, Transfers, Stock changes; Medicines, Suppliers, Customers; Dues. **No** Returns, Opening stock, Purchase orders, To departments, Offers, Reports and **no** Hospital menu link. | ☐ | |
| 2.4 | Mahesh and Lakshmi | Both sidebars | Look for these names: Shifts, IPD wards, Lab and radiology, Online booking, Cash drawer. | **None** of them appear in the Pharmacy menu of either person. | ☐ | Super Admin and Admin do see IPD, Lab and Online booking in their hospital menu. That is right. |
| 2.5 | Mahesh | Pharmacy dashboard, Prescriptions, Lakshmi's count | Compare the red count on **Prescriptions** with the "Prescriptions waiting" tile. | Same number. | ☐ | |
| 2.6 | Lakshmi | Menu: **New sale** | Walk-in sale. Search `Paracetamol`, press **Add** on **Paracetamol 500 mg**. Quantity `10`. | The basket shows one line with batch, rate, GST, amount. | ☐ | Units: loose tablets are allowed for tablets. |
| 2.7 | Lakshmi | New sale | **Walk-in name** `Gopal Rao`, **Phone** `9900011122`. Cash, **Full amount**. **Make the bill**. | "Bill made". Stock of Paracetamol 500 mg drops by 10 tablets. | ☐ | Bill number: ______ |
| 2.8 | Lakshmi | New sale | Search `ORS` and add **ORS powder**. Pay **UPI**, reference `UPI-TEST-002`. **Make the bill**. | "Bill made". | ☐ | |
| 2.9 | Mahesh | Pharmacy dashboard | Read **Needs attention**. | Rows: "N medicines have no GST rate" (button **Set GST**), "7 medicines at or below reorder level" (button **Create purchase order**), "3 batches expire within 90 days" (button **Review batches**). The GST row now says one less than at the start (Folic acid was fixed in step 1.30). | ☐ | Counts are from the seed and can differ. |
| 2.10 | Mahesh | Dashboard tiles | Read **Low stock** and **Expiring soon**. | Tiles with numbers. Press the Low stock tile: the **Stock** page opens. | ☐ | |
| 2.11 | Mahesh | Menu: Stock, **On the shelf**, filter **Low stock** | Press the **Low stock** chip. | A list of medicines marked **Low**, for example **Dolo 650**, **Azithromycin 500 mg**, **ORS powder**. | ☐ | Names depend on the seed. |
| 2.12 | Mahesh | Stock, filter **Expiring soon** | Press the **Expiring soon** chip. | A few medicines with batches close to expiry, for example **Calcium and Vitamin D3**, **Salbutamol inhaler**. | ☐ | Names depend on the seed. |
| 2.13 | Mahesh | Stock, press **Receive goods** | Supplier: search `Sahyadri`, pick **Sahyadri Medical Distributors**. Invoice number `TEST/INV/001`. Received on: today. | The supplier shows as chosen. | ☐ | |
| 2.14 | Mahesh | Receive goods, Items | **Medicine:** `Dolo 650`. **Batch number** `T26001`. **Expiry** `12/2027`. **Received as** Pack. **Quantity** `20`. **Free quantity** `0`. **Price per pack** `30`. **MRP per pack** `45`. | The line shows "cost ... per pack · line total ..." and the receipt total is worked out. | ☐ | |
| 2.15 | Mahesh | Receive goods | Press **Save receipt**. | "Goods received. Invoice TEST/INV/001, total ...". | ☐ | |
| 2.16 | Mahesh | Stock, **Receipts** tab | Search `TEST/INV/001`. Press **Open**. | The receipt shows supplier, date and one item (Dolo 650, batch T26001, 20 packs). | ☐ | |
| 2.17 | Mahesh | Stock, **Batches** tab | Search `T26001`. | The new batch is in the list with the units in stock. **Dolo 650** is no longer "Low" on the shelf list. | ☐ | |
| 2.18 | Mahesh | Menu: Stock, **Purchase orders**, **New purchase order** | Choose a supplier. Press **Add all low-stock medicines**. Type a quantity for each. Press **Save the order**. | A new order appears in the list with status **Draft** (or Waiting for approval). | ☐ | (not sure) which buttons follow after Save (Send, Print, Receive). Try them and note what you see. |
| 2.19 | Mahesh | Purchase orders, open the new order | Open the order, then print it if a print button is shown. | The order shows supplier, medicines, quantities. The print page shows the order number and the lines. | ☐ | |
| 2.20 | Mahesh | Menu: Sell, **Bills** | Open the walk-in bill of step 2.7 (Gopal Rao). Press **Return**. | The page "Return items of a bill" shows Paracetamol 500 mg with Sold 10. | ☐ | |
| 2.21 | Mahesh | Return page | Quantity `2`. "What happens to it": **Back on the shelf**. Reason `Customer changed mind`. Press **Continue**. | A refund amount is shown. | ☐ | |
| 2.22 | Mahesh | Return page, Refund | Choose **Cash**, press **Full amount**, then **Make the return**. | "Return made", a **Credit note** number, the value and the refund. A **Print the credit note** button. | ☐ | Credit note: ______ |
| 2.23 | Mahesh | Menu: Sell, **Returns** | Look at the list. | The credit note is listed with bill number, reason, total and refund. **Print** opens the credit note print page. | ☐ | |
| 2.24 | Mahesh | Stock, Batches | Look at Paracetamol 500 mg. | Two tablets are back on the shelf (8 sold in total). | ☐ | |
| 2.25 | Lakshmi | Bills, open the bill of step 2.8 | Look at the bill window. | She can see and print the bill. (not sure) whether **Return** is shown to a Pharmacist. | ☐ | Write what you see. |
| 2.26 | Mahesh | Hospital menu, **Settings** | Press Settings. | The page **Settings** with "Choose a section". The left menu changes to the Settings menu with a **Workspace** back link. Only Pharmacy sections show for him: Business profile, Drug licences, Bills and numbering, Billing rules, Prescriptions, Stock and expiry, Purchase orders. | ☐ | |
| 2.27 | Mahesh | Settings, each section | Open each of the seven sections. | Each opens a form with its values and a Save button. Do not change anything. In **Prescriptions** you see "Days a prescription stays open". | ☐ | |
| 2.28 | Mahesh | Settings sidebar | Press **Workspace**. | You return to the hospital dashboard or the Pharmacy home. | ☐ | |

---

## 4. PART 3: Everything else (P2, about 40 min)

| Step | Who | Where | What to do | Expect | Done | Notes |
| ---- | --- | ----- | ---------- | ------ | ---- | ----- |
| 3.1 | Mahesh | Menu: Lists, **Suppliers** | Press **Add a supplier**. Fill name `Kaveri Test Pharma`, any code `SUP900`, then **Save**. | The supplier appears in the list. | ☐ | Field names depend on the form. |
| 3.2 | Mahesh | Suppliers | Press **Edit** on the new supplier, change the phone, **Save**. | "Saved." and the new value shows. | ☐ | |
| 3.3 | Mahesh | Menu: Lists, **Medicines** | Press **Add a medicine**: Code `TESTMED1`, Name `Cetrimide Lotion 100 ml`, Unit Bottle, GST `18`, Reorder level `5`. **Save**. | "The medicine was added." It appears in the list with GST 18%. | ☐ | |
| 3.4 | Mahesh | Medicines | **Edit** `Cetrimide Lotion 100 ml`, switch **Active** off, Save. | The row shows **Switched off**. It does not come up in New sale search. | ☐ | |
| 3.5 | Mahesh | Dashboard or Medicines, the **Medicines without a GST rate** box (`#missing-gst`) | Tick **Iron and Folic acid** and **Clobetasol cream**. Press **Set GST for 2 selected**. Type `12`. Press **Set GST**. | "GST set for 2 medicines." The box says every active medicine has a GST rate. | ☐ | The bulk panel. |
| 3.6 | Mahesh | Pharmacy dashboard | Reload. | The **Needs attention** row about GST is gone. | ☐ | |
| 3.7 | Mahesh | Dashboard, **Set up your pharmacy** | If the card shows, read it. Press **Show steps** and **Hide steps**, then **Dismiss for now**. | A card "3 of 6 done" with a bar and steps. Dismiss hides it for this device. A step you have not done has a **Start** link. | ☐ | The card is gone for good when all six are done. |
| 3.8 | Mahesh | Menu: Lists, **Customers** | **Add a customer**: a saved customer `Kavitha Joshi`, phone `9811122233`, credit allowed, limit `2000`. **Save**. | The customer is in the list with "Credit allowed". | ☐ | |
| 3.9 | Mahesh | New sale | Choose **Saved customer**, find `Kavitha Joshi`. Add `Paracetamol 500 mg` qty `10`. In Payment leave nothing, so the whole amount stays **Left on credit**. **Make the bill**. | "Bill made" with "Left on credit" equal to the total. | ☐ | |
| 3.10 | Mahesh | Menu: Money, **Dues** | Find `Kavitha Joshi`. Press **Take a payment**, choose Cash, press **Take the payment**. | She is listed as owing the bill amount. After the payment a receipt is made, the dues go down and a dues receipt can be printed. | ☐ | |
| 3.11 | Mahesh | Menu: Lists, **Offers** | **Add an offer**: a percent off with a coupon code `WELCOME10`. **Save**. | The offer is in the list. | ☐ | |
| 3.12 | Mahesh | New sale | Add any medicine. In the extras enter **Coupon code** `WELCOME10`. | The Bill box shows a line "Offer: ..." and a lower total. | ☐ | |
| 3.13 | Mahesh | New sale, a basket line, **Price and discount** | Enter **Discount on this line** `5` and a reason `Regular customer`. | The total drops. Without the reason, the message "A reason is needed for the price change or discount." shows. | ☐ | Do not make this bill; press **Clear the basket**. |
| 3.14 | Mahesh | Menu: Stock, **Batches**, **Open** a batch | In **Correct this batch** choose **Take out**, quantity `1`, reason `Count correction`, **Save correction**. | "Correction saved." The History of the batch has the new line. | ☐ | |
| 3.15 | Mahesh | Menu: Stock, **Stock changes**, **Write-off and expired stock** | Press **Write off** on one batch, units `1`, reason `Damaged in transit`. | "Done. ... units left." | ☐ | |
| 3.16 | Mahesh | Stock changes, **Supplier returns** | **New supplier return**, add one batch, **Save return**. | The return shows in the list. | ☐ | |
| 3.17 | Mahesh | Stock changes, **Stock audit** | Enter a count for one batch and press **Save counts**. | "Saved". Do not approve the audit if you want the stock to stay as it is. | ☐ | (not sure) the approve button text. |
| 3.18 | Mahesh | Menu: Stock, **Transfers**, **New transfer** | Choose the other branch (**Dharwad Clinic**), add one medicine and a quantity, send. | The transfer shows as **In Transit** in the list. | ☐ | The Dharwad branch must be switched on for Pharmacy. If the screen has no branch to choose, write it down. |
| 3.19 | Mahesh | Menu: Stock, **Opening stock** | Read the page. Press the button to download the Excel template. Do **not** upload. | Steps: Download the Excel template, Fill it in, Upload and check. A template file downloads. | ☐ | Opening stock is for the first day only. |
| 3.20 | Mahesh | Menu: Stock, **To departments** | Open the page. | A list of department supplies (empty at first is fine). | ☐ | To make one, on New sale tick "Medicines go to a hospital department" and enter a department name `OT`. |
| 3.21 | Mahesh | Menu: Lists, **Medicines**, **Upload a list** | Open the upload page. Press **Download the list** first. | The upload page asks for a file and shows a preview step. A file downloads. | ☐ | Do not upload. |
| 3.22 | Mahesh | Menu: Reports | Pick today. Open each report in turn: Day collection, Daily sales, By payment mode, GST summary, Returns, Discounts, Price changes, Stock value, Schedule H1 and X register. | Each opens a table with a total row. The numbers match the bills made today. | ☐ | |
| 3.23 | Mahesh | Reports, GST summary and Day collection | Press **Download GST summary as Excel** and **Download Excel** (Day collection). | A `.xlsx` file downloads each time. | ☐ | (not sure) whether a CSV button exists. Write what you see. |
| 3.24 | Mahesh | Bills, open a bill | Press **Print** (then **A4**, **A5**, **Plain text**). | Each print layout opens and shows the same lines. The text layout is plain text. | ☐ | |
| 3.25 | Mahesh | Prescriptions, open a prescription, **Print prescription** | Open the print page. | A prescription print with patient, doctor, medicines. "Opening or printing is recorded." | ☐ | |
| 3.26 | Mahesh | Dues, a dues receipt | Open the receipt print from step 3.10. | A dues receipt print. | ☐ | |
| 3.27 | Mahesh | Prescriptions, the seeded Vasanthi prescription (3 medicines) | Open it. Use the **Mark** menu on one line: **Not taken**. Use **Bought outside** on another. | The line status changes. The prescription is **Partly dispensed** or **Completed** when all lines are dealt with. **Back to pending** undoes a mark. | ☐ | |
| 3.28 | Mahesh | Prescriptions, filter **All, with expired** | Switch the filter. | Expired prescriptions show too, with the status **Expired**. | ☐ | |
| 3.29 | Mahesh | Prescriptions, view **Who opened what** | Switch the view. | A list of every open and print: when, who, patient, action. The opens of Part 1 are there (Lakshmi Prabhu, Opened or Printed). | ☐ | This is the audit log of prescriptions. (not sure) whether Lakshmi can see this view. |
| 3.30 | Lakshmi | Address bar | Type `http://127.0.0.1:3001/app/pharmacy?tab=reports`. | She is not shown the Reports page (the page opens on a tab she may use, or a message). | ☐ | Permissions are also enforced by the API. Note what you see. |
| 3.31 | Lakshmi | Medicines | Open the list. | She can see medicines but has no **Add a medicine** or **Edit** buttons. | ☐ | Mastersread only. |
| 3.32 | Lakshmi (Sagarika Super Admin, other person) | New incognito window, `/login` | Code `sagarika-mangaluru`, email `lakshmi.prabhu@sagarika.example.org`, password `SEED_SUPERADMIN_PASSWORD`. | Signs in. The menu has **no Pharmacy** (Sagarika has only OPD). | ☐ | Tenant check. |
| 3.33 | Same person | Address bar | Type `http://127.0.0.1:3001/app/pharmacy`. | The page does not open: a notice that the module is not available, or a return to the home page. No Nandavana data shows. | ☐ | |
| 3.34 | Pharmacist of Nandavana | `/login` | Try `lakshmi.prabhu@nandavana.example.org` with access code `sagarika-mangaluru`. | The generic error "...incorrect". Never "wrong hospital". | ☐ | Counts one failed try. |
| 3.35 | Mahesh | Switch to the Dharwad branch (top bar branch chip) | Open Stock. | Stock of Dharwad Clinic (different from Hubballi Main). The bills of Hubballi are not in Dharwad. | ☐ | Branch separation. |

---

## 5. PART 4: HQ and Super Admin quick check (P2, 10 min)

| Step | Who | Where | What to do | Expect | Done | Notes |
| ---- | --- | ----- | ---------- | ------ | ---- | ----- |
| 4.1 | Anil Deshmukh (HQ Admin) | New incognito window, `/login` | Access code **empty**. Email `anil.deshmukh@indigo.example.org`, password `SEED_INDIGO_PASSWORD`. | The **HQ home** opens. Left menu: Hospitals, Onboard hospital, Template library, Terminology, HQ Staff, Activity log. | ☐ | |
| 4.2 | Anil | HQ home | Read the tiles and the hospitals card. Type `Sagarika` in the search box. | Tiles Hospitals 2, HQ Staff accounts, System health. The table lists Nandavana and Sagarika with Code, Modules, Status, Visits today. Search narrows to Sagarika. Footer "N records · Page 1 of 1". | ☐ | |
| 4.3 | Anil | Hospitals table, **Open** | Open **Nandavana Multispeciality Hospital**. | The hospital page with branches and the library settings. No patient names or money. | ☐ | |
| 4.4 | Anil | Menu: **Onboard hospital** | Look at the three steps. Do **not** press Create at the end. | A stepper (Hospital details, Access code and Super Admin, Modules) and a card with fields in two columns, a footer with **Next**. | ☐ | Do not create a hospital. |
| 4.5 | Anil | Menu: **Template library** | Read the page. | The Templates card with rows and **Take out of the library** buttons, the **New template** card, the Logos card. | ☐ | |
| 4.6 | Anil | Menu: **Terminology** | Pick a hospital. | A card with the hospital select and boxes for the words (Patient, Doctor, ...) and **Save the words**. | ☐ | Do not save. |
| 4.7 | Anil | Menu: **HQ Staff** | Read the page. | A card **Add HQ Staff** (name, email) and one card for **Divya Menon** with hospital tick boxes, permission tick boxes and the buttons Save permissions, Save hospitals, Switch off. | ☐ | |
| 4.8 | Anil | Menu: **Activity log** | Open it. | A list of HQ changes, or "Nothing recorded yet." | ☐ | |
| 4.9 | Ramesh Kulkarni (Super Admin) | New incognito window, `/login` | Access code `nandavana-hubballi`, his email, `SEED_SUPERADMIN_PASSWORD`. | The hospital home with greeting, tiles, Quick actions and charts. The menu has Dashboard, Patients, IPD wards, Lab and radiology, Online booking, OPD queue, Pharmacy, Administration, Settings. | ☐ | |
| 4.10 | Ramesh | Menu: Settings | Open it. | "Choose a section" with the sections as a grid. The left menu is the Settings menu (Hospital, Patients, OPD, Billing, Pharmacy groups). | ☐ | |
| 4.11 | Ramesh | Settings, **Logo** | Open it. | The hospital logo card. | ☐ | |
| 4.12 | Ramesh | Menu: Administration | Open it. | A chooser with Staff, Roles and Doctors. | ☐ | |

---

## 6. Bug log

| ID | Step | Screen | What happened | Severity (P1, P2, P3) | Status |
| -- | ---- | ------ | ------------- | --------------------- | ------ |
| B1 | | | | | Open |
| B2 | | | | | Open |
| B3 | | | | | Open |
| B4 | | | | | Open |
| B5 | | | | | Open |
| B6 | | | | | Open |
| B7 | | | | | Open |
| B8 | | | | | Open |
| B9 | | | | | Open |
| B10 | | | | | Open |

---

## 7. The 5-minute demo script (for 4 pm)

Reset the database first (step 0) and do not run the long test before the demo. Use two windows: Lakshmi in one, Mahesh in the other, already signed in.

| # | Who | Show | Say (one sentence) |
| - | --- | ---- | ------------------ |
| 1 | Mahesh | **Pharmacy dashboard** | "This is the pharmacy at a glance: sales, prescriptions waiting, low stock and expiry." |
| 2 | Mahesh | Left menu in **Pharmacy mode** | "Everything the pharmacy does is in one menu, and each role sees only its own items." |
| 3 | Lakshmi | **Prescriptions**, search Vasanthi | "A doctor's completed prescription arrives here by itself." |
| 4 | Lakshmi | Open it, **Bill this** | "One press fills the basket with the right quantities." |
| 5 | Lakshmi | The **Not on this bill** line (Folic acid) | "A medicine without a GST rate is blocked, and the reason is clear." |
| 6 | Mahesh | **Medicines**, set GST on Folic acid | "The admin fixes the rate once." |
| 7 | Lakshmi | **Make the bill** with **Cash** | "The bill is made and the stock goes down by batch." |
| 8 | Lakshmi | **Print the bill** | "A GST bill, ready to print on A4, A5 or plain text." |
| 9 | Lakshmi | Open the prescription again | "It shows Given, and it cannot be billed twice." |
| 10 | Lakshmi | **New sale**, walk-in, **UPI** | "A counter sale without a prescription, paid by UPI." |
| 11 | Mahesh | **Stock**, filter **Low stock** | "Low stock is flagged against the reorder level." |
| 12 | Mahesh | **Receive goods** from a supplier | "Goods come in as batches with expiry and cost." |
| 13 | Mahesh | **Bills**, open a bill, **Return** | "A return makes a credit note and puts the stock back." |
| 14 | Mahesh | **Reports**, **Day collection** | "At closing time: cash, UPI and credit per person, in Excel too." |
| 15 | Anil | **HQ home** | "Indigo's head office sees every hospital by counts only, never patient data." |
