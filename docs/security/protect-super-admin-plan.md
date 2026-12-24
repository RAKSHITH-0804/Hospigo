# Plan: protect the Super Admin and Admin accounts

24 December 2026. **Plan only: no code is changed, no migration is written.** Everything here comes from reading the
code; nothing was tried. Read "Answer these first", then say "approved" or what to change.

## The problem

An Admin whose `user.write` covers **every branch** may edit anyone, the Super Admin included. In a one-branch hospital
that is every Admin. They change the Super Admin's email (`PUT /staff/:id` with only `email`), use "Forgot password",
and receive the link. Only one staff route, "Send reset link", checks that the target is a Super Admin.

The same Admin can also:

- switch a Super Admin off or demote them when a second one exists, and switch a switched-off one back on;
- send the activation link of a not-yet-activated Super Admin to a new address;
- create or promote another Admin;
- **prepare a future Admin:** make or take an account with their own email, set its password, put the real email back,
  and wait for the Super Admin to promote it. They still know the password.

## Answer these first

1. **What may an Admin do to another Admin?** See them, and nothing else: no edit, email, roles, branches, off or on,
   reset or activation link. Only the Super Admin does. (recommended)
2. **Is a custom role that holds `user.write` or `role.write` an "Admin"?** Then only the Super Admin gives it, changes
   it in any way, or manages the people who hold it. (recommended: yes, or rule 2 has a side door)
3. **May a Super Admin add, edit and switch off another Super Admin?** (recommended: yes; keep two in each hospital)
4. **When someone becomes an Admin or Super Admin,** end their old password and links, and send a new activation link to
   an address the Super Admin confirms on screen? (recommended: yes) **Changed 24 December 2026:** the address is still
   confirmed, but the password and links end only when the Super Admin ticks "Ask them to set a new password", unticked
   by default.
5. **Block changing your own email on the Staff screen,** so it happens only in My profile, with the emailed code?
   (recommended: yes)
6. **Should My profile also ask for the current password** before an email change, and write to the old address?
   (recommended: yes; today someone at an unlocked computer can take the account)
7. **Cancel unused links and end sessions** when an email or password changes or a person is switched off? Your own
   change keeps the session you are using. (recommended: yes)
8. **A Super Admin or Admin who is also a doctor:** may an Admin change their printed details or signature?
   (recommended: no. Their timings and leave stay open to Admins: that is running the clinic, not the account)
9. **Does a Super Admin who never set their own password count** as the second one? (recommended: no)
10. **Database rules for rules 1 and 2 as well,** not only for the last Super Admin? (recommended: yes, step 5)
11. **An Admin can still take over an ordinary account** (change a doctor's email, then sign in as that doctor). Your
    rules do not cover it. Write to the old address whenever someone else changes your email? (recommended: yes)

## How it works today

| Fact                                                                                                           | Why it matters                                                        |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| "Hospital-wide" means a permission held on every active branch. It is not a role.                              | Protection tied to it lets a wide Admin act like the Super Admin.     |
| `manageable()` answers "yes" for anyone when the caller is wide.                                               | The check most staff routes rely on never looks at who the target is. |
| What stops an Admin giving the Super Admin role is only that the role holds `role.write`, which Admin lacks.   | An accident of the permission lists, not a rule.                      |
| The edit form sends the email on every save, and the server records that as an email change.                   | New rules must compare the values, or every save looks like a change. |
| Changing an email ends no session and cancels no unused link. A link does not remember the address it went to. | A link taken before the address is put right still works.             |
| The last Super Admin check counts, then writes, with no lock.                                                  | Two Super Admins switching each other off at once can leave none.     |
| The database lets the app's login change any column of `users`, roles and role assignments of its hospital.    | A route that forgets the check is not caught.                         |
| A refusal is logged without saying whom it was aimed at, in words like "self" or "not found".                  | Rule 5 is not met.                                                    |

## Who is who (the new rule)

Decided from the **roles a person holds**, read inside the same transaction, never from "covers every branch".

| Level         | Who                                                                            | Who may change them                          |
| ------------- | ------------------------------------------------------------------------------ | -------------------------------------------- |
| Super Admin   | holds the Super Admin role (even while switched off)                           | a Super Admin; themselves for name and phone |
| Admin         | holds the Admin role, or a role with `user.write` or `role.write` (question 2) | a Super Admin; themselves for name and phone |
| Everyone else | any other person                                                               | as today (Super Admin, or an Admin in scope) |

- Own email: only in My profile. Own roles, branches, status and reset link: refused as today.
- A role that holds either code **before or after** an edit is changed only by a Super Admin, so nobody can strip the
  code to make a protected person ordinary.
- "Email changed" means the new value differs from the stored one, ignoring case.

## Where to enforce it

|        | A. API only                                      | **B. API first, then database backstop (recommended)** | C. Database only                |
| ------ | ------------------------------------------------ | ------------------------------------------------------ | ------------------------------- |
| Speed  | Fastest.                                         | The fix ships first; the database follows.             | Slow.                           |
| Safety | One forgotten route opens it again, as happened. | A forgotten route is still refused.                    | No clear message to the person. |

One guard, in one file, used by every route below. A test lists every account route, so a new one without the guard
fails. The guard runs **before** other checks, so the log never says "duplicate email" for an attack.

## Every route and screen

**P** protected person (only a Super Admin changes a Super Admin or Admin) · **G** only a Super Admin gives, takes or
edits an Admin-level role · **O** own account, from the sign-in token · **L** one active Super Admin remains · **K**
unused links cancelled and sessions ended · **H** Indigo HQ login only.

### Staff and roles (Administration → Staff, Roles)

| Route                                | Changes                             | Protected today by                                                   | Planned               | Database rule          |
| ------------------------------------ | ----------------------------------- | -------------------------------------------------------------------- | --------------------- | ---------------------- |
| `GET /staff`, `GET /staff/options`   | nothing (drives the buttons)        | scope; `editable` is true on a Super Admin                           | P, G in the answer    | none                   |
| `POST /staff`                        | new account, roles, activation link | wide caller may give system roles                                    | **G**                 | G                      |
| `PUT /staff/:id`                     | name, email, phone, roles, branches | scope; own roles refused; last-SA on demotion                        | **P, G, O, L, K**     | P, G, L                |
| `POST /staff/:id/deactivate`         | status, sessions                    | scope; not yourself; last-SA                                         | **P, L, K**           | P, L                   |
| `POST /staff/:id/reactivate`         | status                              | scope only                                                           | **P**                 | P                      |
| `POST /staff/:id/resend-invite`      | activation link                     | scope; not yet activated                                             | **P**                 | none (link)            |
| `POST /staff/:id/reset-password`     | reset link                          | Super Admin target answers "not found"; 1 hour after an email change | **P**, clear answer   | none                   |
| `PUT /staff/code-format`             | staff code pattern                  | `hospital.settings.write`, every branch                              | unchanged             | none                   |
| `GET /roles…`                        | nothing                             | `role.read`                                                          | says which are locked | none                   |
| `POST`, `PUT /roles…`, de/reactivate | what a role may do                  | `role.write`, every branch; system roles refused                     | **G**                 | G; system roles frozen |

### Doctor screens (Settings → Doctors)

| Route                                                   | Changes               | Protected today by          | Planned                    |
| ------------------------------------------------------- | --------------------- | --------------------------- | -------------------------- |
| `GET /doctor-profiles`                                  | nothing               | `opd.doctors.read`          | says which rows are locked |
| `PUT /doctor-profiles/:id`, `/:id/signature`, `/remove` | details and signature | `opd.doctors.write`, branch | **P** (question 8)         |
| `…/availability`, `…/leave` for another doctor          | timings and leave     | `opd.doctors.write`, branch | unchanged (question 8)     |
| `/doctor-profiles/me…`                                  | own details           | O                           | unchanged                  |

### Own account (My profile, change password)

| Route                                       | Changes            | Protected today by                   | Planned                                |
| ------------------------------------------- | ------------------ | ------------------------------------ | -------------------------------------- |
| `PUT /account/me`, `/account/photo`         | name, phone, photo | O                                    | unchanged                              |
| `POST /account/email/request`, `confirm`    | own email          | O; code to the new address           | current password, notice, **K** (6, 7) |
| `POST /account/password/request`, `confirm` | own password       | O; code to own mailbox; sessions end | **K**                                  |
| `POST /auth/change-password`                | own password       | O; current password; sessions end    | **K**                                  |

A wrong current password uses the same counter and lockout as change-password, and is logged.

### Sign-in, links and sessions

| Route (screen)                                                     | Changes      | Protected today by                           | Planned                                            |
| ------------------------------------------------------------------ | ------------ | -------------------------------------------- | -------------------------------------------------- |
| `POST /auth/forgot-password`                                       | sends a link | public, rate limited, to the address on file | unchanged; safe once P holds the address           |
| `POST /auth/reset-password`, `/auth/activate`                      | password     | one-use token, expiry, person active         | a cancelled or used link is refused and logged     |
| the mail job that writes the link                                  | a new link   | reads the address, then writes the token     | does both in one locked step, so **K** cannot miss |
| `/auth/hospital/login`, `refresh`, `switch-branch`, `logout`, `me` | own sessions | password or own token                        | unchanged                                          |

Another person's sessions end only through switching off, removing a branch, or an HQ password reset.

### Indigo HQ, uploads and scripts

| Route                                                  | Changes               | Protected today by                                        | Planned                      |
| ------------------------------------------------------ | --------------------- | --------------------------------------------------------- | ---------------------------- |
| `POST /indigo/hospitals` and `…/super-admins`          | first Super Admin     | H                                                         | unchanged                    |
| `POST …/super-admins/:userId/reset`                    | password, switches on | H; database function                                      | **K**, done by the API first |
| HQ staff upload (`…/imports`)                          | new ordinary staff    | H; refuses Super Admin, Admin and both codes; never edits | unchanged, keep its test     |
| HQ branch add or switch off                            | who counts as wide    | H                                                         | no effect once P uses roles  |
| `send-activation` script                               | queues a link         | run by hand; uses the app's login                         | unchanged                    |
| Seeds, upgrade scripts                                 | accounts and roles    | run by hand                                               | unchanged                    |
| HQ's own accounts (`/indigo/employees…`, `/auth/hq/*`) | Indigo people         | H; a hospital user cannot reach them                      | unchanged                    |

**Web route handlers** (`app/api/staff/…`, `app/api/auth/…`) only pass requests on. They protect nothing.

**HQ reset and links:** the database function cannot touch links, so the API cancels them in the hospital first, and
does not reset if that fails. No grant is needed.

**If an address was already stolen** (no new feature needed): a second Super Admin corrects it. With only one, HQ issues
a one-time password, the owner signs in with the address HQ shows, and changes it in My profile (the code goes to the
new address).

## Activity log (rule 5)

- A refusal answers **409** with a named reason (`SUPER_ADMIN_PROTECTED`, `ADMIN_PROTECTED`,
  `ONLY_SUPER_ADMIN_MAKES_ADMIN`, `OWN_EMAIL_IN_PROFILE`, `LAST_SUPER_ADMIN`). One refusal, one line.
- A protected person the caller can **see in their list** gets that reason, even where today's scope check answers "not
  found" first. Another branch or hospital still answers "not found".
- The line holds the actor's name and role, and the target's **staff code** in the Record column. No name, email or
  phone. Example: "Tried to change a staff member. Refused: only the Super Admin may change a Super Admin."
- Words are added for every staff and role reason that prints as a code today (self, inactive, email just changed, not
  allowed, system role, role in use and others).
- A bad link for a known account writes a "Not signed in" line, only after its secret is checked. It cannot tell
  "cancelled" from "already used". The public answer stays the same.
- A hidden button sends nothing, so it writes nothing.

## Screens

- **Staff list:** on a locked row an Admin sees no buttons, and "Only the Super Admin can change this person".
- **Add and edit form:** Admin-level roles cannot be ticked by an Admin, with the reason. Your own email is read only:
  "Change your email in My profile". Promoting someone asks to confirm the address (question 4).
- **Roles and Doctors screens:** locked rows have no edit, switch or signature buttons.
- **My profile:** a current password box for email changes.
- Old sentences that become wrong are changed ("Ask another Admin", "Outside your branches", "Only a hospital-wide
  Admin can give this role"). Colours from `tokens.css` only.

## Tables, migrations, permissions

No new permission code. **No database role or grant change.**

| Step | Change                                                                                                    |
| ---- | --------------------------------------------------------------------------------------------------------- |
| 1-3  | None. Links are cancelled by marking them used, which the app may already do.                             |
| 4    | One migration: the last Super Admin check.                                                                |
| 5    | A new setting that tells the database who is acting (code only), and one migration of before-write rules. |

**Step 4, the last Super Admin.** It runs only when a write **takes away** a Super Admin (switched off, role removed,
branch membership removed), never on sign-in, password or new people. It takes a per-hospital lock, then counts active
Super Admins who have set their own password and can sign in at an active branch (question 9). The API uses the same
count and lock. It refuses stricter isolation levels and freezes the system roles (code, system flag, switched on).

**Step 5, rules 1 and 2** on `users`, `role_assignments`, `role_assignment_branches`, `user_branches`, `roles`,
`role_permissions`. They judge only writes to a protected person or to an Admin-level role:

- the person themselves: name, phone, email, password fields, last sign-in; never status or staff code;
- nobody signed in (reset, activation): password fields and last sign-in only;
- ordinary people are not judged, so HQ upload and hospital setup keep working.

Lock order: the hospital lock first, then the person's row. Each database refusal carries a code word that the API turns
into the same 409 and words. Links and sessions are protected by the API only: the database cannot see who asked for a
mail job.

All rules apply to the app's login only; the owner login stays the recovery door. New functions end `search_path` with
`pg_temp`. **Limit:** the database believes the user id the app sends. It catches a forgotten check, not someone who
holds the app's database password.

## Going live (with step 1, before the merge)

1. Ask each hospital's Super Admin to confirm every Super Admin and Admin account and its email. The activity log
   cannot show this: every past save counts as an email change.
2. Cancel all unused hospital links.
3. For any account that is wrong or unknown: correct the email, set a new password, end its sessions.

## Risks

| Risk                                                        | Guard                                                                |
| ----------------------------------------------------------- | -------------------------------------------------------------------- |
| A hospital is locked out (one Super Admin, lost mailbox)    | Keep two; HQ one-time password.                                      |
| Admins who help each other today can no longer do so        | This is the rule. Each can still use Forgot password for themselves. |
| A person is promoted while an Admin is editing them         | Hospital lock, then the person's row, then read their roles.         |
| A database rule blocks sign-in, reset, upload or onboarding | A test for each with the rules on.                                   |
| The API and database rules drift apart                      | One table of cases run against both.                                 |

**Not fixed by this plan:** anyone who knows the access code and an email can keep that account locked for 15 minutes at
a time by typing wrong passwords. Worth a separate change.

## Tests

People needed: a wide Admin (one-branch hospital, and an every-branch Admin in a two-branch one), a one-branch Admin,
and a custom user-manager. Today's tests never act as a wide Admin against a Super Admin.

- **API, each refused, nothing changed, no mail, one log line:** an Admin against a Super Admin: name, email, phone,
  roles, branches; switch off; switch on; activation link; reset link; doctor details; signature; remove signature. The
  same against another Admin. An Admin adds or promotes to an Admin-level role. A role-maker adds or **removes** those
  codes, or switches such a role. Own email on the Staff screen. A wrong current password. A cancelled link. A password
  or session from before a promotion. Two Super Admins switching each other off at once.
- **API, still allowed:** the Super Admin does all of it to an Admin; an Admin manages ordinary staff; saving your own
  name and phone; editing a phone number keeps sessions and links; sign-in, Forgot password, HQ upload and HQ reset.
- **Addresses with `_` and `%`** cannot match another person at sign-in or Forgot password (not checked yet).
- **Existing tests that change on purpose:** in `staff.endpoints.spec.ts` the last-Super-Admin test (a
  non-Super-Admin demotes one today) and the four that expect "not found"; the email tests in
  `account.endpoints.spec.ts` and `account.spec.tsx`; requests 56 to 58 of the staff Postman collection.
- **Database:** each rule as the app login; the owner login still works.
- **Web:** locked rows and their note, disabled role ticks, read-only own email, promotion confirm, current password
  box, each refusal sentence on the screen and in the activity log.
- A Postman collection that shows each refusal.

## Order of small steps (one branch and PR each; every one stops for your review)

1. **Close the takeover:** the guard on every `/staff` route (P, G, O, L with a lock), compare emails, the promotion
   rule, the Staff screen, log words, the go-live check.
2. Roles and doctor screens (G, P).
3. Links, sessions and own email (K), including the mail job and HQ reset.
4. Last Super Admin in the database.
5. Database rules for rules 1 and 2.
