# Manual test: inpatient procedure items (Injection, Dressing, Nebulisation)

On your development data (hospital Nandavana). **Apply the migrations first, then start the API and the web** (the
API will not work against a database that does not have the new item type yet):

```bash
npm run prisma:migrate -w @hospigo/api
```

Open `http://127.0.0.1:3001`. Passwords: the variables named in [dev-accounts.md](dev-accounts.md).

## 1. Postman

Import `postman/collections/hospigo-procedure-items.postman_collection.json`, choose the environment "Hospigo Local"
(`superadminPassword`, `staffPassword`) and press **Run collection**. All green. It adds one `PI-` patient and one
procedure, signs one tally entry and takes it off again, cancels its admission and switches its procedure off. The
outpatient visit and its consultation bill stay. It never moves a lab test (a move cannot be undone).

## 2. The Procedures block (Super Admin Ramesh Kulkarni, Settings, Inpatient setup)

| Do                                                                       | You should see                                                      |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Find the block **Procedures**                                            | "No procedures yet.", **Add procedure** and **Move from lab tests** |
| **Add procedure**, press **Save** with empty boxes                       | Each empty box is marked                                            |
| Code `INJ`, name `Injection IM`, price 150, today, **Save**              | The row, price ₹150.00                                              |
| Add another with the code `inj`                                          | "That code is already used." on the Code box                        |
| **Price** on the row: 180 from a day next week, **Save**                 | Price ₹150.00 and "₹180.00 from ..."; both under **All prices**     |
| **Rename**, then **Switch off** and **Switch on**                        | The new name; an "Inactive" mark while off                          |
| Look for a delete button                                                 | There is none                                                       |
| Narrow the window to a phone width                                       | Each procedure is a card, with no sideways scrolling                |
| Check the Prices screen, Test settings and the doctor's **Order a test** | `Injection IM` is in none of them                                   |

As the Admin of **one** branch only (give a staff member the Admin role for one branch on the Staff screen): the block
shows the list and "Only someone who sets up every branch can change these.", with no Add, Move, Rename or Switch off.

## 3. On the tally

| Do                                                                 | You should see                                                                         |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Open an admitted patient, Billing tally, **What was done**         | Headings **Visits, Procedures, Scans, Lab tests**; a heading with nothing is not there |
| Choose `Injection IM` and an earlier date (the admission allowing) | "Charged at the price of that date."                                                   |
| **Add to tally**, then sign as that doctor                         | Charged; the Charges tab says "Procedure: Injection IM"                                |
| Back in IPD setup                                                  | No **Rename** on that row any more                                                     |

## 4. Not taken without a bill (Receptionist Anitha Gowda)

| Do                                                                      | You should see                                                |
| ----------------------------------------------------------------------- | ------------------------------------------------------------- |
| As a doctor, order **one** test for a patient in consultation           | It appears under Investigations (tests to bill)               |
| As the receptionist, open it and untick the only test                   | A reason box; **Mark as not taken** appears once it is filled |
| Press **Mark as not taken**                                             | "Marked as not taken"; the patient leaves the list; no bill   |
| As the doctor, open the same visit (if still open) and add another test | It saves                                                      |

## 5. Move a lab test (permanent)

**A move cannot be undone:** choose a test you do not need as a lab test (or run `npm run dev:reset` afterwards).

| Do                                                          | You should see                                                                                  |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Order that test for one patient and leave it unbilled       | It waits under Investigations                                                                   |
| IPD setup, **Move from lab tests**, choose it, **Continue** | A window naming the test, "This cannot be undone.", "1 outpatient order is waiting", button off |
| Bill it (or mark it not taken), then choose it again        | The button **Move to procedures** works                                                         |
| Press it                                                    | "... is now a procedure.", listed with the same code and price                                  |
| Doctor: **Order a test**, type its name                     | Not offered                                                                                     |
| Collection report: the test filter                          | Still lists it if it was ever billed                                                            |

## 6. Activity log

"Procedure added", "Procedure price changed", "Procedure changed", "Lab test moved to procedures" and "Tests marked
not taken", with the item code where there is one, and no amount and no name.
