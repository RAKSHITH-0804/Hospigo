# Pharmacy billing: the staff screens (plan, waiting for approval)

Status: **PLAN. Nothing is built.** Written 8 Dec 2026 on `feature/pharmacy-p19-hardening`. The API, database rules and tests for Parts 8 to 18 exist (`docs/reference/api-pharmacy.md`); this plan is only the web side and its browser tests. Same rules as before: local commits, never push, no PRs, no AI attribution, edit unpushed migrations in place.

## 0. What already exists on the web and what we copy

- The Pharmacy page `/app/pharmacy` is a server page with one tab per list the person may use (`PharmacyHome`, `?tab=` links), each tab a client screen that receives its first page from the server (fast first render) and then calls Next route handlers (`/api/staff/pharmacy/...`, `staffRoute`, JSON 401/403, never a redirect). Print pages are server pages (`purchase-orders/[id]/print`, `prescriptions/[id]/print`) with a `PrintButton`.
- Words live in typed copy files (`config/staff-copy/pharmacy-*.ts`, wired by `pharmacy.ts`; the scan test forbids typed words elsewhere). Sizes live in `globals.css`, colours are theme tokens. Money is shown with `formatPaise`. Error words come from one mapper per area (they all already say "wait N seconds" on a 429).
- Browser tests: `e2e/` on the isolated stack (`e2e:fresh`, `e2e:stack`), people `pharmacist` and `pharmacyadmin` from `seed-browser-people`.

## 1. Decisions I need from you (each has my recommendation)

| #   | Question                                                                                                                                                                                                                                    | Recommendation                                                                                                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | **Counter as its own page** (`/app/pharmacy/counter`, full width, keyboard first) or one more tab?                                                                                                                                          | Own page, linked from the Pharmacy home and from every prescription row ("Bill this"). A tab is too narrow for a basket, payments and a bill preview.                                                                                |
| D2  | **Too many tabs.** Today 8 tabs; the billing parts add about 8 more.                                                                                                                                                                        | Group them: the tab bar shows groups (Sell, Stock, Lists, Money, Admin) and a second row for the sections of the chosen group; a person sees only groups they have a right for.                                                      |
| D3  | **Route handlers**: one explicit file per route (today's style, about 45 files) or a few files with an allow-list?                                                                                                                          | One shared helper plus **one route file per area** (profile, sales, customers, dues, offers, returns, shifts, reports), each with an explicit list of allowed paths and methods, deny by default. Same safety, a tenth of the files. |
| D4  | **A pharmacist cannot list their own bills** (the API lets them open a bill only by id, and patient data must not sit in browser storage).                                                                                                  | Add one small API route `GET /pharmacy/sales/mine` (today, own bills, paged, no totals of others) on the P10 branch. Needed for reprint, return and "last bill".                                                                     |
| D5  | **Bill print**: browser print only (A4, A5, plain text in a monospace block with `@page` and the character width from settings). Raw printer helper stays a later option.                                                                   | As planned in Part 11.                                                                                                                                                                                                               |
| D6  | Scanner: the search box accepts a typed or scanned code as text; no camera, no driver.                                                                                                                                                      | Yes.                                                                                                                                                                                                                                 |
| D7  | Doctor on a walk-in bill: free text field (no doctor list).                                                                                                                                                                                 | Yes.                                                                                                                                                                                                                                 |
| D8  | Browser-test data: a new script `seed-browser-billing` (hospigo_test only) adds a business profile, payment modes, medicines with GST and stock, a staff customer with credit, an offer and a counter, next to the existing browser people. | Yes (it follows the dev-data rule: realistic Indian names, no "Test/Demo" words).                                                                                                                                                    |

## 2. Branches (stacked on `feature/pharmacy-p19-hardening`, in this order)

Each group ends with: lint, format check, `tsc`, web tests, the web build, its Playwright file at 1920x1080, 1366x768 and 390 wide (no sideways scroll, no console error), and a 3-line report. Copy files are one per group. Every list is paginated and fetched on the server for the first paint, with a skeleton for later pages.

### W1 `feature/pharmacy-web-w1-home-foundation`

- Shared pieces: types and clients per area, error mapper for the billing reasons (every `reason` code the API can send gets a calm sentence), money and unit helpers (strip/loose/box words, "1 strip + 3 tablets"), a debounced search hook, the route-handler helper (D3), `PharmacyHome` with the grouped tab bar (D2) and permission rules per group.
- **Pharmacy home**: tiles from `GET /pharmacy/home-summary` (today's sales and returns, dues, low stock, near expiry, medicines missing GST, my open shift, open shifts for admins), each a link to the list behind it; no tile for something the person may not see; real numbers only; skeleton while loading.
- Playwright `pharmacy-home.spec`: admin sees the money tiles, pharmacist does not, reception cannot open the page, tiles link to the right tab, three widths.

### W2 `feature/pharmacy-web-w2-settings` (Parts 8 and the settings screen)

- **Billing settings tab (admin)**: business profile (hospital default and this branch's own, address, GSTIN, footer text, bill / credit note / receipt number formats with the live preview, drug licences add / change / switch off) and the billing settings form (rounding, GST on discount, print paper, text width, expiry stop months, credit limit default, offer stacking, return days, return approval, require open shift), with a help block in plain words (the existing `SettingsHelp`). Counters (add, rename, switch off) live here.
- Playwright: save a profile, add and switch off a licence, change a number format and see the preview, change rounding, refusal messages for a bad format, pharmacist cannot open the tab.

### W3 `feature/pharmacy-web-w3-medicine-gst` (Part 9 and Part 17)

- Medicines table and edit dialog get **GST %** (blank = not set, shown as a warning badge; 0 is shown as "0%"), expiry stop months and the schedule label "X / Narcotic"; **Missing GST list** with a bulk "set GST for the selected" dialog; low-stock and near-expiry lists (Stock group).
- Upload page: download buttons for the medicine, supplier and opening-stock templates (with the "How to fill" sheet), plain-words notes, and the new PDF / Word / old Excel messages.
- Playwright: set GST on one and in bulk, the missing list shrinks, a blank GST cell stays blank, upload a PDF and see the message.

### W4 `feature/pharmacy-web-w4-counter` (Part 10, the biggest)

- **Counter page** `/app/pharmacy/counter`: medicine search (name, code, scanned code) with stock and price; basket grid (unit: tablet / strip / box, quantity, batch shown with expiry and a "change batch" menu, price change with reason, ad-hoc discount with reason only if allowed, remove); live quote from the API (rate per unit, GST %, amount, discount, round-off, total, near-expiry badge); customer box (walk-in name and phone, staff / IPD customer picker with credit left, patient from a prescription); doctor text; coupon box; **payment panel** (split by mode, reference for UPI / card, change to give, credit when allowed); Schedule H1 / X register dialog; department-supply switch with its own right; shift banner (open one, or a calm refusal when the hospital requires it); submit with an idempotency key and double-click protection; after success the bill number, "Print" and "New sale".
- Prescription entry: the inbox row gets "Bill this", opening the counter with the medicines of the prescription as lines and patient, doctor and item ids filled in.
- Playwright: cash sale of a strip and loose tablets; split cash + UPI; price change needs a reason; discount hidden for the pharmacist and shown for the admin; credit sale for the staff customer; H1 sale asks for the register; double click makes one bill; GST-missing medicine shows the clear refusal; out of stock refusal; at 390 wide the basket stacks as cards.

### W5 `feature/pharmacy-web-w5-bills-print` (Part 11 and D4)

- **Bills tab (admin)**: list with date range, number search, status, kind; bill view with lines, payments, returns and a "Return" button. **My bills** (pharmacist) from the new `sales/mine` route.
- **Print pages** `bills/[id]/print` for A4, A5 and plain text (monospace block, width from settings, columns exactly as the text the API sends, DUPLICATE stamp shown by the API), `returns/[id]/print` (credit note), `dues/receipts/[id]/print`; auto-print option; header from the business profile (never the hospital name).
- Playwright: print page of a bill in all three layouts (text is monospace and not wider than its box), second print shows DUPLICATE, pharmacist cannot open another person's bill.

### W6 `feature/pharmacy-web-w6-customers-dues` (Part 12)

- **Customers tab**: list and search, add (staff, IPD with reference, OPD patient, walk-in), credit allowed and limit (admin), purchase history. **Dues tab**: customers who owe with ageing buckets, one customer's open bills, **settle dialog** (split payment, oldest first, preview of what each bill gets), receipt print, **Excel export**.
- Playwright: admin marks credit and limit, pharmacist sells on credit and hits the limit message, dues settle in two modes, receipt prints, export downloads a file with the staff code.

### W7 `feature/pharmacy-web-w7-offers` (Part 13)

- **Offers tab (admin)**: list (active, dates, uses), create / edit form (percent or amount, dates with the hospital's day, all items / chosen medicines / chosen forms, automatic or coupon, limits), switch off; "in use" lock explained in words.
- Playwright: create an automatic and a coupon offer, see the discount in the counter quote, limit reached message, switch off.

### W8 `feature/pharmacy-web-w8-returns` (Part 14)

- **Returns**: from a bill, choose lines and quantity in strips or tablets, restock or damaged (expired is automatic and shown), the screen asks the API what refund is due and shows it before the refund modes are filled; credit-bill returns say "lowers the due"; credit note print. **Returns list** tab (admin).
- Playwright: partial return of a strip, loose return, refund by UPI with reference, over-return message, approval-required message for the pharmacist when the setting is on.

### W9 `feature/pharmacy-web-w9-shifts-department` (Parts 15 and 16)

- **My shift**: open (counter, float), live expected per mode, close with counted amounts, difference needs a reason. **Shifts (admin)**: list and detail with differences, close someone's shift. **Department supply**: the counter switch (W4) plus a summary tab per department and medicine.
- Playwright: open, sell, close with a short count and a reason; second open refused; admin sees the difference; department bill prints "Given to hospital department".

### W10 `feature/pharmacy-web-w10-reports` (Part 18)

- **Reports tab (admin)**: date range (hospital day, at most a year) and sub-sections: daily sales with returns and net, by payment mode, GST summary by rate (+ Excel), returns, discounts, price changes (original, new, reason, user), stock value, H1 / X register (own right). Totals row from the API; paging 25.
- Playwright: each report opens with the seeded data, GST Excel downloads, register hidden without its right.

### W11 `feature/pharmacy-web-w11-hardening`

- Screen-size audit of every new screen (1920, 1366x768, 390), keyboard order and focus in the counter, the scan test and copy test green, a manual test checklist per screen in `docs/guides/`, an independent adversarial review by a fresh agent (permissions shown vs enforced, double submit, stale tab, token never in the browser), fixes, final report.

## 3. Cross-cutting rules for every group

- Words only in the group's typed copy file; sizes only in `globals.css`; theme tokens only; no hospital name anywhere (the header comes from the profile).
- The access token never reaches the browser; no patient data in browser storage (the counter keeps the basket in memory only).
- Money is integer paise end to end; the screen never does tax arithmetic: it shows what the quote answers.
- A button the person may not use is not drawn; the API still refuses.
- Every list: server first paint, then paged; skeleton; empty state in words.
- Idempotency keys are made once per submit attempt and reused on a retry.

## 4. Risks

- The counter is large; I will build it as small components (search, basket, payments, customer, register dialog) each with its own test.
- Quote on every change can feel slow: debounce 250 ms, cancel stale answers, keep the last good total on screen while loading.
- Browser tests need the extra seed (D8) and a rebuilt `hospigo_test`; they cannot run alongside Jest.

## 5. What I will NOT do

Raw printer helper, camera barcode scanning, Stores or IPD screens, insurance billing, changing any API rule except the one small route in D4, touching OPD screens.
