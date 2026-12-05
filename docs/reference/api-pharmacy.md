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

`id`, `code`, `name`, `composition`, `form`, `active`, `strength`, `unit` (a code from `units`), `unitsPerPack` (units in one pack, whole number from 1; was `packSize`), `packsPerBox` (optional, from 1), `packUnit` (optional, a code from `packUnits`: the name of the pack), `canBeSoldLoose` (a pack of several units only), `manufacturer`, `schedule` (NONE, H, H1, NARCOTIC; a label only), `hsnCode` (optional text), `reorderLevel` (whole number from 0, hospital-wide), `disabledBranchIds` (branches where it is switched off; no entry = on everywhere).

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

Uses the shared `/imports` routes (type `MEDICINES`). The routes accept `opd.masters.write` OR `pharmacy.masters.write`; a person with only the pharmacy permission may use the MEDICINES list and nothing else. Columns: Code, Name, Composition, Form, Active, then optional Strength, Unit, Units per pack (the heading Pack size still works), Manufacturer, Schedule, HSN code, Reorder level, Packs per box, Pack unit, Sold loose. A blank cell on an existing medicine leaves that new detail unchanged. Rejected rows become exceptions with a `field` and a `reason` (`UNIT_INVALID`, `PACK_SIZE_INVALID`, `SCHEDULE_INVALID`, `REORDER_LEVEL_INVALID`, `TOO_LONG`, `FORMULA_NOT_ALLOWED`, ...).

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

## Pack structure (P1-1b)

A medicine has up to three levels: the **unit** (`unit`: tablet, ml ...), the **pack** (`unitsPerPack` units, named by `packUnit`) and an optional **box** (`packsPerBox` packs). Stock is always kept in the smallest unit; entry as box or pack is converted on the server (`units = entered x packsPerBox x unitsPerPack` for a box, `x unitsPerPack` for a pack). `canBeSoldLoose` is only a flag for now (selling comes later); it is true by default for a new medicine whose pack holds more than one unit, and a pack of one unit can never be sold loose. A refused structure change is 409 `PACK_STRUCTURE_LOCKED` (wired when the stock tables exist). Extra refusals: `LOOSE_NEEDS_MANY_UNITS`, `PACK_UNIT_INVALID`, `LOOSE_INVALID`.

## Stock engine (P1-3)

The engine (`apps/api/src/modules/pharmacy-stock/engine/`) is a service the later routes (P1-4a), selling and Stores call inside a tenant transaction. Methods: `receive`, `receiveGoods`, `issue` (first expiry first), `issueFromBatch`, `writeOff`, `restore`, `adjust`, `onHand`, `reconcile`. Every write takes an idempotency key. Refusals are `StockEngineError` with a code and the field at fault; the HTTP layer (P1-4a) maps them. A change to a medicine's `unit`, `unitsPerPack` or `packsPerBox` after it has any stock batch is now `409 PACK_STRUCTURE_LOCKED` on `PUT /pharmacy/medicines/:id`, and an exception row (`PACK_STRUCTURE_LOCKED`) in the Excel upload.

## Stock routes (P1-4a)

All under `/pharmacy/stock`. Writes take an `Idempotency-Key` header (or the body field `idempotencyKey`); no key is a 400 `KEY_REQUIRED`. Bodies are strict (unknown fields are refused). Details and reasons: `docs/decisions/decisions-p1-4a.md`.

| Route                                     | Permission                | What it does                                                                               |
| ----------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------ |
| `GET /pharmacy/stock/settings`            | `pharmacy.stock.read`     | `expiringSoonDays` (default 90), `defaultDays`, `minDays`, `maxDays`                       |
| `PUT /pharmacy/stock/settings`            | `pharmacy.settings.write` | Body `{ "expiringSoonDays": 1 to 730 }`                                                    |
| `GET /pharmacy/stock/overview`            | `pharmacy.stock.read`     | One row per medicine; `q`, `filter` (all, low, expiring, expired, out), `page`, `pageSize` |
| `GET /pharmacy/stock/batches`             | `pharmacy.stock.read`     | `q`, `medicineId`, `filter` (available, expiring, expired, empty, all), `page`, `pageSize` |
| `GET /pharmacy/stock/batches/:id`         | `pharmacy.stock.read`     | One batch with `movements` (newest 100)                                                    |
| `POST /pharmacy/stock/batches/:id/adjust` | `pharmacy.stock.adjust`   | Body `{ "delta": whole number not 0, "reason": text }`                                     |
| `POST /pharmacy/stock/receipts/preview`   | `pharmacy.stock.receive`  | Body `{ "lines": [...] }`; the arithmetic, nothing saved                                   |
| `POST /pharmacy/stock/receipts`           | `pharmacy.stock.receive`  | Body `{ supplierId, supplierInvoiceNo, receivedDate, note?, lines }` (201)                 |
| `GET /pharmacy/stock/receipts`            | `pharmacy.stock.receive`  | `q` (invoice number), `supplierId`, `page`, `pageSize`                                     |
| `GET /pharmacy/stock/receipts/:id`        | `pharmacy.stock.receive`  | One receipt with its lines                                                                 |

A receipt line: `medicineId`, `batchNumber`, `expiry` (`MM/YYYY`, `YYYY-MM` or `YYYY-MM-DD`), `enteredUnit` (`BOX`, `PACK`, `UNIT`), `enteredQuantity`, `freeQuantity` (optional), `enteredPricePaise` (per entered unit), `mrpPerPackPaise`. Every quantity is also returned with `breakdown` `{ boxes, packs, units }`. Cost fields (`costPerPackPaise`) are left out unless the caller holds `pharmacy.stock.receive`. Errors: 400 `PHARMACY_INVALID` (`field`, `reason`), 409 `PHARMACY_CONFLICT` (`reason`, optional `field`, `details`), 404 `PHARMACY_NOT_FOUND`.

## Opening stock import (P1c(b))

All under `/pharmacy/stock/opening-imports`. The branch is the token's branch; an import of another branch or hospital is a 404. Preparing needs `pharmacy.stock.receive`, approving and undoing need `pharmacy.stock.adjust`. Needs the Pharmacy module on.

| Route                                               | Permission               | What it does                                                                                                                                         |
| --------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET .../template`                                  | `pharmacy.stock.receive` | The Excel template (columns: Medicine code, Batch number, Expiry date, Quantity, Unit, Cost price per unit (Rs), MRP per pack (Rs)).                 |
| `POST ...` (multipart `file`)                       | `pharmacy.stock.receive` | Reads the file and stores the preview (nothing is posted). 400 `file` with reason NOT_XLSX, TOO_BIG, TOO_MANY_ROWS, MISSING_COLUMNS, NO_ROWS.        |
| `GET ...` (`page`)                                  | `pharmacy.stock.receive` | The imports of this branch, newest first.                                                                                                            |
| `GET .../:id` (`filter=errors`, `page`, `pageSize`) | `pharmacy.stock.receive` | One import: status, counts, `postedForPeriod`, rows with `errorCode` and `errorField`.                                                               |
| `GET .../:id/errors`                                | `pharmacy.stock.receive` | Only the rows with a problem, as an Excel file.                                                                                                      |
| `POST .../:id/approve`                              | `pharmacy.stock.adjust`  | Posts the stock through the engine (PURCHASE, reference OPENING_IMPORT). 409: HAS_ERRORS, ALREADY_POSTED_FOR_PERIOD, ALREADY_UNDONE. Safe to repeat. |
| `POST .../:id/undo`                                 | `pharmacy.stock.adjust`  | Undoes the whole import (ADJUSTMENT, reference OPENING_IMPORT_UNDO). 409 STOCK_ALREADY_MOVED when any of the stock moved; nothing changes.           |

Row reasons: CODE_REQUIRED, MEDICINE_NOT_FOUND, MEDICINE_INACTIVE, MEDICINE_OFF_FOR_BRANCH, BATCH_NUMBER_INVALID, EXPIRY_INVALID, EXPIRED, QUANTITY_INVALID, UNIT_INVALID, ENTRY_UNIT_NOT_AVAILABLE, COST_INVALID, MRP_INVALID, LINE_TOO_LARGE, DUPLICATE_BATCH_IN_FILE, EXPIRY_MISMATCH, MRP_MISMATCH, PACK_STRUCTURE_CHANGED, FORMULA_NOT_ALLOWED.

## Prescription inbox (P2a(a))

All under `/pharmacy/prescriptions`; hospital, branch and user come from the token. Reads OPD prescriptions (completed consultations of this branch) and never writes an OPD table. A prescription of another branch or hospital, a draft or an unknown id is a 404.

| Route                                                              | Permission                                                  | What it does                                                                                                                                                                     |
| ------------------------------------------------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /pharmacy/prescriptions` (`q`, `filter=open                   | all`, `page`, `pageSize`)                                   | `pharmacy.inbox.read`                                                                                                                                                            | Cards: status, `expiresInDays` (0 = today, 1 = tomorrow, negative = expired), line and pending counts, token, doctor, patient with a **masked** phone. `q` searches name, UHID, phone digits (3 or more) and today's token (T12 or 12); `%`, `_` and `\` are removed first. |
| `GET /pharmacy/prescriptions/:id`                                  | `pharmacy.inbox.read`                                       | One prescription with its lines and the full phone. Writes one row to the view log.                                                                                              |
| `PUT /pharmacy/prescriptions/lines/:itemId/state` body `{ state }` | `pharmacy.dispense.write` or `pharmacy.prescriptions.print` | `NOT_TAKEN`, `BOUGHT_OUTSIDE` or `PENDING`. 400 STATE_INVALID for anything else (Given and Partly given come with dispensing). 409 PRESCRIPTION_EXPIRED, 409 LINE_ALREADY_GIVEN. |
| `GET /pharmacy/prescriptions/view-log` (`page`)                    | `pharmacy.settings.write`                                   | Who opened or printed which prescription, newest first, this branch.                                                                                                             |

Line states: Pending, Given, Partly given, Not taken, Bought outside, Expired (never stored; a Pending line of an expired prescription). Prescription states: Open, Partly dispensed, Completed, Expired. The validity (`prescriptionValidDays`, 1 to 30, default 3) is read and set with `GET` and `PUT /pharmacy/stock/settings` (`pharmacy.settings.write`).

## Prescription printing (P2a(b))

| Route                                        | Permission                     | What it does                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /pharmacy/prescriptions/:id/print-data` | `pharmacy.prescriptions.print` | What the copy needs: patient (name, UHID, gender, age; no phone), doctor details as they were when the note was completed (print name, department, qualifications, speciality, registration number, signature image id), visit date, token, `amended`, and the medicines with their pharmacy state. Writes one `PRINT` row to the view log. 404 for another branch, another hospital, a draft or an unknown id. |

The list and open routes (`GET /pharmacy/prescriptions`, `GET /pharmacy/prescriptions/:id`) accept `pharmacy.inbox.read` OR `pharmacy.prescriptions.print`.

## Branch transfers (P1c(a)) and notices

All routes need `pharmacy.stock.adjust` with the Pharmacy module on. Hospital, branch and user come from the token. A transfer is visible to the branch that sent it and the branch it goes to, to nobody else (404).

| Route                                                                                        | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /pharmacy/transfers/branches`                                                           | The other active branches of this hospital that run the Pharmacy.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `GET /pharmacy/transfers` (`box=out                                                          | in                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | all`, `status`, `page`)                                               | Transfers this branch sent, is to receive, or both; with status, branches, units sent and received.                                                                                                                                                                                                                                                            |
| `POST /pharmacy/transfers` body `{ toBranchId, note?, lines: [{ medicineId, enteredUnit: BOX | PACK                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | UNIT, enteredQuantity }], idempotencyKey? }`+`Idempotency-Key` header | Sends stock. The sender is charged at once (TRANSFER_OUT, earliest expiry first, expired batches skipped), one transfer line per batch, status `IN_TRANSIT`. 409 INSUFFICIENT_STOCK, PHARMACY_OFF_AT_DESTINATION, MEDICINE_OFF_AT_DESTINATION, MEDICINE_INACTIVE, IDEMPOTENCY_KEY_REUSED. The same key and request returns the same transfer (`replay: true`). |
| `GET /pharmacy/transfers/:id`                                                                | One transfer with its batches (no cost or MRP in the answer).                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `POST /pharmacy/transfers/:id/receive` body `{ lines: [{ lineId, quantityReceived }] }`      | The RECEIVING branch confirms, every line once, 0 up to the quantity sent (more is a 400). TRANSFER_IN is posted for what arrived; a shortfall makes the status `RECEIVED_WITH_DIFFERENCE` and writes a notice for both branches. The engine's refusals (medicine off here, expired in transit, another expiry or MRP for the batch number) are 409 and nothing is posted. The same confirmation twice returns the same answer (`replay: true`); another answer is 409 ALREADY_RECEIVED. The sender gets 404. |
| `GET /pharmacy/notices` (`unread=true`, `page`)                                              | The notices of this branch, unread first, with the unread count. Kind `TRANSFER_DIFFERENCE` has `linesShort` and `unitsShort`.                                                                                                                                                                                                                                                                                                                                                                                |
| `POST /pharmacy/notices/:id/read`                                                            | Marks a notice of this branch read (twice is fine).                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
