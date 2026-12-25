# Decisions: approvals (waiting items, one-person refund, refund alone limit)

[Plan](../ipd/approvals-plan.md). Steps 1, 3 and 4 built 25 December 2026 on `feature/approvals`, step 2 (cancel
requests) the same day on `feature/approvals-cancel`, all with the nine recommended answers.

## The nine answers

1: who may admit (`ipd.admissions.create`) asks, who may cancel (`ipd.setup.write`) decides. 2: an Admin still
cancels in one step, and a waiting request is then `CLOSED`. 3: nothing is blocked while a request waits. 4: only a ready-made Admin or Super Admin role that holds
`ipd.refunds.approve` refunds alone. 5a: one limit for each branch, set by the Super Admin. 5b: it does not limit the
Super Admin. 5c: all one-person refunds of an admission are added up. 6: already built
([protect the Super Admin](decisions-protect-super-admin.md)), with its step 0 test. 7: both extra kinds. 8: current
branch, own requests left out. 9: IPD and Home dashboards.

## How it works

- **One function** counts what waits (`modules/ipd/ipd-waiting.service.ts`). The three bell routes
  (`GET /ipd/waiting/refunds`, `/discounts`, `/visit-fees`), the IPD dashboard and `GET /dashboard/summary` use it.
- **`refund_requests.direct`** marks a one-person refund. It never changes. The database refuses it unless the person
  making it holds a ready-made Super Admin or Admin role with `ipd.refunds.approve` for that branch, at insert and
  again at approval; it is only ever `APPROVED`, never waiting at commit, never on an OPD bill, within the limit, and
  only in a read committed transaction.
- **The rule is written twice in SQL** (inside the two guard functions) and once in `ipd-refund-alone.ts`. A helper
  function would have needed an `EXECUTE` grant. `ipd-refund-direct-db.spec.ts` compares database and API for each
  role and scope: change all three together.
- **Money equals the request at commit** (`20261231140200`, from the review). The older commit check now refuses a
  request it cannot read (a transaction that changed `app.tenant_id` before `COMMIT` got past it, ordinary approvals
  too), and the check of direct rows compares the refunds with the amount itself.
- **`ipd_settings.admin_refund_alone_limit_paise`**: null no limit, 0 never alone. Own route
  `PUT /ipd/settings/refund-limit`, own box; the amounts form cannot carry it.
- No grant, database role, policy or permission code was added. The existing table grants cover both columns.

## Choices the plan left open

- The Super Admin's one-person refunds count in the admission's total for the Admin. "All one-person refunds of one
  admission" (5c), and it cannot be used to get round the limit.
- The one-person routes ask for `ipd.refunds.approve` only, as the plan's permission table says.
- The same key again answers the same refund only to the same person with the same amount and reason.
- "Discounts above charges" counts posted charges, as the money rules do, on every admission that is not cancelled.
- "Visits with no fee" counts visits (the Times of each entry), asked with the same price rule as signing. It counts
  only the doctors IPD setup lists (profile on, login on, a member of the branch), so the line can be cleared there.
- The IPD dashboard links up to 5 of the discounted patient files by IP number, only for who may open admissions;
  otherwise the admin would know a number and not which files. The Home dashboard gets numbers only.
- On the Home dashboard the inpatient lines are the active branch's also in the All branches view, and say "in this
  branch". The "Attention required" box now shows for them even without the OPD queue.
- The IPD dashboard's refund line now leaves out your own requests (answer 8). The Approvals screen still lists them.
- The split read is logged (`IPD_REFUND_SPLIT_VIEW`), so the window reads it half a second after typing stops.
- The stricter isolation refusal is for direct rows only; ordinary requests are as they were.

## Self-review

Covered by tests, and each protection was removed once to see a test fail: another role (custom, reception, nurse,
other branch, removed, switched off), the other hospital, no token, the Admin's own request, a direct row on an OPD
bill, flipping the mark, a waiting or declined direct row, approval by someone else, the role taken off between the
two writes, the limit split, two presses at once (same key and different keys), two database connections at once, a
stricter isolation level, anyone but the Super Admin setting the limit, a blank limit field, own requests in counts.

Not covered, because the database cannot know it (**for Rakshith to accept or change**):

- Someone holding the application's database login can write a direct row under an Admin's user id (the plan says
  so). `app.actor_user_id` could be compared too; not done, as the plan did not ask.
- The same login can update the limit column. Who may set it is checked by the API only.

## Step 2: cancel requests

### The grant (approved by Rakshith, 25 December, for this new table only)

"select, insert, update of status columns only, no delete, nothing for HQ, forced row security. No other grant or
role change." Every grant statement of `20261231160000_ipd_cancel_requests`, verbatim:

```sql
GRANT SELECT, INSERT ON TABLE ipd_cancel_requests TO hospigo_app;
GRANT UPDATE (status, decided_by, decided_at, decision_note) ON TABLE ipd_cancel_requests TO hospigo_app;
GRANT ALL ON TABLE ipd_cancel_requests TO hospigo_owner;
```

Forced row level security, one policy for `hospigo_app` on `app.tenant_id`, as the other IPD tables. Nothing for
`hospigo_hq`, `hospigo_patient` or `hospigo_security`; no grant on any other object; no function that needs
`EXECUTE`. `ipd-cancel-requests-db.spec.ts` pins the table and column rights of every login.

### How it works

- `POST /ipd/admissions/:id/cancellation-requests` asks. It locks the admission, and when a deposit, discount or
  charge would stop a cancel today it says so and makes no request. One request key, one waiting request.
- Approve and Decline lock the admission first and read the request again, so the same press sent twice at once
  is answered both times and written down once.
- Approve runs `cancelLocked`, the very code of the one-step cancel, in one transaction: admission lock, then the
  request, then the cancel. A refusal leaves the request waiting. The request's reason becomes the cancel reason,
  the approver is who cancelled.
- The database (`20261231160000`): a request starts `REQUESTED` on an admission that is neither cancelled nor
  discharged (row lock); one waiting per admission; the requester never approves or declines (`CLOSED` is exempt);
  at commit `APPROVED` needs a cancelled admission, `CLOSED` a cancelled or discharged one, and a commit that can no
  longer read the admission is refused; a decided row and what was asked never change; no delete or truncate, the
  owner login included; insert and decision only in a read committed transaction.
- **Prisma writes only the four decision columns** (`IpdCancelRequest` has no `@updatedAt`). A field Prisma fills by
  itself would be refused by the column grant.
- **Names say "cancellation".** The database files an action or route with the word `CANCEL` as a removal, so asking
  and deciding use `IPD_CANCELLATION_*` and `/cancellation-requests`. The cancel itself stays
  `IPD_ADMISSION_CANCEL`.
- The Approvals screen opens for `ipd.refunds.approve` or `ipd.setup.write`, and shows only that right's cards.
  `GET /ipd/waiting/cancellations` feeds the bell and both dashboards from the same function as the other counts.

### Choices the plan left open

- A request key (`idempotency_key`), as every other inpatient write has.
- An approval note is optional; a refusal needs one.
- The amount of daily charges to be reversed is shown only with `ipd.charges.read`.
- The patient file (every reader of it) shows the waiting request and the answer, also in its activity list.
- An approval writes two activity lines: the approval and the cancel, so every cancel is found under one action.
- A closed request gets no line of its own: the cancel line stands for it.

### Self-review

Each of these was removed once and a test failed: the column grant, forced row security, the requester check, the
one-waiting index, the ended-admission and starts-waiting refusals, the row lock, both isolation refusals, the
frozen rows, both commit checks and the unreadable-admission refusal, the delete trigger, the API's own-request
check, its blocker check at asking, the same-key comparison, closing on a direct cancel, and leaving own requests
out of the count. Also covered: other roles, no token, other branch, other hospital, module off, two asks, ask
against cancel, approve against direct cancel, approve against decline, a deposit arriving before approval.

Not covered, because the database cannot know it (**for Rakshith to accept**, the same limit as one-person refunds):

- Someone holding the application's database login can write a request or a decision under any user id.
- Someone holding it can cancel an admission by SQL and leave its request waiting. The application always closes it.

Verdict: safe to approve. It needs the migration and both servers restarted together: an API started before the
migration has no table, and one running the old code would cancel without closing a request.

## Later: requests about one order

The same table now also carries requests to cancel one inpatient order:
[the cancel rule](decisions-inpatient-orders.md). The Approvals screen also opens for `ipd.discounts.approve`.

## Follow-ups (noticed, not fixed)

- Unsigned tally entries of a doctor who is switched off or has left the branch can never be signed (only the
  entry's own doctor signs). They have to be taken back on the patient file; nothing lists them.
- A discharged admission with discounts above its charges could never be put right. The discharge step must not
  allow that state.
- **The discharge step** must close (`CLOSED`) a waiting cancel request: on a discharged admission it could be
  neither approved nor declined, and would be counted for ever.
- The bell now asks four more addresses every 20 seconds for an Admin, and "discounts above charges" adds up every
  discount of the branch each time. Fine now; an index or a stored flag if a branch grows large.
