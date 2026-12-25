# Manual test: back-dating days, the long wait, and the pharmacy day

No migration. Restart the API and the web app. Dev logins: [dev-accounts.md](dev-accounts.md).

| #   | Sign in as   | Do                                                                                              | You should see                                                              |
| --- | ------------ | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | Super Admin  | Settings, Inpatient setup, **Back-dating an admission**: type 0, then 91, then 5                | 0 and 91 are refused; 5 is saved                                            |
| 2   | Receptionist | Inpatient, admit a test patient with a date 10 days ago                                         | Under the date: "That date is more than 5 days ago."                        |
| 3   | Receptionist | Change the date to 2 days ago and admit (note the time of day)                                  | Admitted                                                                    |
| 3a  | Super Admin  | Open that admission, **Correct admission time**, type 5 days ago, one hour before step 3's time | "That is more than 5 days (of 24 hours) before this admission was entered." |
| 3b  | Super Admin  | The same window, type 5 days ago, one hour after step 3's time                                  | Saved                                                                       |
| 4   | Super Admin  | Put the card back to 30                                                                         | Saved                                                                       |
| 5   | Super Admin  | Settings, OPD rules, **A wait is long after (minutes)**: type 4, then 5, Save                   | 4 is refused; 5 is saved                                                    |
| 5a  | Branch Admin | Settings, OPD rules, in a hospital with two or more branches                                    | The long wait is read only; the other rules still save                      |
| 6   | Receptionist | Make a paid OPD visit and wait six minutes                                                      | Queue: the patient is waiting                                               |
| 7   | Super Admin  | Dashboard                                                                                       | "1 patients waiting more than 5 minutes" (more if others wait). Put back 30 |
| 8   | Pharmacist   | Pharmacy, Stock, Receive goods                                                                  | "Received on" is today in India; a later day cannot be chosen               |
| 9   | Super Admin  | Pharmacy, Settings, help of the bill profile                                                    | The example names no pharmacy and no town                                   |
| 10  | Super Admin  | Activity log                                                                                    | "Changed how far back an admission may be dated"                            |

The Postman collection `hospigo-hospital-numbers` does the API part (environment: `baseUrl`, `superadminPassword`,
`staffPassword`).
