# Radiology module: the approved plan (16 Dec 2026)

Approved by Rakshith on 16 Dec 2026 with seven changes (they are folded in below). The decisions that were made while building are in `docs/decisions/decisions-radiology.md`. Three stacked local branches, never pushed.

## What the module does

Doctor orders a scan in the consultation, it appears on the reception list, reception bills it and takes payment, the technician does the scan, the radiologist writes and uploads the report (Word or PDF), the doctor views it, and the patient is told on WhatsApp (dev driver only). All scan kinds are supported; Indigo (HQ) switches the kinds on per hospital and the hospital admin adds the scans and prices inside them.

Out of scope: PACS and DICOM (a nullable `pacs_ref` is the only room left), typed report templates, real WhatsApp. OPD billing, ledger, number counters and print engine are reused; there is no second billing system.

## Branches and steps

| Branch                    | Steps                                                                                | Status                          |
| ------------------------- | ------------------------------------------------------------------------------------ | ------------------------------- |
| `feature/radiology-r0-r2` | R0 scaffold, R1 catalogue and prices, contrast and film, R2 doctor orders a scan     | Built, committed locally        |
| `feature/radiology-r3-r5` | R3 billing and payment with direct print, R4 scan work list, R5 report upload        | Built, committed locally        |
| `feature/radiology-r6-r7` | R6 doctor views the report, patient copy, WhatsApp, R7 admin reports, tests, Postman | See the tracker and the handoff |

## Tables (all with `tenant_id`, forced RLS, composite foreign keys, no DELETE grant)

| Migration                                       | Tables                                                                                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `20261216090000_radiology_catalogue` (R1)       | `radiology_hospital_modalities`, `radiology_scan_profiles`, `radiology_consumables`, `radiology_consumable_moves` (append only) |
| `20261216100000_radiology_studies_billing` (R3) | `radiology_studies` (one row per paid scan; `pacs_ref` room), triggers that refuse a refund once a scan is done                 |
| `20261216110000_radiology_scan_work` (R4)       | `radiology_contrast_consents`, `radiology_study_usage`                                                                          |
| `20261216120000_radiology_reports` (R5)         | `radiology_reports` (versions, format, storage key, sha256), `radiology_report_views` (append only)                             |
| R6 (sharing)                                    | `radiology_report_shares` (status and time only, no phone number)                                                               |

A scan is a charge item of category RADIOLOGY (its price history, bills and numbers are the OPD ones); Radiology adds a profile row.

## Permission codes (prefix `radiology.`)

`dashboard.read`, `orders.read`, `bills.collect`, `bills.read`, `worklist.read`, `scan.perform`, `report.upload`, `report.replace`, `report.read`, `report.share`, `stock.read`, `stock.adjust`, `catalogue.read`, `catalogue.write`, `import`, `settings.write`, `reports.read`.

- Super Admin and Admin receive every Radiology code automatically (Pharmacy excludes nothing, so this is the same rule), EXCEPT `radiology.report.replace`, which stays with the radiologist (both exclusion lists in `system-roles.ts`).
- Starting sets (Roles screen): `RADIOLOGIST`, `RADIOLOGY_TECHNICIAN`, `RADIOLOGY_COUNTER`, `RADIOLOGY_ADMIN`. The Counter set is a fourth set, added so a reception person can be given the billing codes in one click.

## Rules that hold in every step

- No price variation at the counter (the price comes from the price history, never from the request). No refund once the scan is done. Contrast consent is recorded before the scan.
- Contrast and film are a single count per item: reduced when the technician records use, a low-stock alert, a manual adjustment needs a written reason. No batches or expiry.
- Report file: Word (.docx) or PDF; the real type is checked; .doc and .docm are refused; stored through `StorageService`, tenant scoped, original kept; only the radiologist replaces a report, old versions are kept, every view is logged.
- Radiology sales and totals are admin-only (`radiology.reports.read`).
