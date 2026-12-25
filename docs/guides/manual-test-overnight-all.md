# Manual test: everything built overnight, in one click-through

For Rakshith. One walk through all nine branches and the work added after them. Test on the
`feature/billing-module` branch, on your development database, after migrating. Nobody has looked at these screens in
a browser yet, so write down anything that differs.

Do the parts in order. Later steps reuse the patients and data of earlier steps.

Tick `[x]` when a step passes. If a step fails, note the step number, what you clicked and what you saw.

## Who to sign in as

Passwords are never written here. They are the `.env` variables named in [dev-accounts.md](dev-accounts.md). The access
code for all Nandavana logins is `nandavana-hubballi`. Open the app only at `http://127.0.0.1:3001`.

| Short name           | Email                                   | `.env` variable              |
| -------------------- | --------------------------------------- | ---------------------------- |
| Super                | `ramesh.kulkarni@nandavana.example.org` | `SEED_SUPERADMIN_PASSWORD`   |
| Admin                | `shobha.patil@nandavana.example.org`    | `SEED_BRANCH_ADMIN_PASSWORD` |
| Reception            | `anitha.gowda@nandavana.example.org`    | `SEED_STAFF_PASSWORD`        |
| Nurse                | `kavitha.nayak@nandavana.example.org`   | `SEED_STAFF_PASSWORD`        |
| Doctor               | `vinayak.hegde@nandavana.example.org`   | `SEED_STAFF_PASSWORD`        |
| Technician           | `ganesh.hiremath@nandavana.example.org` | `SEED_STAFF_PASSWORD`        |
| Radiologist          | `anand.joshi@nandavana.example.org`     | `SEED_STAFF_PASSWORD`        |
| Pharmacist           | `lakshmi.prabhu@nandavana.example.org`  | `SEED_STAFF_PASSWORD`        |
| HQ (Indigo HQ tab)   | `anil.deshmukh@indigo.example.org`      | `SEED_INDIGO_PASSWORD`       |
| Doctor without a fee | `meenakshi.iyer@nandavana.example.org`  | `SEED_STAFF_PASSWORD`        |

Keep two roles open at once with a normal window and a private window. Tabs of the same window share one sign-in.

## Patients you will make

Register these as you reach them. Any age and phone will do, but use a different phone for each.

| Patient          | Sex    | Used for                                        |
| ---------------- | ------ | ----------------------------------------------- |
| Suma Hiremath    | Female | OPD, scans, admission, orders, refunds, billing |
| Basavaraj Kamble | Male   | Waiting test moved to admission, tally          |
| Ravi Jadhav      | Male   | Not taken, asking to cancel an admission        |
| Kamala Bhat      | Female | Visiting doctor, billing type                   |
| Nagaraj Pujar    | Male   | Bed and time guard                              |
| Imran Mulla      | Male   | Bed and time guard                              |
| Manjunath Angadi | Male   | Discount guard                                  |

## Part 0. Setup (PowerShell)

Stop your own API and web servers first (Ctrl+C in their windows).

```powershell
Set-Location "D:\Indigo\Hospigo Code"
git branch --show-current
memurai-cli -h 127.0.0.1 ping
npm run prisma:generate -w @hospigo/api
npm run prisma:migrate -w @hospigo/api
```

The branch must be `feature/billing-module`. Redis must answer `PONG`. The migrate command changes your development
database (new tables, rules, and the Billing module switched on). Do not run `dev:reset`.

Then open three more PowerShell windows.

Mail catcher (needed for the visiting doctor and account steps):

```powershell
Set-Location "D:\Indigo\Tools\mailpit"
.\mailpit.exe --listen 127.0.0.1:8025 --smtp 127.0.0.1:1025
```

API:

```powershell
Set-Location "D:\Indigo\Hospigo Code"
npm run dev -w @hospigo/api
```

Web:

```powershell
Set-Location "D:\Indigo\Hospigo Code"
npm run dev -w @hospigo/web
```

| #   | Tick | Do                           | You should see                               |
| --- | ---- | ---------------------------- | -------------------------------------------- |
| 0.1 | [ ]  | Read the API window          | No "THE DATABASE IS BEHIND THE CODE" message |
| 0.2 | [ ]  | Open `http://127.0.0.1:3001` | The sign-in page                             |
| 0.3 | [ ]  | Open `http://127.0.0.1:8025` | The Mailpit inbox                            |

## Part 1. Settings (sign in as Super)

| #    | Tick | Do                                                                                    | You should see                                                     |
| ---- | ---- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 1.1  | [ ]  | Look at the sidebar                                                                   | **Billing** is there                                               |
| 1.2  | [ ]  | Settings, open the sidebar group once called Billing                                  | It is now **Prices and numbers**                                   |
| 1.3  | [ ]  | Settings, **IPD setup**                                                               | Rooms and wards are there (General, Semi special, Private, Deluxe) |
| 1.4  | [ ]  | Same page, **Consultant visit fees**: **Change** for Dr. Vinayak Hegde, 500, **Save** | ₹500.00. Leave Dr. Meenakshi Iyer as **Not set**                   |
| 1.5  | [ ]  | **Refund alone limit**: type 500, **Save limit**                                      | Saved                                                              |
| 1.6  | [ ]  | **Results from before an admission**: type 0, then 400, then 45, **Save days**        | 0 and 400 are refused; 45 is saved                                 |
| 1.7  | [ ]  | **Back-dating an admission**: type 0, then 91, then 30, **Save days**                 | 0 and 91 are refused; 30 is saved                                  |
| 1.8  | [ ]  | **Procedures**: **Add procedure**, press **Save** with empty boxes                    | The empty boxes are marked                                         |
| 1.9  | [ ]  | Code `INJ`, name `Injection IM`, price 150, today, **Save**                           | The row, ₹150.00                                                   |
| 1.10 | [ ]  | Add another with code `inj`                                                           | "That code is already used."                                       |
| 1.11 | [ ]  | On the row, **Price**: 180 from a day next week                                       | ₹150.00 and "₹180.00 from ..."; both under **All prices**          |
| 1.12 | [ ]  | Settings, **OPD rules**: **Remember a lab test for (days)**, try 0, 31, then 1        | 0 and 31 are refused; 1 is saved                                   |
| 1.13 | [ ]  | Same page, **A wait is long after (minutes)**: try 4, then 5, **Save**                | 4 is refused; 5 is saved. You put back 30 in step 2.9              |
| 1.14 | [ ]  | Administration, Roles, **Edit** the **Doctor** role                                   | Look for "Order investigations and scans for an admitted patient"  |
| 1.15 | [ ]  | If that box is not ticked, tick it and **Save**                                       | Saved. Older Doctor roles do not get the new right by themselves   |

## Part 2. OPD visits and tests

| #   | Tick | Who       | Do                                                                                                                             | You should see                                                      |
| --- | ---- | --------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| 2.1 | [ ]  | Reception | **Register patient** Suma Hiremath, then **New visit** with Dr. Vinayak Hegde and take the payment                             | A token                                                             |
| 2.2 | [ ]  | Doctor    | OPD queue, open her, **Start consultation**. Write symptoms. **Order a test**: X-ray chest PA view, Complete blood count (CBC) | Both listed as **Ordered**                                          |
| 2.3 | [ ]  | Doctor    | **Complete consultation**, **Complete**                                                                                        | Completed and locked                                                |
| 2.4 | [ ]  | Reception | Investigations, **Tests to bill**, **Bill tests** for her, keep both ticked, take payment                                      | "Tests billed", a receipt                                           |
| 2.5 | [ ]  | Reception | Register Basavaraj Kamble and make a paid visit                                                                                | A token                                                             |
| 2.6 | [ ]  | Doctor    | Consultation: order **Lipid profile** only, complete                                                                           | Ordered. **Do not bill it.** It is used in 5.6                      |
| 2.7 | [ ]  | Reception | Register Ravi Jadhav, paid visit. Doctor orders **ESR** only and completes                                                     | It waits under Tests to bill                                        |
| 2.8 | [ ]  | Reception | Open Ravi's tests, untick ESR, write why, **Mark as not taken**                                                                | "Marked as not taken"; he leaves the list; no bill                  |
| 2.9 | [ ]  | Super     | One paid visit waiting for six minutes, then the home **Dashboard**. Afterwards put the long wait back to 30                   | "... patients waiting more than 5 minutes" under Attention required |

## Part 3. Scan and report

| #   | Tick | Who        | Do                                                                       | You should see             |
| --- | ---- | ---------- | ------------------------------------------------------------------------ | -------------------------- |
| 3.1 | [ ]  | Technician | Radiology, **Scan work list**, **Open** Suma's X-ray, **Start the scan** | "The scan has started."    |
| 3.2 | [ ]  | Technician | **Scan done**                                                            | "The scan is marked done." |

Do not add the report yet. Step 4.6 needs it missing first.

## Part 4. Admission and earlier results

| #    | Tick | Who         | Do                                                                                                                                                          | You should see                                                                                                |
| ---- | ---- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 4.1  | [ ]  | Reception   | IPD wards, **New admission**: Suma, consultant Dr. Vinayak Hegde, a reason, a Female general bed, deposit 2000 Cash                                         | An IP number; the file opens                                                                                  |
| 4.2  | [ ]  | Reception   | Look at the tabs of her file                                                                                                                                | No **Earlier results** tab                                                                                    |
| 4.3  | [ ]  | Reception   | On **Charges and deposits**, **Take a deposit** 1000 by UPI with no reference                                                                               | It asks for the reference. Type one and save: held ₹3,000.00                                                  |
| 4.4  | [ ]  | Reception   | **Print receipt** on a deposit                                                                                                                              | A receipt page                                                                                                |
| 4.5  | [ ]  | Nurse       | Her file, tab **Earlier results**                                                                                                                           | "last 45 days". X-ray "Report not ready", CBC "Paid. No result is stored here". No amounts                    |
| 4.6  | [ ]  | Radiologist | Radiology, **Scan reports**, **Upload report** (a small PDF) or **Type report** for the X-ray                                                               | Saved                                                                                                         |
| 4.7  | [ ]  | Nurse       | Same tab again, **Open report**                                                                                                                             | The report opens; the row shows its date                                                                      |
| 4.8  | [ ]  | Radiologist | **New version** of that report, with a reason                                                                                                               | "The older version is kept."                                                                                  |
| 4.9  | [ ]  | Doctor      | Her file, **Earlier results**                                                                                                                               | It says replaced report; **Open report** shows the new version                                                |
| 4.10 | [ ]  | Super       | Administration, Activity log                                                                                                                                | "Saw results from before an admission", "Changed how far back earlier results go"                             |
| 4.11 | [ ]  | Reception   | New admission for Ravi Jadhav, date it 10 days ago, after setting back-dating to 5 as Super                                                                 | "That date is more than 5 days ago." Change to today and admit. Super puts back-dating to 30                  |
| 4.12 | [ ]  | Super       | With back-dating at 5: admit a patient dated now, then **Correct admission time** to 5 days ago, one hour earlier than now; then 5 days ago, one hour later | First: "That is more than 5 days (of 24 hours) before this admission was entered." Second: saved. Put back 30 |

## Part 5. Orders from the ward, and the counter

| #    | Tick | Who       | Do                                                                                                     | You should see                                                                                                  |
| ---- | ---- | --------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| 5.1  | [ ]  | Nurse     | Suma's file, **Order test or scan**, press **Order** with nothing chosen                               | "Choose a test or scan."                                                                                        |
| 5.2  | [ ]  | Nurse     | Choose **Ultrasound abdomen and pelvis** and **Haemoglobin**, doctor Vinayak Hegde, no note, **Order** | The note is asked for. No prices are shown to the nurse                                                         |
| 5.3  | [ ]  | Nurse     | Type a note, **Order**                                                                                 | Both on the **Orders** tab as **Waiting**; **Pending orders** 2                                                 |
| 5.4  | [ ]  | Nurse     | Order **Haemoglobin** again; then choose **CBC** (billed at the counter today)                         | "already ordered" and, for CBC, "paid at the counter on bill ..."; **Order anyway**. Close without ordering     |
| 5.5  | [ ]  | Reception | Investigations, **New scan order** for Suma                                                            | Refused: raise it from the inpatient file                                                                       |
| 5.6  | [ ]  | Reception | **New admission** for Basavaraj (Male general bed). Then Investigations, open his Lipid profile        | "This patient is admitted (IP ...)"; paying waits for **Bill at the counter anyway**. Close                     |
| 5.7  | [ ]  | Nurse     | His file, **Orders**, **Move to admission** on the Lipid profile, **Move**                             | It leaves Tests to bill and is an inpatient order                                                               |
| 5.8  | [ ]  | Nurse     | On Suma, **Done**, **Mark done** on Haemoglobin                                                        | **Done**                                                                                                        |
| 5.9  | [ ]  | Doctor    | New paid visit for Suma (Reception makes it first): order **Haemoglobin**, complete                    | Ordered                                                                                                         |
| 5.10 | [ ]  | Reception | Investigations, open that Haemoglobin                                                                  | "Already charged to the admission: ..." and **Charge it a second time**. Do not bill; untick and mark not taken |
| 5.11 | [ ]  | Super     | Suma's file, **Charges and deposits**                                                                  | One "Test or scan: ..." line per order, with no Reverse button                                                  |
| 5.12 | [ ]  | Nurse     | Tab **Billing tally**, open the what-was-done list                                                     | Only **Visits** and **Procedures**, no Scans or Lab tests                                                       |
| 5.13 | [ ]  | Super     | **Add charge**, type a word of the ultrasound's name                                                   | A warning that it would be charged twice. Close                                                                 |

### Cancel rules

Nurses and doctors only ask. Reception cancels a waiting order. An Admin cancels and decides requests. A done scan
cannot be cancelled by anyone.

| #     | Tick | Who          | Do                                                                                                   | You should see                                                             |
| ----- | ---- | ------------ | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 5.14  | [ ]  | Nurse        | Look at the waiting ultrasound                                                                       | **Ask to cancel**, no **Cancel order**                                     |
| 5.15  | [ ]  | Nurse        | **Ask to cancel**: send with no reason, then with one                                                | The reason is asked for; then "... asked to cancel: ..." and no second ask |
| 5.16  | [ ]  | Admin        | The bell (wait up to 20 seconds), then IPD wards, **Approvals**                                      | **Requests to cancel**; a row naming the scan and its charge               |
| 5.17  | [ ]  | Admin        | **Decline** with no note, then with one                                                              | A note is needed; on the file "... declined to cancel: ..."                |
| 5.18  | [ ]  | Nurse, Admin | Ask again; Admin approves                                                                            | **Cancelled**; one reversal on Charges and deposits                        |
| 5.19  | [ ]  | Nurse        | Order the ultrasound again, **Ask to cancel**; Technician presses **Start the scan**; Admin approves | "The scan has already started." The request still waits                    |
| 5.20  | [ ]  | Technician   | **Scan done** on it                                                                                  | The request closes by itself                                               |
| 5.21  | [ ]  | Admin        | Look at that done scan                                                                               | No **Cancel order**                                                        |
| 5.22  | [ ]  | Nurse        | Order **X-ray knee**. Technician: **Not done**, then give the reason                                 | The reason is asked for; it leaves the list; its charge is reversed        |
| 5.23  | [ ]  | Nurse        | Order **ESR** (use **Order anyway** if asked)                                                        | Waiting                                                                    |
| 5.24  | [ ]  | Reception    | **Cancel order** on the ESR, with a reason                                                           | **Cancelled** with the name and reason                                     |
| 5.25  | [ ]  | Radiologist  | Report the done ultrasound (**Upload report** or **Type report**)                                    | On her file: **Report ready**, **Not opened**, **Open report**             |
| 5.26  | [ ]  | Doctor       | The bell                                                                                             | **Inpatient scan reports**                                                 |
| 5.27  | [ ]  | Nurse        | **Open report** on the file                                                                          | It opens; the count goes away                                              |
| 5.27a | [ ]  | Super        | Administration, Activity log                                                                         | "Opened a report" with Suma's IP number                                    |

## Part 6. Approvals, refunds and cancelling an admission

| #    | Tick | Who              | Do                                                                     | You should see                                                                                                            |
| ---- | ---- | ---------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 6.1  | [ ]  | Reception        | Suma, **Request deposit refund** 100, a reason                         | **Waiting for approval**                                                                                                  |
| 6.2  | [ ]  | Admin            | The bell, the **IPD dashboard** and the home **Dashboard**             | **Deposit refunds** 1 waiting, the same number on all three                                                               |
| 6.3  | [ ]  | Admin            | **Approvals**, **Approve**                                             | It moves to the decided list; held ₹2,900.00                                                                              |
| 6.4  | [ ]  | Admin            | Suma's file                                                            | **Refund now** and **Ask for approval**, "At most ₹500.00 can be refunded alone" or "You may refund up to ₹500.00 alone." |
| 6.5  | [ ]  | Admin            | **Refund now**, type a reason, then change the amount to 600           | The amount is marked; nothing is sent                                                                                     |
| 6.6  | [ ]  | Admin            | 500, **Refund and close** (give a UPI reference if asked)              | Saved, **Approved** and **One person**; held ₹2,400.00                                                                    |
| 6.7  | [ ]  | Admin            | Look at the file again                                                 | "The refund alone limit is used up. Ask for approval."                                                                    |
| 6.8  | [ ]  | Reception        | Same file                                                              | No **Refund now**                                                                                                         |
| 6.9  | [ ]  | Super            | Same file                                                              | **Refund now** still there: the limit is not the Super Admin's                                                            |
| 6.10 | [ ]  | Reception        | Ravi's file                                                            | **Ask to cancel**, not **Cancel admission**                                                                               |
| 6.11 | [ ]  | Reception        | **Ask to cancel**, a reason, **Send the request**                      | A line "... asked on ... to cancel"; the button is gone                                                                   |
| 6.12 | [ ]  | Reception        | **Transfer to another bed** on Ravi                                    | Works: nothing is blocked while a request waits                                                                           |
| 6.13 | [ ]  | Admin            | Bell and dashboards, then **Approvals**                                | **Requests to cancel** 1; bed, daily charges, unsigned entries                                                            |
| 6.14 | [ ]  | Admin            | **Decline** empty, then with a note                                    | The note is needed                                                                                                        |
| 6.15 | [ ]  | Reception, Admin | Ravi: take a deposit of 100 after asking again; Admin approves         | "A deposit is held. Refund it first."; the request still waits                                                            |
| 6.16 | [ ]  | Super            | **Refund now** the 100, then Admin **Approve**, **Approve and cancel** | Cancelled; the bed goes to cleaning                                                                                       |
| 6.17 | [ ]  | Admin            | Suma, **Cancel admission**                                             | Refused (money held, or done scans keep the admission)                                                                    |
| 6.18 | [ ]  | Admin            | On any patient file, look for **Ask to cancel**                        | Not there: an Admin cancels                                                                                               |

## Part 7. Tally, procedures and doctor signing

| #   | Tick | Who           | Do                                                                                             | You should see                                                 |
| --- | ---- | ------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 7.1 | [ ]  | Nurse         | Basavaraj, **Billing tally**: add `Injection IM`, **Add to tally**                             | It waits for a signature; no money shown to the nurse          |
| 7.2 | [ ]  | Nurse         | Add a **Consultant visit** by Dr. Vinayak Hegde, and one by Dr. Meenakshi Iyer                 | Both wait                                                      |
| 7.3 | [ ]  | Admin         | Bell and dashboards                                                                            | **Visits with no fee set**                                     |
| 7.4 | [ ]  | Super         | IPD setup, set Dr. Meenakshi Iyer's visit fee                                                  | The line goes                                                  |
| 7.5 | [ ]  | Doctor        | IPD wards, **Billing tally**, **Sign** your day                                                | Your entries leave the list                                    |
| 7.6 | [ ]  | Super         | Basavaraj, **Charges and deposits**                                                            | "Procedure: Injection IM" and the visit at ₹500.00             |
| 7.7 | [ ]  | Super         | IPD setup, the Procedures row                                                                  | No **Rename** once it has been used                            |
| 7.8 | [ ]  | Nurse, Doctor | Nurse: **Ask doctor to take back** on the signed visit; Doctor: **Sign the take back**         | The charge is reversed                                         |
| 7.9 | [ ]  | Super         | On the signed injection, **Take off bill**: with no reason, then with one; **Show taken back** | A reason is needed; the entry is struck through with your name |

Optional, cannot be undone: IPD setup, **Move from lab tests**, choose **Widal test**, **Continue**. You see "This
cannot be undone." **Move to procedures** makes it a procedure; a doctor can no longer order it. Skip it if you want
to keep that lab test (or use `npm run dev:reset` later).

## Part 8. Visiting doctor, billing type, one visit's amount

First make his login.

| #    | Tick | Who            | Do                                                                                                                                                  | You should see                                                       |
| ---- | ---- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 8.1  | [ ]  | Super          | Administration, Roles, **Add role**, name `Visiting consultant`, **Start from** Visiting doctor, **Save**                                           | Only one power ticked                                                |
| 8.2  | [ ]  | Super          | Administration, Staff, **Add staff**: Dr. Girish Patil, `girish.patil@nandavana.example.org`, Hubballi Main, only that role, **Add and send email** | Waiting to activate                                                  |
| 8.3  | [ ]  | (Mailpit)      | Open the activation mail in Mailpit, follow the link, set a password of your own                                                                    | Activated                                                            |
| 8.4  | [ ]  | Reception      | **New admission** for Kamala Bhat: type **Referred by** `Dr. Girish Patil`, choose no consultant                                                    | **Make Dr. Girish Patil the consultant**                             |
| 8.5  | [ ]  | Reception      | Press it, type a phone, pick a bed, confirm                                                                                                         | The file shows him as "(visiting)" and says he cannot sign yet       |
| 8.6  | [ ]  | Reception      | Start another new admission, **Outside doctor…**, the same phone, then cancel                                                                       | Refused: that number is saved                                        |
| 8.7  | [ ]  | Reception      | Admissions, filter by doctor                                                                                                                        | He is in the list as "(visiting)"                                    |
| 8.8  | [ ]  | Super or Admin | Kamala's file, **Change billing type**, Insurance, empty reason, then with one                                                                      | A reason is needed; then the badge changes, no charge changes        |
| 8.9  | [ ]  | Admin          | IPD setup, **Consultant visit fees**: set his fee to 800                                                                                            | Listed, marked "cannot be signed"                                    |
| 8.10 | [ ]  | Nurse          | Kamala, **Billing tally**: write his visit                                                                                                          | **Waiting**, "Cannot be signed: the doctor has no working login"     |
| 8.11 | [ ]  | Admin          | IPD dashboard                                                                                                                                       | "... tally days of visiting doctors who cannot sign"                 |
| 8.12 | [ ]  | Super          | IPD setup, **Visiting doctors**, **Link login**                                                                                                     | Only logins whose one role is visiting doctor are listed             |
| 8.13 | [ ]  | Girish Patil   | Sign in (private window)                                                                                                                            | The tally only: his lines and **My patients**. No amounts            |
| 8.14 | [ ]  | Girish Patil   | Type `/app/patients`, then `/app/ipd/admissions`                                                                                                    | No permission                                                        |
| 8.15 | [ ]  | Girish Patil   | **Sign**                                                                                                                                            | Signed; the visit is charged at ₹800.00                              |
| 8.16 | [ ]  | Admin          | Kamala, Billing tally, **Change amount** on his visit: 900 and a reason                                                                             | "Amount changed from ... by ..."; old charge reversed, new one added |
| 8.17 | [ ]  | Nurse          | Same visit                                                                                                                                          | No amount and no reason shown                                        |
| 8.18 | [ ]  | Super          | **Unlink** him (reason), then **Switch off**                                                                                                        | Gone from the Consultant list; Kamala's admission keeps his name     |

## Part 9. Money guards (beds, dates, discounts)

Sign in as Super. There is no discharge screen yet, so these are the discharge-related money checks you can do.

| #    | Tick | Do                                                                                      | You should see                                                 |
| ---- | ---- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 9.1  | [ ]  | Admit Nagaraj Pujar into a free male bed X, dated two days ago at 09:00                 | Admitted                                                       |
| 9.2  | [ ]  | **Transfer to another bed**, dated yesterday 10:00                                      | Moved                                                          |
| 9.3  | [ ]  | Bed board, **Mark cleaned** on bed X; admit Imran Mulla into bed X, now                 | Admitted                                                       |
| 9.4  | [ ]  | Imran, **Correct admission time** to two days ago                                       | "That bed was not free at that date and time." Nothing changes |
| 9.5  | [ ]  | Correct it to yesterday 10:00                                                           | Saved; **Bed history** and **Room history** start yesterday    |
| 9.6  | [ ]  | Look at the activity on the file and "First recorded as"                                | They keep the time first recorded                              |
| 9.7  | [ ]  | Admit Manjunath Angadi into a Private room, dated three days ago; **Add daily charges** | Three days of charges                                          |
| 9.8  | [ ]  | **Give discount** equal to all the charges                                              | Saved; balance 0                                               |
| 9.9  | [ ]  | **Correct admission time** to yesterday                                                 | "The discounts would be more than the charges."                |
| 9.10 | [ ]  | **Transfer** to a General bed, dated at the admission time                              | The same words; still in the Private room                      |
| 9.11 | [ ]  | Reverse the discount, then correct the time to yesterday                                | Saved; only one day is charged                                 |

## Part 10. Billing

First make one pharmacy sale: as Pharmacist, Pharmacy, **New sale**, one medicine, pay by cash. If it cannot make the
bill, do "Before you start" in [manual-test-pharmacy-billing-screens.md](manual-test-pharmacy-billing-screens.md).
Also make one OPD refund request: as Reception, on a paid visit whose consultation has not started, **Request refund**.

| #     | Tick | Who   | Do                                                                          | You should see                                                                                                 |
| ----- | ---- | ----- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 10.1  | [ ]  | Super | Sidebar, **Billing**                                                        | Tabs **Daily collection**, **Refunds and approvals**, **Bills**, **Dues**                                      |
| 10.2  | [ ]  | Super | Type `/app/opd/reports?paymentMode=CASH`                                    | Daily collection with Cash chosen                                                                              |
| 10.3  | [ ]  | Super | Type `/app/opd/refunds?status=APPROVED`                                     | Refunds and approvals with Approved chosen                                                                     |
| 10.4  | [ ]  | Super | Daily collection, no filter                                                 | A **Pharmacy** table and **All money of the day**                                                              |
| 10.5  | [ ]  | Super | Under the tables                                                            | **Deposits taken**, **Deposits returned**, **Held now**                                                        |
| 10.6  | [ ]  | Super | Note **Held now**. Open IPD wards, **Admissions**                           | **Deposits held** is the same number                                                                           |
| 10.7  | [ ]  | Super | Choose yesterday                                                            | Taken and returned change; **Held now** does not                                                               |
| 10.8  | [ ]  | Super | Choose payment mode Cash                                                    | Pharmacy shows cash only; the **Tests billed** table follows the filter                                        |
| 10.9  | [ ]  | Super | Choose a doctor                                                             | A line saying pharmacy money is not in this total                                                              |
| 10.10 | [ ]  | Super | **Print and download**, the CSV and Excel "without pharmacy", with a filter | Files open. The Excel does not say "Matches the ledger: No"                                                    |
| 10.11 | [ ]  | Super | Home dashboard, click a doctor in the busiest doctors list                  | The report opens filtered to that doctor, not empty                                                            |
| 10.12 | [ ]  | Super | **Refunds and approvals**                                                   | **OPD refund requests**, **Inpatient deposit refunds**, **Pharmacy returns**. Decide the OPD one later (10.20) |
| 10.13 | [ ]  | Super | **Bills**: Consultation, Tests and scans, Pharmacy, IPD deposits            | Each lists, searches and prints                                                                                |
| 10.14 | [ ]  | Super | **Dues**                                                                    | The pharmacy dues screen                                                                                       |

### Billing as a module (HQ)

| #     | Tick | Who   | Do                                                                     | You should see                                                  |
| ----- | ---- | ----- | ---------------------------------------------------------------------- | --------------------------------------------------------------- |
| 10.15 | [ ]  | HQ    | **Modules and plans**, Nandavana                                       | A **Billing** row, already on                                   |
| 10.16 | [ ]  | HQ    | Switch Billing off for Hubballi Main only                              | Saved                                                           |
| 10.17 | [ ]  | Super | Sign out and in                                                        | No **Billing**; a **Refunds** item with the waiting number      |
| 10.18 | [ ]  | Super | Type `/app/billing/collection`                                         | Sent home: this area is not available                           |
| 10.19 | [ ]  | Super | Home dashboard, Investigations, IPD Approvals, Pharmacy bills and dues | No daily collection link; the others open as before             |
| 10.20 | [ ]  | Super | **Refunds**, approve or reject the OPD request                         | It works                                                        |
| 10.21 | [ ]  | HQ    | Switch Billing on again; Super signs in again                          | **Billing** is back; `/app/opd/refund-requests` goes to Billing |

## Part 11. Who sees what (permissions)

| #    | Tick | Who        | Do or look at                            | You should see                                                     |
| ---- | ---- | ---------- | ---------------------------------------- | ------------------------------------------------------------------ |
| 11.1 | [ ]  | Reception  | Sidebar, Billing                         | **Refunds and approvals** and **Bills**; no Daily collection       |
| 11.2 | [ ]  | Doctor     | Sidebar, then type `/app/billing`        | No Billing; sent home with no permission                           |
| 11.3 | [ ]  | Nurse      | The same                                 | The same                                                           |
| 11.4 | [ ]  | Pharmacist | Sidebar                                  | Only the Pharmacy menu                                             |
| 11.5 | [ ]  | Technician | Sidebar                                  | Only the Radiology menu                                            |
| 11.6 | [ ]  | Admin      | Settings, IPD setup                      | **Refund alone limit** shown, "Only the Super Admin changes this." |
| 11.7 | [ ]  | Admin      | **Save fees** after changing a daily fee | Saved; the limit is unchanged. Put the fee back                    |

Optional: give a staff member the **Admin** role for one branch only (Super, Staff). In IPD setup they see the
procedures and earlier-results days read only, with no Add, Move, Rename or Switch off.

## Part 12. Protect the Super Admin and Admin

Do this part last. It signs people out and changes accounts.

| #     | Tick | Who       | Do                                                                                             | You should see                                                       |
| ----- | ---- | --------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 12.1  | [ ]  | Admin     | Administration, Staff, look at Ramesh Kulkarni                                                 | "Only the Super Admin can change this person.", no buttons           |
| 12.2  | [ ]  | Admin     | **Add staff**, try to tick Super Admin or Admin, then close                                    | Cannot be ticked                                                     |
| 12.3  | [ ]  | Admin     | **Edit** your own row                                                                          | Email is locked ("Change your email in My profile."); roles locked   |
| 12.4  | [ ]  | Admin     | Edit a receptionist's phone                                                                    | Saved                                                                |
| 12.5  | [ ]  | Super     | Roles, **Add role** "Ward lead" with one patient power; give it to Anitha Gowda on Staff       | Saved                                                                |
| 12.6  | [ ]  | Reception | Sign in as Anitha in a private window                                                          | Works                                                                |
| 12.7  | [ ]  | Super     | Edit "Ward lead", tick the staff write power, **Save**                                         | "People who hold this role become Admins: they are signed out..."    |
| 12.8  | [ ]  | Anitha    | Press any menu item                                                                            | Signed out; the same password signs in again                         |
| 12.9  | [ ]  | Admin     | Roles, look at "Ward lead"                                                                     | "Only the Super Admin can change this role...", no buttons           |
| 12.10 | [ ]  | Super     | Take "Ward lead" off Anitha on Staff                                                           | Saved                                                                |
| 12.11 | [ ]  | Admin     | Administration, Doctors, look at a doctor who is also an Admin (only if you made one)          | "Only the Super Admin can change these details..."                   |
| 12.12 | [ ]  | Reception | Sign in as Anitha in two browsers. In one, My profile, **Change email** with a wrong password  | "... the current password is not right..."; still signed in          |
| 12.13 | [ ]  | Anitha    | In one browser, change your password on My profile. In the other, press any menu item          | The other one goes to the sign-in page. Change it back               |
| 12.14 | [ ]  | Anyone    | **Forgot password** (keep the mail), change the password in My profile, then open the old link | The link is refused                                                  |
| 12.15 | [ ]  | Super     | Staff, Edit Mohammed Irfan, tick **Admin**, **Save**                                           | "Is ... their email address?" with an unticked new-password box      |
| 12.16 | [ ]  | Super     | **Go back**, then Save again, leave the box, **Yes**                                           | "Saved. Their password is unchanged; they sign in again."            |
| 12.17 | [ ]  | Super     | Edit him, untick **Admin**, save. Sign in as him in a private window                           | Saved; he signs in with the old password                             |
| 12.18 | [ ]  | Super     | Tick **Admin** again, tick the new-password box, **Yes**, while his window is still open       | An activation mail; his window goes to sign-in; old password refused |
| 12.19 | [ ]  | Super     | Activity log, filter result **Failed**                                                         | Refusal lines with the staff code, no names of patients              |

Step 12.18 really changes Mohammed Irfan. Activate him from Mailpit, or run `npm run dev:reset` when you have finished
testing (it deletes everything you made above; see [dev-commands.md](dev-commands.md) "Before you reset").

## Part 13. Last look

| #    | Tick | Do                                                                                                | You should see                                                       |
| ---- | ---- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 13.1 | [ ]  | Activity log as Super: find order, cancel request, refund, procedure and visiting doctor lines    | Names, roles and IP numbers; no patient names, test names or amounts |
| 13.2 | [ ]  | Phone, tablet and wide widths: patient file, Order window, Orders tab, Earlier results, work list | Nothing runs off the side                                            |
| 13.3 | [ ]  | The same widths: Approvals, Refund now window, IPD setup, Daily collection, Bills, Roles, Staff   | Nothing runs off the side                                            |
| 13.4 | [ ]  | Pharmacy, Stock, **Receive goods** (as `mahesh.shetty@nandavana.example.org`)                     | "Received on" is today in India; no later day                        |
| 13.5 | [ ]  | Super, Pharmacy billing settings, help of the business profile                                    | The example names no pharmacy and no town                            |

## What you cannot check by hand

These rest on automated tests only. Do not count them as tested by you.

- The database's own rules for Super Admin and Admin accounts, and the rule that keeps the last Super Admin.
- The database money rules: ledger rights of each login, no temporary tables for app logins, a tally signature needing
  its charge, a discharged admission taking no tally row (there is no discharge screen yet).
- Two things at the same instant: two refunds, two signatures, unlink while signing, a scan finished while someone asks
  to cancel.
- Payments on each side of midnight.
- Money applied from a deposit to a bill (nothing does this yet).
- The "discounts above charges" bell line: the screens can no longer make that state.
- Row security between hospitals and branches.
- The Billing migration's backfill on any database other than yours.

## Postman (optional)

Each older guide in `docs/guides/manual-test-*.md` names its collection in `postman/collections/`. Some of the new
collections had never been run when the morning report was written. Some add or change data, so run them after this
walk, not in the middle of it.

## Before you merge

The behaviour changes and open decisions are in `docs/overnight/morning-report.md` ("Things that behave differently"
and "To decide"). Money, permission and migration changes still need your own review. Passing this guide is not that
review.
