# UI sweep: inventory (verified against `apps/web/src`, 19 Dec 2026)

The automated check is `e2e/sweep.spec.ts` (rules in `e2e/sweep.ts`). It runs at 1440x900 and 1024x768 and fails on: sideways scroll, no or more than one h1, the same heading twice in a row, controls of one form row at a different top or height, a button outside its card, clipped text, console errors.
Run: `E2E_BASE_URL=http://127.0.0.1:3101 SWEEP_SHOTS_DIR=<temp folder> npx playwright test e2e/sweep.spec.ts` (`SWEEP_ONLY=<text>` runs only the matching routes; screenshots stay out of git).

## Routes (page.tsx under `app/`)

| Area | Routes | Role used by the sweep |
| ---- | ------ | ---------------------- |
| Public | `/login`, `/forgot-password`, `/reset-password`, `/change-password`, `/activate`, `/patient`, `/patient/login`, `/` | none (not in the sweep, checked by eye in stage 9) |
| Hospital home | `/app`, `/app/landing`, `/app/profile`, `/app/activity` | reception, doctor, superadmin |
| Patients | `/app/patients`, `/new`, `/[id]`, `/[id]/edit`, `/[id]/visits/new` | reception |
| OPD | `/app/opd`, `/opd/reports`, `/opd/refunds`, `/opd/tests`, `/opd/visits/[id]/{consult,tests,vitals}` | reception, doctor |
| Billing and Investigations | `/app/billing`, `/app/investigations` (tabs), `/app/lab`, `/app/ipd` | reception, radioadmin |
| Pharmacy | `/app/pharmacy` (tabs), `/counter`, `/returns/new`, `/upload` (redirect), prints: `bills/[id]/print`, `dues/receipts/[id]/print`, `prescriptions/[id]/print`, `purchase-orders/[id]/print`, `returns/[id]/print` | pharmacyadmin |
| Radiology | `/app/radiology`, `/worklist`, `/reports`, `/totals` | radioadmin |
| Settings | `/app/settings/[section]` (every section of `SETTINGS_SECTIONS`) | superadmin, pharmacyadmin, radioadmin |
| Administration | `/app/administration/{staff,roles,doctors}` | superadmin |
| Prints | `/print/opd/visits/[id]/{prescription,receipt,report,tests/[billId]/receipt}`, `/print/patients/[id]/card`, `/print/investigations/bills/[id]/receipt`, `/print/radiology/reports/[id]`, `/app/print/card-test` | stage 9 |
| HQ console | `/admin`, `/admin/hospitals/[id]` (tabs), `/admin/onboard`, `/admin/library`, `/admin/library/[id]`, `/admin/terminology`, `/admin/staff`, `/admin/employees`, `/admin/modules`, `/admin/imports`, `/admin/health`, `/admin/activity`, `/admin/profile` | hq admin |

`Screen-inventory.csv` (untracked, in `docs/ui-redesign`) was used as a starting list only.

## Dialogs, drawers and menus (components that open one)

Modal / drawer / confirm: `ui/modal`, `ui/drawer`, `ui/confirm-dialog`, `ui/date-picker`; account photo cropper; HQ branches panel, modules matrix; new scan order; consult screen, consultation view, pen writing page, refund request action, report review; pharmacy bills, counter register dialog, customers, dues, medicines, missing GST, offers, opening stock, purchase orders, receive goods, Rx inbox, stock audit, stock batch, stock changes, stock receipt, stock returns, suppliers, transfers; radiology reports and worklist, consumables and scans settings; availability panel, doctors list, leave requests, number series, payment modes, print library, print values, tests, vitals fields, roles manager, staff admin.
Menus: user menu, branch switcher, print menu, `ui/menu`, notification bell panel.
