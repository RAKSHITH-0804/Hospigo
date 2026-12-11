# Manual test: the Pharmacy billing screens (W1 to W10)

For Rakshith. Sign in with the accounts of `docs/guides/dev-accounts.md` (you type the password yourself). Start the servers (`npm run dev -w @hospigo/api`, `npm run dev -w @hospigo/web`), open `http://127.0.0.1:3001`. Use a Pharmacy Admin first, then a Pharmacist. Each block says what to click and what you should see. Money is shown as rupees with two decimals, dates as DD/MM/YYYY.

Before you start: Pharmacy, **Billing settings**: fill the business profile and save (without it no bill can be made), add one counter, press **Show examples** to see the next bill number.

## 1. Pharmacy home (W1)

- Open Pharmacy. Under the header you see tiles (sales today, returned, owed, low stock, expiring, medicines without GST, your shift). A tile opens the list behind it (the tab switches).
- The tab bar has small group labels (Sell, Stock, Lists, Money, Admin). The Pharmacist sees no money tiles.

## 2. Billing settings (W2)

- Business profile: change the name, add a GST number, save. Switch between "This branch" and "Hospital default".
- Licences: add one, switch it off and on (never deleted).
- Billing rules: change rounding, the paper, the return days; save; reload; the values stay.
- Counters: add, rename, switch off.

## 3. Medicines and stock lists (W3)

- Medicines: the GST column shows a rate, **0%** for a real zero, and "GST not set" (amber) for blank. In Add or Edit you can type GST (percent) and expiry stop (months).
- Under the table, **Medicines without a GST rate**: tick some, press **Set GST for N selected**, type 12, confirm. They leave the list.
- Stock: under the overview you see **Low stock** and **Batches expiring soon** with DD/MM/YYYY dates.

## 4. The counter (W4)

- **New sale** (Pharmacy header). Type 2 letters of a medicine; Enter adds the first one that can be sold. A medicine without stock or without GST is greyed with the reason.
- The line shows Rate (price of ONE unit without GST; a 100 rupee strip at 5% shows 95.24) and Amount (with GST). Change strip to tablet and the quantity; the bill is worked out again.
- **Price and discount** (only if your role may): a price change needs a reason; the discount only for the admin.
- Pay: Cash, Card, UPI (split allowed). UPI and Card ask a reference. Pay less than the bill with a saved credit customer: the rest goes on credit.
- Make the bill; press it twice quickly: only one bill. **Print the bill** opens the print page.
- A Schedule H1 or X medicine asks for the register details (patient, address, doctor, registration number, date) before the bill is made.
- On a phone width the bottom bar shows **To pay** and **Make the bill**.
- From the Prescriptions tab: open a prescription, press **Bill this**: the counter opens with its medicines (by id) at the prescribed quantity (for example 1 tablet, three times a day, 5 days = 15 tablets). A line whose quantity the prescription does not give starts at 1 and the banner names it. You can change every quantity.
- **Change batch** under a line: lists the batches with expiry (DD/MM/YYYY) and stock, none inside the expiry stop window; pick one and the line shows that batch.
- Lost answer: with the browser developer tools set the network to Offline just after pressing **Make the bill**, then back Online. The basket is locked and the button says **Check again**; press it: either the bill is made once or you see "This bill was already made". My bills shows one bill, never two.
- Medicines go to a hospital department: tick the box, type the department; the print says "Paid by patient, given to hospital department ...".

## 5. Bills and printing (W5)

- Bills: search a number, open a bill (lines, payments, rate per unit), print A4, A5 or plain text. The second print says DUPLICATE. A pharmacist sees **My bills** only.
- Plain text: monospace, never wider than its box.

## 6. Customers and Dues (W6)

- Customers: add a staff customer (type Staff, type two letters of the name: only the name and staff code are listed; works for the Pharmacy Admin without any staff-list right). Add an IPD customer, mark **Credit allowed** with a limit (admin). Sell on credit at the counter; a second sale over the limit is refused with the amounts.
- Dues: the customer shows with ageing columns. Open, **Take a payment**, split cash and UPI (UPI needs a reference), see the preview (oldest bill first), confirm, print the receipt. **Download as Excel** gives the dues file.

## 7. Offers (W7, admin)

- Add an automatic 10% offer for one medicine, with the days: the counter gives it by itself. Switch it off: the discount goes.
- Add a coupon with a use limit of 1; type the code at the counter; it works once, then it is used up. A used offer shows why its amount cannot change.

## 8. Returns (W8)

- Bills, open a bill, **Return**. Type a quantity (strip or tablets), a reason, **Continue**. The screen shows the refund the API asks for; give it by cash or UPI (reference), **Make the return**, print the credit note.
- More than was sold: the message says how many are left. An expired batch is written off automatically (badge).
- Returns tab (admin): the credit notes, with print.

## 9. Shifts and department supply (W9)

- Shifts: open a shift at a counter with the cash in the drawer. After a bill, **My shift** shows bills made and what the system expects per mode.
- Close: type the counted money per mode. A difference needs a reason. Admin sees every shift and can close someone else's.
- Department tab: what was given to each department, with medicines.

## 10. Reports (W10, admin)

- Pick the days (at most a year; more shows "Choose at most one year."). Open each report: daily sales (with a small bar chart and a totals row), payment modes, GST summary (+ Excel), returns, discounts, price changes, stock value, the H1 and X register.

## Screen sizes

Check each tab at a wide screen, a laptop (1366x768) and a phone width: no sideways scrolling, lists become cards on a phone.
