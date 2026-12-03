# Pharmacy API reference

All routes need a hospital token and the `PHARMACY` module switched on for the branch. Errors carry a stable `code` (and `field`, `reason`); the web maps them to words. Source: `apps/api/src/modules/pharmacy-stock/`.

| Route                                            | Permission               | What it does                                                                                   |
| ------------------------------------------------ | ------------------------ | ---------------------------------------------------------------------------------------------- |
| `GET /pharmacy/health`                           | `pharmacy.stock.read`    | Proves the module switch and the permission (P1-0)                                             |
| `GET /pharmacy/medicines`                        | `pharmacy.masters.read`  | The medicines (below), with `units`, `schedules` and `branches`                                |
| `GET /pharmacy/medicines/export`                 | `pharmacy.masters.read`  | The whole list as xlsx, same columns as the upload                                             |
| `GET /pharmacy/medicines/:id`                    | `pharmacy.masters.read`  | One medicine                                                                                   |
| `POST /pharmacy/medicines`                       | `pharmacy.masters.write` | Add (201); the code is chosen now and never changes                                            |
| `PUT /pharmacy/medicines/:id`                    | `pharmacy.masters.write` | Change fields or switch on or off (never deleted)                                              |
| `PUT /pharmacy/medicines/:id/branches/:branchId` | `pharmacy.masters.write` | Body `{ "enabled": true or false }`: switch for one branch (only a branch the caller works in) |

## Medicine

`id`, `code`, `name`, `composition`, `form`, `active`, `strength`, `unit` (a code from `units`), `packSize` (whole number from 1), `manufacturer`, `schedule` (NONE, H, H1, NARCOTIC; a label only), `hsnCode` (optional text), `reorderLevel` (whole number from 0, hospital-wide), `disabledBranchIds` (branches where it is switched off; no entry = on everywhere).

## List query

`q` (name or code), `active` (`true` or `false`), `schedule`, `branchEnabled` (`yes` or `no`) with `branchId`, `page`, `pageSize` (at most 100). Answer: `items`, `total`, `page`, `pageSize`, `units`, `schedules`, `branches` (`id`, `code`, `name`, `canEdit`).

## Errors

| Status | `code`               | `reason` examples                                                                                                                                                                                                                     |
| ------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `PHARMACY_INVALID`   | `CODE_REQUIRED`, `CODE_INVALID`, `CODE_CANNOT_CHANGE`, `NAME_REQUIRED`, `UNIT_INVALID`, `SCHEDULE_INVALID`, `NUMBER_INVALID`, `OUT_OF_RANGE`, `TOO_LONG`, `FIELD_UNKNOWN`, `NOTHING_TO_CHANGE`, `BRANCH_NOT_FOUND`, `ENABLED_INVALID` |
| 403    | `PHARMACY_FORBIDDEN` | `BRANCH_NOT_ALLOWED` (switching a branch the caller does not work in)                                                                                                                                                                 |
| 404    | `PHARMACY_NOT_FOUND` | unknown id, or an id of another hospital                                                                                                                                                                                              |
| 409    | `PHARMACY_CONFLICT`  | `CODE_USED`                                                                                                                                                                                                                           |

## Excel upload of medicines

Uses the shared `/imports` routes (type `MEDICINES`). The routes accept `opd.masters.write` OR `pharmacy.masters.write`; a person with only the pharmacy permission may use the MEDICINES list and nothing else. Columns: Code, Name, Composition, Form, Active, then optional Strength, Unit, Pack size, Manufacturer, Schedule, HSN code, Reorder level. A blank cell on an existing medicine leaves that new detail unchanged. Rejected rows become exceptions with a `field` and a `reason` (`UNIT_INVALID`, `PACK_SIZE_INVALID`, `SCHEDULE_INVALID`, `REORDER_LEVEL_INVALID`, `TOO_LONG`, `FORMULA_NOT_ALLOWED`, ...).

## Suppliers (P1-2)

| Route                            | Permission               | What it does                                                                             |
| -------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------- |
| `GET /pharmacy/suppliers`        | `pharmacy.masters.read`  | The suppliers (search `q` by name, code or contact person; `active`; `page`, `pageSize`) |
| `GET /pharmacy/suppliers/export` | `pharmacy.masters.read`  | The whole list as xlsx, same columns as the upload                                       |
| `GET /pharmacy/suppliers/:id`    | `pharmacy.masters.read`  | One supplier                                                                             |
| `POST /pharmacy/suppliers`       | `pharmacy.masters.write` | Add (201); the code is chosen now and never changes                                      |
| `PUT /pharmacy/suppliers/:id`    | `pharmacy.masters.write` | Change fields (`null` clears an optional one) or switch on or off; never deleted         |

Supplier: `id`, `code`, `name`, `contactPerson`, `phone`, `email`, `address`, `gstin` (free text, no format check), `drugLicenceNo` (free text), `active`. Errors are the same `PHARMACY_INVALID` (extra reasons `PHONE_INVALID`, `EMAIL_INVALID`), `PHARMACY_NOT_FOUND` and `PHARMACY_CONFLICT` (`CODE_USED`) as for medicines.

Excel: import type `SUPPLIERS` through the shared `/imports` routes (columns Code, Name, then optional Contact person, Phone, Email, Address, GSTIN, Drug licence no, Active; a blank cell on an existing supplier leaves it as it is). Only `pharmacy.masters.write` may use it: `opd.masters.write` does not open this list. The `SUPPLIERS` row of the import type catalog comes from the reference seed.
