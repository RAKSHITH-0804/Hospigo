# Manual test: UI redesign

Check out `ui/6-regression` (it holds all stages). Start the API and the web app from the repo root in two
terminals, open `http://127.0.0.1:3001`, and sign in with the accounts in `dev-accounts.md`. No migration is
needed.

Note what fails with the screen, the width, the theme and what you saw.

## 1. Theme and shell (sign in as Super Admin)

| Do this                                        | You should see                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------- |
| Click the moon at the top right                | Every part turns dark, the sidebar stays navy, all text is readable   |
| Reload the page                                | Still dark, with no white flash                                       |
| Click the sun, then open a second tab          | Both tabs are light                                                   |
| Click the collapse button in the sidebar       | Only icons remain; hovering one shows its name                        |
| Narrow the window to phone width               | A menu button opens the sidebar as a drawer; nothing scrolls sideways |
| Click your name, top right                     | A small menu under it: My profile and Sign out                        |
| Press Ctrl+K and type a patient's name         | Pages and patients grouped; arrows move, Enter opens, Escape closes   |
| Sign in as Reception and search for "Settings" | No settings result                                                    |

On a phone also check: the top bar shows hospital and branch on one line, the breadcrumb ends with the page
you are on, and no phone number or UHID is broken over two lines.

## 2. Dashboard, patients, OPD

| Do this                                            | You should see                                            |
| -------------------------------------------------- | --------------------------------------------------------- |
| Dashboard: click All my branches                   | The numbers change (before, they did not)                 |
| Patients: narrow the window to phone width         | Each patient is a labelled block with every value         |
| Register a patient, then New visit                 | Doctors available today are bold, others dimmed           |
| As Doctor, open the consultation                   | Patient band, vitals, notes, prescription, save buttons   |
| Choose pen writing, draw, press the browser's Back | A question before the writing is thrown away              |
| Draw, then reload                                  | The browser asks before leaving                           |
| Write more than 30 lines, save, print the report   | All lines print, over several pages, signature at the end |
| Print preview on A5 with 10, 30 and 100 lines      | No line cut at a page edge                                |

## 3. IPD and Billing

| Do this                                                | You should see                                           |
| ------------------------------------------------------ | -------------------------------------------------------- |
| Open each IPD tab at phone and laptop width            | No sideways scroll, no blank space far below the page    |
| On an admission with a deposit: Print money statement  | Every deposit and refund with totals equal to the screen |
| Billing: collection report at laptop width and printed | Tables stay tables; money never breaks in the middle     |
| As Reception, then a Doctor, open IPD                  | What their role allows, the same as before this change   |

## 4. Pharmacy, Radiology, Investigations

| Do this                                         | You should see                                          |
| ----------------------------------------------- | ------------------------------------------------------- |
| Counter: add a medicine, take payment           | Same totals and steps as before                         |
| Open a bill on a phone                          | Every column as labelled lines, GST and Amount included |
| Open a prescription and print it                | Correct paper layout                                    |
| Radiology: upload a report file                 | A styled choose-file button; a long file name wraps     |
| Upload a new version, then look as the Doctor   | The count and link show only the latest version         |
| Investigations: switch Receipts and Scan status | The tabs stay under the heading                         |

## 5. Settings, profile, administration, HQ, portal

| Do this                                        | You should see                                              |
| ---------------------------------------------- | ----------------------------------------------------------- |
| Click Settings                                 | Category cards; only pages you are allowed to open          |
| Open a page, switch category, then press Back  | Breadcrumb and local list; Back reaches the hub             |
| Change and save one setting in each category   | Saved as before                                             |
| My profile as a Doctor                         | One page: identity, details, security, print details, leave |
| Change email, then password                    | The same verification steps as before                       |
| Administration: staff, roles, doctors          | Dense rows on a wide screen, cards on a narrow one          |
| HQ: onboard a test hospital to the last step   | The one-time password screen works                          |
| HQ: open My profile                            | The sidebar does not highlight Hospitals                    |
| Patient portal: sign in with the one-time code | The home page in the new design (not checked in the run)    |

## 6. Hardware (not tested at all)

| Do this                                              | You should see                                         |
| ---------------------------------------------------- | ------------------------------------------------------ |
| iPad with Apple Pencil: write with your palm resting | Ink follows the pencil; the page does not scroll       |
| Android tablet with stylus: write, rotate the tablet | Writing stays in place                                 |
| Print a receipt, prescription and label on a printer | Correct size, black on white, even from the dark theme |
| Safari and Firefox: repeat section 1                 | The same result                                        |
