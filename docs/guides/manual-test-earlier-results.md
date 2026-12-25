# Manual test: results from before this admission

No migration. Restart the API and the web app. Dev logins: [dev-accounts.md](dev-accounts.md). Use a patient made for
this test. Radiology must be on.

| #   | Sign in as              | Do                                                                                         | You should see                                                                                                     |
| --- | ----------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 1   | Receptionist            | Register a patient and make a paid OPD visit with Dr. Vinayak Hegde                        | A token                                                                                                            |
| 2   | Doctor                  | Start the consultation; order one scan and two lab tests; complete the visit               | Three tests on the visit                                                                                           |
| 3   | Receptionist            | Bill the scan and **one** lab test                                                         | A receipt                                                                                                          |
| 4   | Technician              | Radiology work list: mark the scan done                                                    | Status Done                                                                                                        |
| 5   | Receptionist            | Inpatient: admit the same patient                                                          | The patient file (Reception sees no **Earlier results** tab)                                                       |
| 6   | Nurse                   | Open the patient file, tab **Earlier results**                                             | The billed scan "Report not ready", the billed lab test "Paid. No result is stored here"; no third row, no amounts |
| 7   | Radiologist             | Add a report to the scan                                                                   | Saved                                                                                                              |
| 8   | Nurse                   | Open the tab again, press **Open report**                                                  | The report opens in a new tab; the row shows its date                                                              |
| 9   | Radiologist             | Replace the report                                                                         | Saved                                                                                                              |
| 10  | Doctor                  | Open the tab                                                                               | "Replaced report"; **Open report** shows the new version                                                           |
| 11  | Super Admin             | Settings, Inpatient setup, **Results from before an admission**: type 0, then 400, then 45 | 0 and 400 are refused; 45 is saved and the tab says "last 45 days"                                                 |
| 12  | Admin (one branch only) | Same card                                                                                  | If they do not hold the set-up right in every branch: the number, read only                                        |
| 13  | Super Admin             | Activity log                                                                               | "Saw results from before an admission", "Changed how far back earlier results go"                                  |
| 14  | Any                     | Look at the tab on a phone width, a tablet width and a wide screen                         | Cards on a phone, one row each on a wide screen, nothing cut off                                                   |

The Postman collection `hospigo-ipd-earlier-results` does the API part (environment: `baseUrl`,
`superadminPassword`, `staffPassword`).
