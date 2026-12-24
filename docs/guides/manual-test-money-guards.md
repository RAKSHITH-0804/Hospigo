# Manual test: money guards

On your development data (hospital Nandavana). First apply the migrations, then start the API and the web:
`npm run prisma:migrate -w @hospigo/api`. Open `http://127.0.0.1:3001`. Passwords: the variables named in
[dev-accounts.md](dev-accounts.md).

## 1. Postman (the refusals)

Import `postman/collections/hospigo-money-guards.postman_collection.json`, choose the environment "Hospigo Local"
(`superadminPassword`, `staffPassword`) and press **Run collection**. All green. It adds its own `MT-` rooms and
patients, cancels the admissions and switches its rooms off.

## 2. A bed another patient had (as the Super Admin)

Use two male patients and one free bed.

| Do                                                               | You should see                                                 |
| ---------------------------------------------------------------- | -------------------------------------------------------------- |
| Admit patient 1 into bed X, admitted two days ago                | Admitted                                                       |
| On his file, **Transfer** to another bed, dated yesterday, 10:00 | Moved                                                          |
| Bed board: mark bed X cleaned. Admit patient 2 into bed X, now   | Admitted                                                       |
| On patient 2's file, **Correct admission time** to two days ago  | "That bed was not free at that date and time." Nothing changes |
| Correct it to yesterday 10:00                                    | Saved; **Bed history** starts at yesterday 10:00               |
| Look at **Activity** and "First recorded as" on the same page    | Both still show the time first recorded                        |
| Tabs **Charges** (Room history) and **Billing tally**            | Both show yesterday; "Admitted to" sits under yesterday's date |
| Press **Transfer** on patient 2 (and close it again)             | "since" still shows the date the bed was really given (today)  |

## 3. Discounts stay covered (as the Super Admin)

| Do                                                                                 | You should see                                                |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Admit a patient into a dearer room, admitted three days ago; **Charges**, add days | Three days of charges                                         |
| Give a discount equal to all the charges                                           | Saved; balance 0                                              |
| **Correct admission time** to yesterday                                            | "The discounts would be more than the charges." Nothing moved |
| **Transfer** to a cheaper room, dated three days ago at the admission time         | The same words; still in the dearer room                      |
| Take the discount back, then correct the time to yesterday                         | Saved; only one day is charged                                |

## 4. On a phone-wide and a tablet-wide window

Open the file of patient 2: the header, bed history and the message boxes stay readable, nothing runs off the side.

## 5. The database rules

These have no screen. `function-safety-db.spec.ts`, `ipd-money-db.spec.ts`, `ipd-refund-rules-db.spec.ts` and `ipd-tally.endpoints.spec.ts` are
their proof (`npm test -w @hospigo/api`).
