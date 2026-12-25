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

## Promotion does not force a new password (24 December 2026, changes question 4)

Rakshith: the Super Admin is asked, with a box that is **unticked**: "Ask them to set a new password (tick this if an
Admin created or edited this account)". The address is still confirmed (`confirmEmail`, 409 `CONFIRM_ADDRESS`).

- Ticked (`askNewPassword: true`): as before, password, links and sessions end and an activation link is sent.
- Unticked: password and unused links stay. The person is still signed out (their token number goes up), so an old
  token cannot carry new rights.
- Changing someone's address cancels their unused links in that save, promotion or not: they went to the old one.
  (This part of step 3 was brought forward because review found an old link surviving a later promotion.)
- The log line holds `newPassword` true or false and the screen says which.
- What this gives up: with the box unticked, an Admin who made the account and knows its password can sign in as the
  new Admin or Super Admin. The wording on the box is the only guard.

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

## Step 2: roles and doctor screens (24 December 2026, branch feature/protect-super-admin-2-5)

- A role that holds `user.write` or `role.write` is made, changed, switched off or on by a Super Admin only. New
  refusal `ADMIN_ROLE_PROTECTED` for a role that already holds one; `ONLY_SUPER_ADMIN_MAKES_ADMIN` for adding one.
- Role writes run under the same hospital staff lock as `/staff`, so a role cannot change while it is being given. The
  same check as on `/staff` refuses a caller with no password of their own.
- Adding an Admin code to a role people hold: everyone who was ordinary until then is signed out (token number up,
  sessions ended). Password and links are kept, as for a promotion without the tick. No address is confirmed; the
  Roles screen warns before saving. Removing the code signs nobody out: rights are read on every request.
- Doctor details and signature of a Super Admin or Admin: that person or a Super Admin. Timings and leave stay open.
  The check runs inside the saving transaction. It takes the hospital lock but **no lock on the person's row**: that
  lock deadlocked with the doctor saving their own details (found by the existing test).
- `GET /roles` answers `locked` per role and `canMakeAdminRoles`; `GET /doctor-profiles` answers `locked` per doctor.

## Step 3: links, sessions and own email

- Every change of a hospital password cancels all unused links: activation, reset link, forced change, change
  password, My profile, promotion with a new password, Indigo's Super Admin reset. The same for Indigo people's own
  reset links (their change password and the HQ staff reset).
- The mail job and every such write take one lock per person (`lockLinks`), so a link being written at that moment is
  cancelled too.
- Indigo reset: the links are cancelled through the hospital's own database door in a transaction that stays open
  around the reset. If cancelling fails there is no reset; a refused reset undoes the cancelling. No grant change.
- Switched off: links cancelled. Switched on again: token number up, sessions ended, links cancelled, so nothing from
  before comes back.
- Address changed on the Staff screen: links cancelled, the person signed out everywhere, the old address told.
- Own address in My profile: the current password first (same wrong-try count and lock as change password, 400
  `WRONG_PASSWORD`). Other sessions end, links are cancelled, the old address is told. The session that made the
  change is kept: the web server sends its refresh token from `/api/auth/email-change-confirm` (the cookie is only
  sent under `/api/auth`). Without it every session ends. The token number is **not** raised here, so another device
  keeps its access token for up to 15 minutes.
- An emailed code is tied to the token number: after a new password, a promotion or an address changed by someone
  else it is dead. A password code is also tied to the address it was sent to (only a hash is kept), because your own
  email change leaves the number as it is.
- The Staff screen's change and switch off or on take the person's link lock before their row, so a link being used at
  that moment finishes first instead of deadlocking.
- Indigo reset, when its transaction fails after the new password is saved: the links are cancelled once more in a
  second short transaction and the one-time password is still shown.
- A link that is cancelled, used, expired or belongs to a switched-off person writes a "Not signed in" line
  (`AUTH_LINK_REFUSED`, staff code), only after its secret is checked.
- The notice to the old address goes straight to the mail server (an address never goes into the queue) and is not
  waited for. A failed notice is only in the server log.

## Steps 4 and 5: the rules in the database (25 December 2026, same branch)

Two migrations, no grant, role or policy change.

- `20261231110000_keep_one_super_admin`: a deferred check, at COMMIT, on writes that take a Super Admin away
  (switched off, password taken away, role off, moved or narrowed, branch membership off). It takes the same
  per-hospital lock as the API, counts as the API does, and refuses repeatable read and serializable. The ready-made
  roles keep their code, system flag and stay on; no other role can be turned into one.
- `20261231120000_protected_account_rules`: before-write rules for rules 1 and 2 on `users`, `user_branches`, `roles`,
  `role_permissions`, `role_assignments`, `role_assignment_branches`.
- `TenantDb` sets `app.actor_user_id` (the id only, empty when nobody is signed in) and turns a database refusal
  (SQLSTATE `HG001`, `HOSPIGO_RULE:<word>`) into the API's 409 `STAFF_CONFLICT` with that word
  (`database/db-refusal.ts`). No new word, so no web change.
- All logic is inside the trigger functions: create-roles revokes PUBLIC EXECUTE on new functions, so a helper
  function would have needed a grant.
- No rules for DELETE: the application has no DELETE right on these six tables; a test fails if one is given back.
- A hospital with no Super Admin yet is being set up (onboarding writes the ready-made roles with nobody signed in),
  so its roles are not judged.
- Rules for new code: a write on these tables by the application must be by a Super Admin, or touch only ordinary
  people and ordinary roles, or be the person's own name, phone, email or password. A job or public route writes
  password fields only for a protected person.
- Not covered by the database: links and sessions (step 3, API only), doctor details and signature (API only),
  a branch being switched off (only Indigo does it, on its own login), and someone who holds the application's
  database password (it names the acting user itself). A non-Super-Admin write with no staff lock that ran at the
  very moment of a promotion could still see the person as ordinary; every API route takes the lock.

## Follow-ups

Closed by steps 2 and 3: a role edit that makes Admins (1), emailed codes after a promotion (2), older links after a
new password (3), an old token after switching off and on (5).

Open:

1. A refresh or branch switch at the very moment of a promotion, or of an email or status change of the same person,
   can fail with a server error (a deadlock; nothing opens). Old.
2. HQ and patient sign-ins have no token number. Changing an HQ person's email leaves their reset links.
3. Parallel wrong passwords can pass the lock count before the lock is set (change password and the email change).
4. The Indigo upload gives ordinary roles without the staff lock: a role that gets an Admin code at that very moment
   could reach the new account without the sign-out (it has never signed in).
5. An activation mail still waiting in the queue after the person has activated makes a fresh link to their address.
6. The Indigo upload of follow-up 4 is now refused by the database if the role got an Admin code before the row was
   written; the remaining window is only a role edit that commits after it.
7. Database: a branch switched off by the application login would not be counted by the last Super Admin check (no
   route does it).
