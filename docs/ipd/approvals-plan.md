# Plan: approvals for cancellations and refunds, and one list of what waits for an Admin

24 December 2026. **Steps 1, 3 and 4 were built on 25 December 2026** (step 0 before them; step 2 is blocked), see
[decisions](../decisions/decisions-approvals.md). The text below is the plan as approved. Read "Answer these first", then say
"approved" or what to change.

**Fix first, whatever you decide here.** Today an Admin who counts as hospital-wide (every branch, or the only branch)
can change the Super Admin's email and then use "Forgot password" to sign in as the Super Admin. The "Reset password"
button protects a Super Admin; editing the person does not (`staff.service.ts`, `update`). Found by reading the code,
not tried. Several guards below trust that only the Super Admin is the Super Admin.

## Answer these first

1. **Who may ask to cancel, and who decides?** Ask: whoever may admit (`ipd.admissions.create`; reception has it).
   Decide: whoever may cancel today (`ipd.setup.write`; Admin and Super Admin). (recommended)
2. **May an Admin still cancel in one step,** as today? (recommended: yes; a waiting request for that admission is then
   closed by itself)
3. **While a request waits, is anything blocked** (charges, bed moves)? (recommended: nothing; approval checks
   everything again)
4. **Refunding alone:** only the ready-made Admin and Super Admin roles that hold `ipd.refunds.approve`, never a custom
   role that was given that code? (recommended: yes)
5. **The refund limit:**
   - 5a. One limit for each branch, set only by the Super Admin? (recommended: yes)
   - 5b. It does not limit the Super Admin? (recommended: yes)
   - 5c. All one-person refunds of one admission are added up, so it cannot be split? (recommended: yes) With one
     Admin, anything above the limit then needs the Super Admin.
6. **A second Admin account.** A one-Admin hospital's Admin can create another Admin and approve their own request with
   it. Should only the Super Admin create Admins, or do you accept this? (recommended: only the Super Admin)
7. **More items for the list,** which nothing shows today: admissions whose discounts are more than their charges (all
   money actions on them are refused); waiting visits whose doctor has no visit fee (they cannot be signed). Add both?
   (recommended: yes. Take-back requests stay with the doctor.)
8. **Bell and dashboard:** count the current branch only, like the Approvals screen, and leave out your own requests?
   (recommended: yes to both)
9. **Which dashboard?** The IPD dashboard only, or the Home dashboard too? (recommended: both, from the same count)

## How it works today

| Fact                                                                                                                                                      | Why it matters                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Cancel is one step for `ipd.setup.write`. It is refused while a deposit is held, a discount stands, or a hand-entered or signed tally charge stands.      | Approval must run exactly these checks, at the moment of approving.           |
| Daily charges do not block a cancel; they are reversed. Unsigned tally entries do not block and can never be signed afterwards.                           | The approval window should show how many unsigned entries will be lost.       |
| Only the deposit rule is also in the database (`ipd_admissions_guard_cancel`). The other blockers are in the service only.                                | A request table gives no new database protection for them.                    |
| A refund needs a request row. The requester can never decide: a CHECK (`refund_requests_decider_chk`) and a trigger both say so, for OPD and IPD alike.   | A one-step refund has to change both, without loosening them for anyone else. |
| `refund_requests` is shared with OPD. Inpatient rows are always type `REFUND` with an amount.                                                             | It cannot hold cancel requests.                                               |
| The Approvals screen and tab need `ipd.refunds.approve`.                                                                                                  | With cancel requests, the screen must open for either right, card by card.    |
| The bell counts OPD refund requests, doctor leave requests and unread scan reports. **Nothing from Inpatient.** The IPD dashboard counts waiting refunds. | An Admin can see "0" in the bell while refunds wait.                          |

## (a) Reception asks to cancel

|        | **A. A new table `ipd_cancel_requests` (recommended)**           | **B. Reuse `refund_requests`**                                             |
| ------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------- |
| How    | Its own rows: admission, reason, status, who asked, who decided. | A third request type on the shared money table.                            |
| Effect | Nothing else changes.                                            | Its checks demand an amount; the refund lists and counts would pick it up. |

**Flow**

1. On the patient file, someone who may admit but not cancel sees **Ask to cancel**, with a reason. If a blocker exists
   already, say so at once and make no request. One waiting request for each admission.
2. It appears on **IPD Approvals** with the reason, who asked, and what approving will undo (bed, daily charges, number
   of unsigned tally entries).
3. **Approve:** in one transaction, lock the admission, then the request; the decider is not the requester; run today's
   cancel. The bed freed is the bed held **then**. If a deposit, discount or charge appeared meanwhile, refuse with that
   reason and leave the request waiting.
4. **Decline:** needs a note. The patient file shows the answer to whoever asked.

Statuses: `REQUESTED`, `APPROVED`, `DECLINED`, and `CLOSED` for a request overtaken by a direct cancel (and, later, by a
discharge).

**Database rules on the new table**

- Asking locks the admission and is refused when it is already cancelled or discharged, so a request cannot be left on
  a cancelled admission.
- "Not by the person who asked" for approve and decline. `CLOSED` is exempt (an Admin who had asked must still be able
  to cancel), but a commit-time check allows `CLOSED` only when the admission is cancelled or discharged.
- A commit-time check: `APPROVED` means the admission is cancelled.

## (b) An Admin refunds a deposit in one step

|                        | **A. A `direct` flag the database checks (recommended)** | **B. Let Admins approve their own requests** | **C. A second path with no request row**           |
| ---------------------- | -------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------- |
| Ordinary requests      | Unchanged                                                | Weakened for every Admin                     | Unchanged                                          |
| The one-person refunds | Marked in the row for ever                               | Not told apart                               | Needs refunds without a request, new trigger paths |

**How A keeps the rule for everyone else**

- `refund_requests.direct`, default false, never changed after insert (both the app and the owner login).
- The CHECK becomes: decided by someone else when not direct; decided by the requester only when direct. A second CHECK:
  only an admission request may be direct, so **OPD bills never**.
- A database function `ipd_may_refund_alone(hospital, branch, user)`: true only for an active Super Admin or Admin of
  that branch whose role holds `ipd.refunds.approve`. Called when a direct row is inserted and again when it is decided.
- A direct row can only become `APPROVED`. A **new** commit-time trigger on insert refuses one left waiting (the
  existing one runs only on update).
- **What this cannot do:** the database does not know who is signed in. It checks the user id the app writes, exactly
  as today's two-person rule does. It guards against a bug in the app, not against someone who holds the app's database
  login.

**Screens and addresses**

- Someone who may refund alone sees **Refund now** on the patient file. "Ask for approval" appears for them only above
  the limit. Otherwise their own waiting request would hold the money: they can neither approve nor decline it.
- A new read shows the split by payment mode for an amount, so the window can show it and collect reference numbers. A
  new write does the refund in one transaction: same checks as asking and approving (not cancelled, discounts covered,
  the split shown, references), with a request key so a second press pays nothing.
- A request that is already waiting keeps its money until another person decides it, and the screen says so.

**Flag:** a new action `IPD_REFUND_DIRECT_CREATE` ("Deposit refunded by one person, with no second approval"), with the
IP number and no amount; a "One person" badge in the Approvals list; the screen's sentence "The person who asked cannot
approve it" is reworded.

**The limit:** `ipd_settings.admin_refund_alone_limit_paise`, empty (the default) meaning no limit, 0 meaning never
alone. IPD setup gets its own box "Refund alone limit" with its own Save button: the Super Admin edits it, an Admin only
reads it, empty shows "No limit". It is **not** part of the existing amounts form, where a blank box could silently
remove it. Enforced by the service and by the database when the direct row is inserted. The log shows who changed it,
not the amounts.

## (c) What waits for an Admin

| Item                                 | Who can act             | Today                      | Plan                                              |
| ------------------------------------ | ----------------------- | -------------------------- | ------------------------------------------------- |
| Deposit refund requests              | `ipd.refunds.approve`   | IPD dashboard, Approvals   | Add to the bell                                   |
| Cancel requests (new)                | `ipd.setup.write`       | none                       | Approvals, dashboard, bell                        |
| Discounts above charges              | `ipd.discounts.approve` | a mark on the patient file | Dashboard and bell (question 7)                   |
| Waiting visits with no visit fee set | `ipd.setup.write`       | refused only at signing    | Dashboard and bell (question 7)                   |
| Unsigned tally and take backs        | the doctor              | dashboard, Billing tally   | Not an Admin item                                 |
| Visits an outside doctor cannot sign | Super Admin             | not built                  | A kind when the visiting consultant plan is built |
| Discharge, insurance, orders         | not built               | none                       | Each becomes a kind when it is built              |

**Adding a kind** (the same every time): one count address in the API with its permission, branch scoped, leaving out the
caller's own requests; the web route allow-list; one entry in `config/notifications.ts` (module `IPD`); words in
`staff-copy/notifications.ts`; a test. Feed the dashboards and the bell from **one** API function so the numbers always
agree. No migration for counting. Web parts use existing components and `tokens.css` colours only.

## Tables and migrations

All new files after `20261230110000`. New tables: forced RLS, the IPD grant pattern, HQ nothing. No new permission code
or database role.

| Step | Change                                                                                                                                                                                                                |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0, 1 | None.                                                                                                                                                                                                                 |
| 2    | `ipd_cancel_requests` (SELECT, INSERT, UPDATE of the decision columns; no delete; one waiting request per admission), its guards and commit-time checks.                                                              |
| 3    | **Shared table** `refund_requests`: `direct`, the two CHECKs, new versions of the insert and update guards, the new commit-time trigger, the permission function. Every function's `search_path` ends with `pg_temp`. |
| 4    | `ipd_settings`: the limit column, and the limit check added to the insert guard.                                                                                                                                      |

## Permissions

| Action                                     | Existing code                                    |
| ------------------------------------------ | ------------------------------------------------ |
| Ask to cancel                              | `ipd.admissions.create`                          |
| Approve or decline a cancel; cancel direct | `ipd.setup.write`                                |
| Ask for a refund                           | `ipd.refunds.request`                            |
| Approve another person's refund            | `ipd.refunds.approve`                            |
| Refund alone                               | `ipd.refunds.approve` **and** the Admin role     |
| Set the limit                              | the Super Admin role (a role check, no new code) |

## Risks to the money rules

| Risk                                                            | Guard                                                                                |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| The one-person path leaks to an ordinary request or an OPD bill | The two CHECKs, the frozen flag, the database function; OPD refund tests unchanged.  |
| An Admin becomes the Super Admin and removes the limit          | Step 0. Test in a one-branch hospital: an Admin cannot edit or take over one.        |
| An Admin approves their own request with a second account       | Question 6.                                                                          |
| A limit is beaten by splitting                                  | Counted over the admission, inside the admission's lock.                             |
| Cancel approved although a deposit arrived meanwhile            | Same checks at approval, under the lock; the database refuses it for deposits.       |
| Ask, approve and direct cancel at once                          | One lock order (admission first); one waiting request (unique index); two-way tests. |
| The database's permission check and the app's drift apart       | A test that compares them for each role and scope.                                   |
| A pressed-twice direct refund pays twice                        | Request key on the request; a repeat returns the same answer.                        |

## Tests

- **Database** (owner and app logins): RLS and grants on the new table; requester cannot decide; `CLOSED` on a live
  admission refused; a direct row by a receptionist, a custom role, another branch's Admin, or on an OPD bill refused;
  flag cannot be flipped; a direct row inserted and left waiting does not commit; the limit; a split refund.
- **API:** step 0; ask, approve, decline, blockers appearing meanwhile, ask and direct cancel at the same moment; direct
  refund by each role, against a waiting request, replayed; who may set the limit; counts per branch and permission.
- **Existing tests that must still pass unchanged:** the OPD refund specs and `ipd-refunds.endpoints.spec.ts`. The test
  that lists tables pointing at an admission gains one line, on purpose.
- **Web:** the windows, the limit box, the Approvals screen for each right, the bell and dashboards. Postman collections.
- **Activity log:** new write routes need their sentences, and the new actions their words. An action containing
  "CANCEL" is filed as a removal by the database, so name the request action with care.

## Order of small steps (one branch and PR each; 0, 2, 3 and 4 stop for your review)

0. Only a Super Admin may edit, switch off or change the roles or email of a Super Admin.
1. Deposit refunds in the bell and dashboards, from one function. No migration.
2. Cancel requests, their card and their count.
3. One-person refund with its flag (money and shared-table review before building and before merging).
4. The limit and its box.

## Build order across the plans

1. Step 0 here and money guards step 1 (both security). 2. Money guards steps 2 to 4. 3. Approvals. 4. Procedure items.
2. Money guards step 5. 6. Visiting consultant. Billing can go at any time (its steps 1 and 2 before procedure step 6).
   Several plans change the same database functions: always copy a function from the newest migration that defines it, keep
   every earlier rule, and end its `search_path` with `pg_temp`.
