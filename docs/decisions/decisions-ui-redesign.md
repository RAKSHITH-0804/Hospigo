# Decisions: UI redesign (26 to 27 Dec 2026)

Taken during the unattended run. Each can be changed; the reason is given.

| Decision                                                                     | Reason                                                        |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------- |
| One token file (`tokens.css`, oklch); one screen-only dark block             | Components carry no colours; paper always prints light        |
| Input border and amber ink darker than the reference; no teal                | Contrast, and the existing palette tests                      |
| Theme kept in `localStorage`, set before first paint                         | Not sensitive; no server read                                 |
| Search asks only existing endpoints, with the person's permission and module | No new API; no list that writes an audit line on each read    |
| Settings is a hub; the sidebar has no settings mode                          | Approved design                                               |
| Back from one settings page to another goes to the hub                       | Approved design; other pages keep the app-wide history rule   |
| Tables stack into labelled rows; nothing is hidden on phones                 | No sideways scrolling, no lost data                           |
| Collection report is one column on a laptop                                  | Two columns cut the Net column off                            |
| Procedure code not made editable                                             | Needs an API change, which the run did not allow              |
| No permission changed for Admin against Super Admin                          | Real permission gates only; the differences are in the report |
| The progress rail and queue panel of the reference were not added            | The app has no such data blocks                               |

## Fidelity pass (29 Dec 2026)

- The HQ home heading is "Hospitals" and branches are a table by default, as the reference.
- Required marks on IPD money dialogs are display only.
- The pen pad stays white in dark mode; print templates and paper sizes are unchanged.
- The full list is in the fidelity report.
