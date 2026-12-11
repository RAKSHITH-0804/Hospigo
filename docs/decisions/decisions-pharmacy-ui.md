# Pharmacy UI restructure (9 Dec 2026, Rakshith)

Approved design: `docs/design/pharmacy-ui/` (7 screens and a README). Built in six commits on `docs/pharmacy-full-manual-test`, nothing pushed.

## What changed, and the decisions behind it

1. **Menu fix (all modules).** The sidebar entries of IPD, Lab and Online booking have no permission codes yet (they are placeholders), so they showed to everyone. Rule now: a placeholder entry is hidden from a person whose permissions are ALL Pharmacy permissions (`isPharmacyOnly`). **The Receptionist, Nurse and Doctor still see IPD wards, Lab and radiology and Online booking until those modules get their own permission codes** (decided with Rakshith: the design shows a per-role list there, which would need a hard-coded role check). Unit tests pin the menu of Super Admin, Admin, Pharmacy Admin, Pharmacist, Doctor, Nurse and Receptionist.
2. **"Dr Dr." fix.** `doctorLabel()` adds "Dr." only when the stored name has no title. Used wherever the Pharmacy shows a doctor.
3. **Pharmacy sub-menu in the sidebar.** One list (`config/pharmacy-nav.ts`) drives the menu, the default page and who sees what. Items link to the same `?tab=` addresses as before (no URL broke), plus the counter. The in-page tab bar and the KPI tiles are gone; each page has a title and one plain line. **Returns** shows only with `pharmacy.returns.approve` (the Pharmacist template holds `returns.create` but the design hides Returns from the Pharmacist; returns are started from a bill). Only the open list is built and fetched on a page (before, every list was fetched on every load).
4. **Prescription badge.** One small count call (`GET /pharmacy/prescriptions/open-count`, the same SQL as the list's "open" filter, one indexed count) made by the browser AFTER the page has painted; hidden if it fails or is 0.
5. **Settings > Pharmacy.** Seven pages (Business profile, Drug licences, Bills and numbering, Billing rules, Prescriptions, Stock and expiry, Purchase orders) as a new group of the existing settings list, shown only with `pharmacy.settings.write` and only when the Pharmacy module is on. A Pharmacy Admin has no `hospital.settings.read`, so the Settings page and menu item now also open for a person with only the Pharmacy set-up right (they see only the Pharmacy group). The business-profile form is one record shown in two pages (profile fields; number formats): both save the whole record. Working pages show no setting, only a small "Change in Settings" link.
6. **Dashboard.** `GET /pharmacy/dashboard`: one call, built per permission (no figure is sent to a person who may not see it); reuses `home()`, `dailySales()`, `stockValue()` and the prescription list (oldest first, an internal option; the endpoint itself is unchanged). Pharmacist view and admin view in one component; friendly sentences instead of zeros. The sidebar badge stays separate and lazy.
7. **Day collection** (Reports, first report; replaces the cash-drawer check). `GET /pharmacy/reports/day-collection` and `/export`. Per person: bills, cash, UPI, other, on credit, sold, returns, net. **Cash, UPI and On credit are what was paid at billing**, so cash + UPI + other + credit = sold. Dues paid later and refunds are returned apart (`later`) and shown in one line under the cards, with "Cash to count in the drawer = Cash + dues in cash - refunds in cash". (The design cards show only the bill split; the extra line is added so the purpose line is true.) The Branch filter is read only (the branch of the sign-in); the Person list comes from the people who made a bill or a return that day.
8. **Shifts hidden from the screens only.** Removed: the Shifts page and menu item, "My shift" and "Open shifts" cards, the Counters section, the "sell only inside an open shift" switch and the shift strip on the counter. The tables, API, permissions, the require-shift rule (off by default) and the Postman requests are untouched and dormant on purpose (code comments say so). If the rule were switched on through the API, the counter could not open a shift.
9. **Opening stock first-time page** and a short guidance sentence for every empty list.

## Not changed on purpose

- No existing endpoint changed behaviour; no migration.
- Login landing already sent Pharmacy-only staff to `/app/pharmacy`; that address is now the dashboard.

## Open

- IPD, Lab and Online booking permission codes (then they follow the main menu rule).
- The Person filter lists only people who acted that day; a list of all pharmacy staff would need an endpoint.

## Polish round 2 (9 Dec 2026)

- **Sidebar is Pharmacy mode, not an expandable group.** Inside `/app/pharmacy...` and `/app/pharmacy/counter` the sidebar shows the hospital card, **← Hospital menu** (hidden when `isPharmacyOnly`), then the Pharmacy groups; Settings keeps the hospital menu. Why: the expandable group made the menu long and two items looked active. How: `lib/nav/active-item.ts` (longest match; return flows belong to Returns, else Bills).
- **One form-block set** (`components/ui/form-blocks.tsx`, `app/form-blocks.css`) with fixed sizes only in CSS; `Modal` takes `footer` and `form`.
- **Customer box is a three-way switch** (Walk-in, Saved customer, Staff or IPD) instead of one box with two jobs.
- **Set-up card is compact and can be dismissed** (localStorage, key per branch, value = the done step names; shown again when a step changes). Not stored: any personal data.
- **Settings pages are one card**: the shell wraps the page; a section that was its own card is flattened inside it; Show help lives in the card header.
- Placeholder modules (IPD, Lab, Booking) are still shown to Receptionist and Doctor on purpose (until they get permission codes).

## Bill this, blocked medicines and the dev data (9 Dec 2026)

- **No exact-quantity field.** A prescription line has only dose, frequency and days; the quantity is always worked out (units, bottles, inhalers). A real quantity would need a change of the doctor's form and the schema: not done.
- **`blockedReason` is an additive field** of the counter medicine list (so the screen can say why); no existing behaviour changed.
- **Bulk GST was already there**; the Set GST links lead to it (`#missing-gst`).
- **Dev data rules:** GST 5% or 12% on every showcase medicine except three left blank on purpose (`WITHOUT_GST` in `showcase-data.ts`: Clobetasol cream, Folic acid 5 mg, Iron and Folic acid; none is on a worked bill of the manual test). The prescription of Vasanthi Bhat is written by hand (`PINNED_PRESCRIPTION`) and its three medicines are kept well stocked and far from expiry.
- **Seed check on the test database.** The seed refuses any database but `hospigo` (to keep the dev data safe), so it was checked on an isolated `hospigo_test` through a scratch runner, then the test database was rebuilt with `npm run e2e:fresh`. `npm run dev:reset` was NOT run here (it would wipe the manual-test data).
