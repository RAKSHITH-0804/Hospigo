# Plan: inpatient procedure items (Injection, Dressing, Nebulisation)

24 December 2026. **Built 25 December 2026 on `feature/procedure-items`** (all six steps, all nine recommended
answers); what was decided while building: [decisions](../decisions/decisions-procedure-items.md). The text below is
the plan as approved.

## Answer these first

1. **A new item type "procedure"** or a third category of test? A category would leak into every list that does not
   filter by category, including OPD ordering. (recommended: the new type)
2. **Who adds and prices them:** Admin and Super Admin who have **every branch**, using `ipd.setup.write` (items and
   prices are shared by all branches)? The other choice also needs `opd.prices.write`, which a hospital without OPD
   does not have. (recommended: `ipd.setup.write` with every branch)
3. **One price for all branches,** or a price for each branch (a new table)? (recommended: one price)
4. **Are these for inpatients only?** If OPD also charges injections, keep a separate OPD item. (recommended: yes)
5. **Items already uploaded as lab tests** (an "Injection", say): move them in place, keeping code and prices, or switch
   them off and create new ones? **A move cannot be undone:** OPD can never order that item or code again.
   (recommended: move, with a confirm window that names the item)
6. **Old unpaid orders block a move.** An order that was never paid cannot be cleared today if it is the only test of
   that visit. Add a "Not taken" action with a reason that works without billing? (recommended: yes)
7. **May a name be changed after the item has been used?** The tally shows today's name, the bill keeps the old one.
   (recommended: rename only while never used)
8. **A back-dated entry is charged the price of its date,** but the list shows today's price. Show a line "charged at
   the price of that date", or fetch and show that date's price? (recommended: the line)
9. **The Admin types the code,** starts with an empty list, and adds by hand with no Excel upload for now?
   (recommended: yes)

## How it works today

| Fact                                                                                                                                                | Why it matters                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| An item is a `charge_items` row, shared by all branches; its price is a dated row, never changed. Types: consultation, registration, investigation. | No new table is needed for items or prices.       |
| "Injection" can only be added by uploading it as a test; it becomes a **lab test**, so OPD doctors see it and the counter can bill it.              | It is in the wrong lists.                         |
| A tally entry already has the kind `PROCEDURE`, meaning any priced item. The price is fixed at signing and copied onto the charge.                  | Charges do not change when an item later changes. |
| The database and the tally service accept only investigation items on a tally entry.                                                                | Both must accept the new type.                    |
| The tally list sends only name and price. The web finds scans by asking the OPD test search (needs OPD and its read right, 50 at a time).           | A procedure would be listed under "Lab tests".    |
| There is no add-item button; only Radiology can create scans one at a time.                                                                         | Inpatient setup needs its own.                    |

## Design

|           | **New type `PROCEDURE` (recommended)**                                                                               | **Third category**                   |
| --------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| OPD lists | Left out by default (they ask for investigations).                                                                   | Left in unless each list is changed. |
| Changes   | One enum value; the tally guard; the tally's pick list and add check; the price writer and price history; one count. | Every list that does not filter.     |

**Managed in Settings → Inpatient setup**, a block "Procedures": name, code, price, start date, on or off. Add, rename,
switch off, new price, see price history. **No delete.** A price of 1 paisa or more; dated as for every price (from now or
a later day, never back-dated after the first).

**The price writer and price history take the types they may use.** Simply widening their lists would let the OPD price
address (`opd.prices.write`, one branch) change procedure prices: OPD keeps its two types, Inpatient passes `PROCEDURE`,
with its own activity line.

**In the tally**, the server sends each item's group; the list shows **Visits, Procedures, Scans, Lab tests** (empty
headings hidden), and the workaround through the OPD search goes away. The activity record stays grouped by day. The bill
still says "Procedure: X" for every priced item, as now.

**Lists that need a look:** the OPD doctor search, OPD billing, test settings, radiology, the Prices screen, the report's
test filter and the OPD order guard leave the new type out by themselves. The HQ readiness count of "tests" would include
it; add the filter there.

**Moving an existing lab test** (same item, same prices):

- Refused while any branch has an OPD order waiting for that item: billing it would fail. Show how many.
- Before moving is offered, add the "Not taken" action of question 6 (the database already allows it).
- Saving a doctor's test list must check only the **newly added** tests. Today every test on the visit must still be an
  active investigation, so a moved item already on an open visit would block adding any other test.
- Past bills keep their copy, but the collection report could no longer be filtered by that code: allow items that have
  past bills in that filter.
- Scans and the registration item cannot move. A move cannot be undone.

## Tables and migrations

| Step | Change                                                                                                                                                                                                                                                                                                           |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | `ALTER TYPE "charge_item_kind" ADD VALUE 'PROCEDURE'`, alone (a new value cannot be used in the same transaction). Removing it later is not practical; rollback means switching items off.                                                                                                                       |
| 2    | The tally entry guard accepts investigation or procedure. A new rule: an item's type may only change from investigation to procedure, and not while an OPD order waits. The OPD order guard locks the item while it reads. **Start from its newest version** (migration `20261219100000`) and add only the lock. |

No new table, policy, grant or permission code. Row security and grants on items and prices are unchanged.

## Permissions

| Action                                           | Rule                                    |
| ------------------------------------------------ | --------------------------------------- |
| Add, rename, switch off, price, move a procedure | `ipd.setup.write` held for every branch |
| See the list in setup                            | `ipd.setup.write`                       |
| Pick one on the tally                            | `ipd.tally.write`, as now               |
| See prices                                       | `ipd.charges.read`, as now              |
| "Not taken" without billing                      | `opd.investigations.bill`, as now       |

Note: a custom role given `ipd.setup.write` would then also set procedure prices.

## Risks to the money rules

| Risk                                                    | Guard                                                               |
| ------------------------------------------------------- | ------------------------------------------------------------------- |
| A one-branch Admin changes a price used by all branches | The all-branches check.                                             |
| The OPD price address changes a procedure               | The writer's allowed types; a test expecting "not found".           |
| A back-dated entry is charged another price than shown  | Question 8.                                                         |
| A moved item with unsigned entries                      | They still sign, at the price of their date; take back still works. |
| An order saved while the item moves                     | The lock; worst case is an unbillable order, not wrong money.       |

Noticed, not part of this: the OPD item price address has no all-branches check today although its prices are shared.

## Tests

- **Database:** tally accepts procedures, refuses registration; the type rule; other hospital's items invisible; the OPD
  order guard refuses a procedure.
- **API:** every list above leaves procedures out; the tally list shows them and one is added and signed; price rules
  (two at once, same price, past date, duplicate code, double press); permissions (nurse, reception, one-branch Admin,
  module off); moving with and without waiting orders; adding a test to a visit that holds a moved item; HQ count.
- **Web:** the setup block on phone and desktop; the tally headings. Change on purpose the two specs that fix today's
  shape. Existing components and `tokens.css` colours only.
- Each new write address needs its activity-log sentence (a test enforces it). A Postman collection.

## Order of small steps (one branch and PR each; 1 to 3, 5 and 6 stop for your review)

1. The enum value.
2. The database rules and their tests.
3. The item and price API, the tally list and add accepting procedures, the HQ count.
4. The setup block.
5. The tally groups (remove the OPD search).
6. "Not taken" without billing, then "Move from tests", with the report filter and the doctor's save fix.

## Build order across the plans

1. The security fixes (approvals step 0, money guards step 1). 2. Money guards steps 2 to 4. 3. Approvals. 4. This plan
   (its step 6 after billing steps 1 and 3, which change the same report). 5. Money guards step 5. 6. Visiting consultant.
   Several plans change the same database functions: always copy a function from the newest migration that defines it, keep
   every earlier rule, and end its `search_path` with `pg_temp`.
