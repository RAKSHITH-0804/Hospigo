# Manual test: inpatient orders (scans and lab tests from the patient file)

On your development data. **Apply the migrations first, then start the API and the web:**

```bash
npm run prisma:migrate -w @hospigo/api
```

Open `http://127.0.0.1:3001`. Passwords: the variables named in [dev-accounts.md](dev-accounts.md). You need OPD,
Inpatient and Radiology on, a priced lab test and a priced scan, and an admitted patient.

A doctor whose role your hospital made earlier does not get the new right by itself: tick the right
on that role (Staff, Roles): "Order investigations and scans for an admitted patient". The nurse already has it.

## 1. Postman

Import `postman/collections/hospigo-ipd-orders.postman_collection.json`, choose "Hospigo Local"
(`superadminPassword`, `staffPassword`) and press **Run collection**. All green. It adds one patient, orders, cancels,
and cancels its admission; every charge it makes is reversed.

## 2. Order (nurse, patient file)

| Do                                                        | You should see                                                  |
| --------------------------------------------------------- | --------------------------------------------------------------- |
| Open an admitted patient                                  | **Order test or scan** under Actions, and an **Orders** tab     |
| Press it, then **Order** with nothing chosen              | "Choose a test or scan."                                        |
| Choose a scan and a lab test, leave the note empty        | The note is asked for; no prices anywhere                       |
| Type a note, **Order**                                    | Both under Orders as **Waiting**; the tile **Pending orders** 2 |
| Order the same lab test again                             | "It is already ordered for this patient." and **Order anyway**  |
| As Super Admin, open **Charges and deposits**             | One line "Test or scan: ..." each, with no Reverse button       |
| Billing tally, **What was done**                          | Only **Visits** and **Procedures**                              |
| Add charge, type a word of the scan's name                | A warning that it is already ordered                            |
| As reception, Investigations, **New scan order** for them | Refused: raise it from the inpatient file                       |

## 3. Scan (technician and radiologist)

| Do                                                   | You should see                                                             |
| ---------------------------------------------------- | -------------------------------------------------------------------------- |
| Radiology, Scan work list                            | The scan with ward and bed ("Waiting for bed, IP ..." if none)             |
| Open it, **Start**, **Mark done**                    | No bill is asked for                                                       |
| Upload or type the report                            | On the file: **Report ready**, **Not opened**, **Open report**             |
| As the ordering doctor, look at the bell             | "Inpatient scan reports", leading to the list of files                     |
| As the nurse, **Open report**                        | The report opens; the dashboard no longer counts it                        |
| Order another scan, as technician press **Not done** | A reason box; after it the scan leaves the list and its charge is reversed |

## 4. Cancel, ask to cancel, and done

Nurses and doctors do not cancel: they ask. Reception (the right to add charges) cancels a waiting order. An Admin
cancels too, and decides the requests.

| Do                                                           | You should see                                                             |
| ------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Nurse: look at a waiting scan and lab test                   | **Ask to cancel** on each, no **Cancel order**                             |
| **Ask to cancel**, send with no reason, then with one        | The reason is asked for; then "... asked to cancel: ..." and no second ask |
| Admin: the bell, and IPD, **Approvals**                      | "Requests to cancel"; a row naming the test or scan and its charge         |
| **Decline** with no note, then with one                      | A note is needed; on the file "... declined to cancel: ..."                |
| Nurse asks again; Admin **Approve**                          | **Cancelled**; one reversal on **Charges and deposits**                    |
| Reception: **Cancel order** on a waiting order, a reason     | **Cancelled** with the name and reason                                     |
| Nurse: **Done**, **Mark done** on a lab test                 | **Done**; reception has no **Cancel order** on it, Admin has               |
| Ask to cancel a scan, then the technician presses **Done**   | The request is closed by itself; "A done scan cannot be cancelled..."      |
| Admin: look at that done scan                                | No **Cancel order**: give a discount instead                               |
| Technician **Start** on a scan with a request; Admin approve | "The scan has already started." The request still waits                    |
| Technician: **Not done** on it, a reason                     | The charge is reversed and the request closed                              |
| Give a discount equal to the charges, then cancel            | "The discounts would be more than the charges."                            |
| Admin: **Cancel admission** with a done free scan            | Refused: a done scan keeps the admission                                   |

## 5. The counter

1. Order a test for a patient in a consultation and leave it unbilled, then admit the patient.
2. Investigations: the panel says the patient is admitted; the pay button waits for **Bill at the counter anyway**.
3. Or, on the file, Orders: **Move to admission**. It leaves Tests to bill and is charged on the admission.
4. Before moving it, try **Order** with the same test: it says it is waiting at an outpatient visit and asks first.
5. Order it anyway, then go back to Investigations: the panel names it as already charged to the admission, and
   billing it also needs **Charge it a second time**.

## 6. Activity log and visits

"Raised an inpatient order", "Asked to cancel an inpatient order", "Request to cancel an inpatient order approved"
(or "declined"), "Cancelled an inpatient order", "Marked a scan not done", "Marked a test done", "Moved a waiting test
to the admission", "Saw inpatient orders", "Opened a report": the IP number, never a test name or amount.
The patient's Visits tab shows "Inpatient order, IP ...".

Check the Order window, the Orders tab and the work list at phone and desktop widths.
