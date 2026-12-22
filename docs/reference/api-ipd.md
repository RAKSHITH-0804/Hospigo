# Inpatient (IPD) API

All under `/ipd`, hospital token, module IPD on for the active branch. Money is integer paise. Errors: `IPD_INVALID` {field, reason}, `IPD_CONFLICT` {reason}, `IPD_NOT_FOUND`.

## Setup and bed board

| Method and path                   | Permission        | What                                                        |
| --------------------------------- | ----------------- | ----------------------------------------------------------- |
| GET `/ipd/bed-board`              | `ipd.board.read`  | Wards in use with their beds                                |
| GET `/ipd/setup`                  | `ipd.setup.write` | Categories with rate history, wards, beds, amounts          |
| POST `/ipd/categories`            | `ipd.setup.write` | `{name, ratePaise}`                                         |
| PUT `/ipd/categories/:id`         | `ipd.setup.write` | `{name?, active?}`                                          |
| POST `/ipd/categories/:id/rates`  | `ipd.setup.write` | `{ratePaise, effectiveFrom}` (today or later)               |
| POST `/ipd/categories/:id/remove` | `ipd.setup.write` | No ward, never a patient                                    |
| POST `/ipd/wards`                 | `ipd.setup.write` | `{name, categoryId, gender, beds}`                          |
| POST `/ipd/wards/bulk`            | `ipd.setup.write` | `{prefix, from, to, categoryId, gender, beds}`; all or none |
| PUT `/ipd/wards/:id`              | `ipd.setup.write` | `{name?, categoryId?, gender?, active?}`                    |
| POST `/ipd/wards/:id/remove`      | `ipd.setup.write` | Never a patient                                             |
| POST `/ipd/wards/:id/beds`        | `ipd.setup.write` | `{count}`                                                   |
| PUT `/ipd/beds/:id`               | `ipd.setup.write` | `{active}`                                                  |
| POST `/ipd/beds/:id/remove`       | `ipd.setup.write` | Never a patient, not the last bed                           |
| PUT `/ipd/settings`               | `ipd.setup.write` | The five amounts                                            |

Tables: `ipd_room_categories`, `ipd_room_rates`, `ipd_wards`, `ipd_beds`, `ipd_settings` (forced RLS; no DELETE grant; no grant for HQ or patient logins). Postman: `postman/collections/hospigo-ipd-setup.postman_collection.json` (environment: `baseUrl`, `superadminPassword`, `staffPassword`).
