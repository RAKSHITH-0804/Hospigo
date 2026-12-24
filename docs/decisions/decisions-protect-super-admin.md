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

## Old sign-ins (after step 1)

[Plan](../security/old-token-after-promotion-plan.md), approved 24 December 2026: add the columns, and a new password
ends old tokens too.

- `users.token_version` and `auth_sessions.user_token_version` (migration `20261231100000_token_version`, no grant
  change). The access token carries the number as `ver`; a token without one counts as 0.
- The number goes up on a promotion and on every new password, including the Indigo reset of a Super Admin.
- It is read with the check that lets a person in (the password hash, the session), never later.
- Every hospital request checks it, inside `AccessService` when the permissions are loaded, **after** the roles. A route
  that needs only sign-in loads them too. Refused is 401.
- Writes that were already running (forced change, My profile password and email, `/staff`) save only if the number is
  unchanged. The activation and reset mail job holds the person while it writes the link.
- Rule for new code: whatever signs a hospital token or makes a session passes the number it checked; whatever sets a
  password raises it. Forgetting the first refuses the token; forgetting the second leaves old tokens alive.
- A duplicate password confirm that arrives after the first one was saved now gets 401, not "code used" (one account
  test accepts either).

## Follow-ups (noticed, not built)

1. **Step 2:** adding `user.write` or `role.write` to a role that people hold makes them Admins without the promotion
   rule, so their old tokens are not ended either. Refuse it while people hold the role, or apply the rule to each of
   them; take the same lock.
2. **Step 3:** emailed codes already requested are not dropped by a promotion.
3. A new password from My profile, the forced change or the Indigo reset leaves that person's unused reset and
   activation links working, so an older link can still replace the password. Older than this work. Cancel the links in
   the same write (token handling, needs approval).
4. A refresh or branch switch at the very moment of a promotion can fail with a server error (a deadlock; nothing
   opens).
5. Deactivating and reactivating a person within 15 minutes lets their old access token work again.
6. HQ and patient sign-ins have no such number.
