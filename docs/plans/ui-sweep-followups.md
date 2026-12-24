# UI sweep, 24 Dec 2026: found and not done

Found while sweeping the whole app on `feature/ipd-ui-polish`. Nothing here has been changed. All of it was found by
**reading the code**; none of it was reproduced in a running app.

## Confirmed by a second read: fix these first

### Money or stock can be wrong

- **Dues, Take payment:** Cancel stays usable while the payment is being sent; reopening can record it twice (`pharmacy/dues-screen.tsx`).
- **Pharmacy billing rules:** "30 days" typed as the return limit saves as no limit; an empty expiry stop saves 0 (`pharmacy/billing-rules-panel.tsx`).
- **Offers:** a minimum bill like "1,000" is dropped silently, so the offer applies to any bill (`pharmacy/offers-screen.tsx`).
- **Purchase orders, Receive delivery:** a filled row without a batch number is left out without a word (`pharmacy/purchase-orders-screen.tsx`).

- **Inpatient, "Correct admission time" to an earlier time:** the added days are charged to the first bed without
  checking that it was free then, so two patients can be charged room rent for one bed and day
  (`ipd-day-count.ts`, `ipd-admissions.service.ts`). Needs a decision; money review gate.
- **Inpatient, "Correct admission time" to a later time:** the taken-back days can leave the discounts above the
  charges; nothing refuses the change, and later money actions are then refused.

### Wrong data saved

- **New scan order, new patient:** an empty age saves as age 0 (`investigations/new-scan-order.tsx`).
- **HQ terminology and library assignment:** after a failed or slow load, Save writes the previous hospital's words or logo to the new one (`admin/indigo-terminology.tsx`, `admin/indigo-library.tsx`).
- **Registration fields, dropdown choices:** saving twice switches off the new choice and makes a copy (`settings/registration-fields.tsx`).

### A person is stuck or gets no message

- **Pharmacy bill numbering** with no business profile yet: Save does nothing (`pharmacy/billing-profile-panel.tsx`).
- **Customers:** a bad credit limit, then unticking Credit allowed, makes Save do nothing (`pharmacy/customers-screen.tsx`).
- **Supplier return:** only the first 25 suppliers can be picked (`pharmacy/stock-returns-panel.tsx`).
- **HQ employees:** a failed save or switch off shows nothing (`admin/indigo-employees.tsx`).
- **Doctor edit window:** the save message appears behind the window (`settings/doctors-list.tsx`).
- **Sign in / forgot password** with an empty box says the service is unavailable (`app/login`, `app/forgot-password`).
- **UHID format:** a very large width crashes the settings page (`lib/settings/uhid-preview.ts`).
- **UPI or card payment (OPD):** the pay button is greyed with no words until a reference is typed (`opd/payment-lines.tsx`).

## Reported once, not double-checked

- Pharmacy: "Retry" does nothing or leaves "Loading" (purchase orders, transfers, prescriptions); Settings, Purchase orders is blank if loading fails; the return screen has no amount boxes if payment modes fail to load.
- OPD and patients: the forced password change message is wrong for an empty box; the amend "saved" message never shows; Register stays enabled when the form failed to load; the duplicate-patient panel can appear off screen; clearing an optional patient value is not sent.
- Radiology: an empty quantity greys "Mark as done" with no reason; the usage item list stops at 25; "Price applies from" is dropped when the price is unchanged; a wrong price says "Type a whole number"; a failed scan search shows nothing.
- Settings and HQ: HQ Staff cannot rename a branch without a new code; the print designer text size cannot be typed as 10 or 12; clearing the paper size blanks the canvas; the WhatsApp switch cannot be saved without retyping the number.

## Required fields without a red outline (67 forms show only a message at the top)

Each needs the `error` prop and `useFieldErrors` (`components/ui/field-errors.ts`), as the inpatient forms now do.
Suggested order: money forms first (counter, dues, receive goods, delivery), one module per branch.

- **Pharmacy (23):** counter bill and register window, return, customer, dues payment, offer, medicine, GST, supplier, receive goods, batch correction, write off, stock audit, supplier return, two transfer windows, two purchase order windows, opening stock, four settings pages.
- **OPD, patients, sign in (19):** staff, forgot, change and reset password, patient sign in (2), My profile (8), consultation complete and amend, refund or cancel visit, edit symptoms.
- **Radiology and Investigations (5):** scan, item and count windows in settings; new scan order (2).
- **Settings and HQ (20):** onboard hospital, branches (2), first Super Admin, WhatsApp sender, employees, print designer, staff, roles, staff code, payment modes, tests, vitals, registration fields (2), UHID, print values, doctor timetable and leave, upload lists.

## Pages still using the browser's own date or time box

The inpatient pages use the shared picker (`components/ui/date-time-picker.tsx`) since 24 Dec 2026. These do not; change
them with it, one module per branch.

- **Pharmacy:** Bills (from, to), Reports (from, to; day collection date), Offers (from, to), Receive goods (received
  on), counter register window (prescription date), settings Licences (valid to).
- **Radiology:** Totals (from, to), settings Scans (price applies from).
- **Admin and settings:** Activity log (from, to), doctor timetable (from and to are time boxes; the picker has no
  time-only mode yet).
- **Patients:** custom fields of type date on Register and Edit patient.

The older day picker (`components/ui/date-picker.tsx`: My leave, follow-up date, OPD reports, doctor leave, price date)
is not the browser's box, but could move to the shared picker too.

## Small things left as they are

- Settings, Print designs shows its title twice.
- Icon-only buttons (trash, ✕) have no border on purpose.
- At 1024 a long user name in the top bar wraps to two lines.
