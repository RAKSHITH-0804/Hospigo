# Decisions: approvals (waiting items, one-person refund, refund alone limit)

[Plan](../ipd/approvals-plan.md). Steps 1, 3 and 4 built 25 December 2026 on `feature/approvals` with all nine
recommended answers. **Step 2 (cancel requests) is not built.**

## Step 2 is blocked

The new table `ipd_cancel_requests` needs a `GRANT` to the application's login. The only grant approved for new
tables overnight was for `ipd_orders`, so no table, count, card or "Ask to cancel" button exists. Answers 1 to 3
(who asks, who decides, an Admin still cancels in one step, nothing is blocked while a request waits) are taken and
wait for that work. Today's one-step cancel is unchanged.

## The nine answers

1 to 3: recommended, not built (step 2). 4: only a ready-made Admin or Super Admin role that holds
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

## Follow-ups (noticed, not fixed)

- Unsigned tally entries of a doctor who is switched off or has left the branch can never be signed (only the
  entry's own doctor signs). They have to be taken back on the patient file; nothing lists them.
- A discharged admission with discounts above its charges could never be put right. The discharge step must not
  allow that state.
- The bell now asks three more addresses every 20 seconds for an Admin, and "discounts above charges" adds up every
  discount of the branch each time. Fine now; an index or a stored flag if a branch grows large.
