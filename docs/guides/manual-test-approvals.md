# Manual test: approvals (what waits for an Admin, one-person refund, limit)

On your development data (hospital Nandavana). First apply the migrations, then start the API and the web:
`npm run prisma:migrate -w @hospigo/api`. Open `http://127.0.0.1:3001`. Passwords: the variables named in
[dev-accounts.md](dev-accounts.md).

## 1. Postman

Import `postman/collections/hospigo-approvals.postman_collection.json`, choose the environment "Hospigo Local"
(`superadminPassword`, `branchAdminPassword`, `staffPassword`) and press **Run collection**. All green. It adds two
`AP-` patients, refunds what it took, cancels the admissions and puts the refund alone limit back.

## 2. What waits (as the Admin, Shobha Patil)

| Do                                                                        | You should see                                                       |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| As the receptionist, admit a patient, take a deposit of 2000, ask for 100 | Saved                                                                |
| As the Admin, open the bell (wait up to 20 seconds)                       | **Deposit refunds: 1 waiting for approval**; it opens Approvals      |
| Open the IPD dashboard, then the Home dashboard                           | The same number in "Waiting for action" and in "Attention required"  |
| As the Admin, ask for a refund yourself on another patient                | Your own request does not raise your number; it does for Super Admin |
| Write a consultant visit on the tally for a doctor with no IPD visit fee  | Bell and dashboards: **Visits with no fee set**; it opens IPD setup  |
| Set that doctor's visit fee from today                                    | The line goes                                                        |

Discounts above charges cannot be made any more from the screens (money guards), so that line should stay absent. It
appears only for an account that was already in that state.

## 3. Refund alone limit

| Do                                                              | You should see                                           |
| --------------------------------------------------------------- | -------------------------------------------------------- |
| As the Super Admin, Settings, IPD setup: **Refund alone limit** | An empty box                                             |
| Type 500 and press **Save limit**                               | Saved                                                    |
| As the Admin, open the same page                                | The amount, "Only the Super Admin changes this.", no box |
| Change a nursing fee and press **Save fees** (as the Admin)     | Saved; the limit is still 500                            |

## 4. Refund now (limit 500)

| Do                                                            | You should see                                                                        |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| As the Admin, open a patient file with a cash deposit of 2000 | **Refund now** and **Ask for approval**, and "At most ₹500.00 can be refunded alone." |
| Press **Refund now**, type a reason                           | 500 filled in; after a moment "Goes back as it came in: Cash ₹500.00"                 |
| Type 600                                                      | The amount box is marked; nothing is sent                                             |
| Put 500 back and press **Refund and close**                   | Saved; deposit held 1500; the refund shows **Approved** and **One person**            |
| Look at the file again                                        | No **Refund now**: "The refund alone limit is used up. Ask for approval."             |
| Open **Approvals**                                            | The refund is under "Decided", marked **One person**                                  |
| Open the Activity log                                         | "Deposit refunded by one person, with no second approval", the IP number, no amount   |
| As the receptionist, open the same file                       | No **Refund now**; "Request deposit refund" as before                                 |
| As the Super Admin, open the same file                        | **Refund now** for all that is held: the limit is not theirs                          |
| A deposit paid by UPI: **Refund now**                         | A box asks for the UPI reference before it saves                                      |

Then empty the limit box and save: it shows "No limit" to the Admin.

## 5. Phone and tablet width

The Refund now window, the Actions card of the patient file, the limit box and the dashboard "Waiting for action"
table stay readable, nothing runs off the side.
