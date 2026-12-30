# Manual test: UI redesign and fidelity pass

Check out `ui/7-fidelity`. No migration is needed. Start the two servers from the repo root, each in its own
terminal (`npm run dev -w @hospigo/api`, `npm run dev -w @hospigo/web`), open `http://127.0.0.1:3001` and sign
in with the accounts in `dev-accounts.md` (access code `nandavana-hubballi` unless said).

Do each section twice where you can: at laptop width and at phone width (browser device toolbar, 390), and
switch the theme with the sun and moon at the top right. Nothing should scroll sideways on any screen, and no
value should be missing on a phone. Note what fails with the screen, width, theme and what you saw.

## 1. Theme and shell (Super Admin)

| Click                              | You should see                                      |
| ---------------------------------- | --------------------------------------------------- |
| The moon, then reload              | Dark everywhere, sidebar navy, no white flash       |
| Sidebar collapse button            | Icons only; hovering one shows its name             |
| Phone width, the menu button       | The sidebar opens as a drawer                       |
| Your name, top right               | A small menu: My profile, Sign out                  |
| Ctrl+K, type a patient name, Enter | Pages and patients grouped; Enter opens the patient |
| Back arrow in the top bar          | The previous page; button is easy to tap on a phone |
| Dashboard, All my branches         | The numbers change                                  |

## 2. IPD (Super Admin, then Nurse `mercy.thomas`)

| Click                                                   | You should see                                                      |
| ------------------------------------------------------- | ------------------------------------------------------------------- |
| IPD: dashboard, bed board, admissions, approvals, tally | Page header with icon, cards and tables; the same numbers as before |
| New admission: find a patient, choose a bed, save       | The patient file opens; a deposit entered there prints its receipt  |
| Patient file: each tab                                  | Tabs fit; on a phone they scroll inside their own strip             |
| Money tab: Add charge                                   | What for, Quantity and Price are marked required (`*`)              |
| Add charge with nothing filled, submit                  | The same messages under the fields as before                        |
| Give discount, Take a deposit, Refund                   | Required fields marked; the refund rules behave as before           |
| Orders and Earlier results tabs                         | Lists as before; a scan report opens                                |
| As Nurse: open IPD                                      | Only what the role allowed before                                   |

## 3. Pharmacy (PharmacyAdmin `mahesh.shetty`, then Pharmacist `lakshmi.prabhu`)

| Click                                              | You should see                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------ |
| New sale, add two medicines                        | Total units and Subtotal; the money column on the right on a wide screen |
| Choose Cash, type 500 in Cash received             | "Change to give" is visible above the Clear and Make bill buttons        |
| Press Clear (or New sale) with items in the basket | A question before anything is thrown away                                |
| Press Fill cash                                    | The full amount goes into the cash box                                   |
| Make bill                                          | The bill dialog; Print works as before                                   |
| Returns: find a bill, return one strip, refund     | The same steps; a receipt at the end                                     |
| Sales, customers, purchases, stock, reports        | Tables on a laptop, labelled blocks on a phone                           |
| As Pharmacist: stock                               | No cost prices and no Receive goods                                      |

## 4. Radiology, investigations, OPD, patients, billing

| Click                                                    | You should see                                                 |
| -------------------------------------------------------- | -------------------------------------------------------------- |
| Radiologist `anand.joshi`: worklist, upload a report     | Styled file button; long names wrap                            |
| Reception: Investigations, make a bill with a scan       | The receipt carries "No refund once the scan is done."         |
| OPD queue: tabs, New visit, Report review                | The queue as before; the review window finds a ready report    |
| Doctor `vinayak.hegde`: open a consultation, pen writing | White writing pad in both themes; a question before losing ink |
| Patients: register, open the record                      | Banner, tabs, history                                          |
| Billing: collection report, then print preview           | Totals equal the screen; money never breaks in the middle      |

Scan receipt: print a bill with a scan. "No refund once the scan is done." must sit under "Paid" (under
"Payment" on a refunded bill), clear of "Total". A bill with more than three items still runs into "Total".

## 5. Settings and administration (Super Admin)

| Click                                                      | You should see                                          |
| ---------------------------------------------------------- | ------------------------------------------------------- |
| Settings                                                   | Category cards; side list on a wide screen              |
| Open each page once                                        | One heading, one set of buttons, no repeated card title |
| Patient numbers on a phone                                 | The up, down and remove buttons sit side by side        |
| Save one setting in each category                          | Saved as before                                         |
| Print library: open a paper preview                        | The whole sheet, scaled to the screen                   |
| Imports, Doctors list, Availability, Leave requests        | The same actions as before                              |
| Administration: Staff, Roles, Doctors; open the Print menu | Menu stays open on a phone; dense rows on a wide screen |

## 6. HQ, sign-in, portal, profile

| Click                                                   | You should see                                                   |
| ------------------------------------------------------- | ---------------------------------------------------------------- |
| HQ sign in: hospitals, one hospital, each tab           | Header, tabs, tables; Cards and Table switch works               |
| A hospital, Branches, Edit                              | Name and Access code one under the other, both full width        |
| Onboard a test hospital to the last step                | The one-time password screen                                     |
| Sign out: sign-in, forgot password, activate, not-found | Centred card, both themes                                        |
| Patient portal: sign in with the one-time code          | The portal home (the code step was only seen on a laptop, light) |
| My profile as a Doctor: photo, email, password, leave   | Crop window for the photo; the same verification steps as before |

## 7. Prints and hardware (not tested in the run)

| Do                                                   | You should see                                |
| ---------------------------------------------------- | --------------------------------------------- |
| Print a receipt, prescription and label on a printer | Same paper size as before, black on white     |
| Print from the dark theme                            | Still black on white                          |
| iPad with Apple Pencil, Android tablet with stylus   | Ink follows the pen; the page does not scroll |
| Safari and Firefox: section 1                        | The same result                               |

## 8. Fixes of 29 Dec 2026

| Click                                                    | You should see                                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Sign-in page, narrow and wide                            | Access code and Email side by side where there is room; Password takes the whole row  |
| IPD dashboard: hover, tap or Tab to a bar of the chart   | Its day and count; every bar has its value above and its day under it                 |
| IPD dashboard with beds set up                           | Occupancy as a compact table with bars; the two cards of a row are one height         |
| Billing tally, "What was done", pick a priced procedure  | The name and the whole price                                                          |
| Settings, Upload lists (and a scan report upload)        | "Choose file" box as tall as the List field; a long file name wraps                   |
| Administration, Roles, Add role                          | Sections with "x of y ticked", Select all, Clear, search; one scroll; total at bottom |
| Roles table, a role somebody holds                       | Deactivate is there but off, with how many people hold the role                       |
| Settings, Clinical, Tests; Billing, Prices; Scans screen | The new wording that says which screen changes what                                   |
