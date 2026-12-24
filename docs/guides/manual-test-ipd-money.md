# Manual test: IPD money (deposits, refunds, tally, bill alert)

For Rakshith. About 20 minutes. Sign in with the accounts of `docs/guides/dev-accounts.md` at Hubballi (you type the password yourself).

Before you start, apply the new migrations to your database, then start the two servers:

```powershell
npm run prisma:migrate -w @hospigo/api
```

## 1. Setup (Super Admin)

1. Settings, **IPD setup**. Under **Deposit and alerts** set a suggested deposit, and a **Bill alert amount** of 100. Save.
2. Under **Consultant visit fees** press **Change** for Dr. Vinayak Hegde, type 500, Save. You see ₹500.00 on that row.

## 2. Deposit (Receptionist)

1. IPD wards, **New admission**. Choose a patient, a consultant (Dr. Vinayak Hegde), a reason and a bed. In **5. Deposit** type 5000, Cash. Confirm.
2. The patient file opens. On **Charges and deposits**, **Deposit history** shows ₹5,000.00 with a receipt number. Press **Print receipt**: one A5 page.
3. **Take a deposit**, 2000, UPI without a reference: it asks for one. Type it and save. **Deposit held** is ₹7,000.00.
4. Admissions list: the **Deposit** column shows the amount. As Super Admin, OPD queue, **Collection report**: the bill type **IPD deposit** shows ₹7,000.00 and the report says "Matches the ledger" (with no other deposits that day).

## 3. Refund (Receptionist asks, Admin decides)

1. As Receptionist: **Request deposit refund**, 3000, a reason. The request shows **Waiting for approval**. There is no Approvals tab for you.
2. As Super Admin: IPD wards, **Approvals**, **Approve**. The window shows UPI ₹2,000.00 and Cash ₹1,000.00 (latest deposit first). Type the UPI reference, Approve.
3. The row moves to **Decided in the last 7 days**. On the patient file, Deposit held is ₹4,000.00.

## 4. Tally (Nurse writes, Doctor signs)

1. As Nurse (Kavitha Nayak): the patient file, **Billing tally**. Add one **Consultant visit** by Dr. Vinayak Hegde, and one procedure. No money is shown to the nurse.
2. As Dr. Vinayak Hegde: IPD wards, **Billing tally**. The day is listed. Press **Sign**. The row goes.
3. As Receptionist: **Charges and deposits** now shows the visit at ₹500.00 and the procedure at its price.
4. As Nurse: **Ask doctor to take back** on the visit, with a reason. As the doctor: **Sign the take back**. The charge is reversed, and the activity list says "Charge reversed: Consultant visit: …".

## 5. Alert, dashboard, cancel (Super Admin)

1. The patient shows **Bill alert** on the patient file, the admissions list and the bed board (the Nurse sees no mark).
2. IPD **Dashboard**: **Money today** shows the deposits, the refund and any discount. **Waiting for action** lists refunds to approve and tally days to sign.
3. Try **Cancel Admission** on this patient: refused while deposit money is held.

## 6. Taking a charge off without the doctor (Nurse, then Super Admin)

1. As Nurse: add one **Consultant visit** by Dr. Vinayak Hegde. As the doctor: **Sign** it.
2. As Nurse: the signed entry offers **Ask doctor to take back** only, never **Take off bill**.
3. As Super Admin: the patient file, **Billing tally**, the only button beside that visit is **Take off bill**. Press the button in the window with no reason: it asks for one. Type a reason and press **Take off bill**.
4. Press **Show taken back**: the visit is struck through, "Taken off the bill by …, without the doctor's signature: …". On **Charges and deposits** the charge is reversed. The doctor has nothing to sign for it.
5. Activity log: **Tally charge taken back without the doctor's signature**, with your name and the IP number. A refused
   action reads as a sentence, for example "Tried to cancel an admission. Refused: a deposit is held."
