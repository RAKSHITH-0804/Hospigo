# Plan: stop an old sign-in token after a promotion

Status: **approved 24 December 2026 (both questions: yes) and built.** Follow-ups 1 and 2 of
[the step 1 decisions](../decisions/decisions-protect-super-admin.md).

## The problem

The access token only says who you are and which branch. What you may do is read from your roles on every request. So
a token issued **before** a promotion gets the new rights, for up to 15 minutes. A sign-in or password change that is
already running while the promotion saves can also survive it. Step 1 closed only part of this.

## The fix: a version number on the account

Each person gets a number. A token and a session remember the number they were made with. When the account changes
hands, the number goes up, and everything made before stops matching.

A time stamp is not enough: a request that checked the person **before** the promotion can create its token **after**
it, and that token would look new.

### 1. Database (one new migration)

- `users.token_version` and `auth_sessions.user_token_version`, both starting at 0.
- The HQ "reset Super Admin password" function also raises the number (the function is replaced in the new migration).
- No grant or row level security change. Nobody is signed out on deploy: a token without a number counts as 0.

### 2. When the number goes up

A promotion, and every new password: activation link, reset link, forced change, My profile, HQ reset.

### 3. Where the number comes from

It is read **together with the check** that lets the person in, never later:

- sign-in: read with the password hash, then saved on the session and the token;
- refresh and branch switch: the session's number must equal the person's, or the session ends;
- forced change: the new session and token get exactly the number this request wrote, never one read again.

### 4. Where it is checked

- Every hospital request that needs sign-in: the token's number must equal the person's, else 401.
- The permissions are loaded first and the number is read **after** them, so a request cannot pass with an old token
  and then use new roles. This also applies to routes that only need sign-in.
- Cost: one small extra read by id on every signed-in request. Routes that only need sign-in also load the
  permissions first (several of them load these already).

### 5. Writes that were already running

- Forced change, My profile password change and My profile email confirm save only if the number is still the same.
  Otherwise 401 and nothing is saved.
- The mail job that sends an activation or reset link today reads the address first and writes the link later. A
  promotion in between leaves a working link sent to the old address. The job will do both in one transaction, holding
  a lock on the person, so the promotion either cancels that link or the job reads the new address. This closes half of
  follow-up 4.

## Files

`schema.prisma`, one migration, `token.service.ts`, `token.types.ts`, `auth.guard.ts`, `request-context.ts`,
`permission.guard.ts`, `access.service.ts`, `hospital-login.helper.ts`, `auth.service.ts`, `auth-email.service.ts`,
`branch-switch.service.ts`, `account.service.ts`, `staff.service.ts`, `account-guard.ts`, `mail.processor.ts`,
`action-token.service.ts`, the raw SQL safety test (to allow the new lock), their tests, and the docs.

## Tests (written first)

- Old token after a promotion: refused on reading, `/roles` and `/staff`, before and after activation.
- Old token and old session after a reset, activation, password change or HQ reset: refused. New ones work.
- A sign-in, refresh, branch switch, password change or email confirm that runs **while** a promotion is still saving:
  nothing usable is left, and the password and email are not put back.
- A promotion between the role read and the number read: refused, on a permission route and on `/dashboard`.
- A promotion between the forced change's save and its new session: the returned tokens are refused.
- A promotion while the mail job is running: no working link reaches the old address.
- Never promoted: nothing changes. Another hospital's people are not touched.
- Postman collection and a short manual test.

One existing test file changes on purpose: `account.endpoints.spec.ts` reuses tokens after a password change, which
must now be refused. It will sign fresh tokens with the new number and also check that an old one gets 401.

## Risks

- This runs on every request. A mistake would sign everyone out, so all API and web tests must pass.
- After a password change, other tabs and devices are signed out at once, not within 15 minutes. That is the intent.
- No web change is expected: My profile already signs you out after a password change, and the forced change already
  stores the new tokens.

## Not in this plan

HQ and patient sign-in, the token lifetime, steps 2 to 5, role changes that are not promotions, and a rare case where
a refresh at the very moment of a promotion fails with a server error (it happens today and opens nothing).

## I need your answers

1. May I add the two columns and replace the HQ reset function (a migration)? Recommended: yes.
2. Should a new password also end old tokens (not only a promotion)? Recommended: yes.

It would go on this branch, as separate commits after step 1.
