# Decisions: protect the Super Admin and Admin

[Plan](../security/protect-super-admin-plan.md). Approved 24 December 2026 with all 11 recommended answers (8: an Admin
may not change a Super Admin's doctor details or signature; 9: a Super Admin who never set their own password does not
count as the second one).

## Step 1: close the takeover

- One guard, `apps/api/src/modules/staff/account-guard.ts`. Writes on one hospital's staff run one at a time (an advisory
  lock), then the person's row is locked, then roles are read.
- A protected person the caller sees in their list is refused with 409 and a named reason. Anyone not in their list is
  still "not found".
- The promotion needs `confirmEmail` in `PUT /staff/:id`, equal to the address the link goes to
  (409 `CONFIRM_ADDRESS`). A switched-off person gets no link.
- A person with no password of their own (invited or just promoted) is refused (401) on `/staff` writes and on their own
  email and password change, whatever token they hold.
- Email lookups escape `_` and `%`: the case-insensitive match treated them as wildcards.
- The safety scan for raw SQL allows the guard's two lock statements.

## Follow-ups (noticed, not built)

1. **An access token issued before a promotion** keeps the new rights on other routes (reading, `/roles`) for up to 15
   minutes, and on `/staff` again if the real owner activates inside that time. Fix: refuse tokens issued before the
   promotion, in the sign-in guard. Needs approval (token handling).
2. **A sign-in or password change already running** while a promotion commits can keep a session, or put back a password.
   Fix: write only if the password hash is still the one that was checked. Sign-in code, needs approval.
3. **Step 2:** adding `user.write` or `role.write` to a role that people hold makes them Admins without the promotion
   rule. Refuse it while people hold the role, or apply the rule to each of them; take the same lock.
4. **Step 3:** emailed codes already requested are not dropped by a promotion; a queued mail job reads the address
   before it writes the link.
