# Decisions, Pharmacy P1-0 (scaffold, roles and access)

Branch: `feature/pharmacy-scaffold`, from `develop` at `d577a69` (merge of PR #68). Plan: `docs/modules/pharmacy/Hospigo_Pharmacy_Module_Plan_Revised.pdf` (approved 3 Dec 2026). One branch, one PR. No table, no migration.

## What was built

1. **15 permission codes** in `apps/api/prisma/seeds/modules/pharmacy.ts` (the only place): `pharmacy.inbox.read`, `dispense.write`, `sales.write`, `customers.read`, `prescriptions.print`, `stock.read`, `stock.receive`, `stock.adjust`, `stock.writeoff`, `stock.audit`, `masters.read`, `masters.write`, `returns.approve`, `reports.read`, `settings.write`.
2. **Two starting sets** (Pharmacist, PharmacyAdmin) as role templates in `apps/api/src/modules/pharmacy-stock/pharmacy-roles.ts`, added to `ROLE_TEMPLATES` with the approved one-line spread in `staff.config.ts`. Role templates are lists of ticks a SuperAdmin starts from; no code checks a role name. Assignment per branch is the existing role assignment (scope BRANCH).
3. **`pharmacy-stock` API module**, health route only: `GET /pharmacy/health`, needs the module switch (`PHARMACY`) and `pharmacy.stock.read`. Module off answers `403 MODULE_OFF` through the existing `PermissionGuard`, for everyone including Super Admin.
4. **Web:** `/app/pharmacy` is an empty home (page header and an honest empty state, no tiles) with the module switch and a "holds any `pharmacy.` permission" guard in its layout. All words are in `config/staff-copy/pharmacy.ts`. The sidebar entry carries `permissionPrefix` (`config/modules/pharmacy.ts`), and `shellNavFromEnabledModules` hides it from anyone without a Pharmacy permission.
5. **Landing (4a).** How it worked before: sign-in always went to `/app` (the dashboard). There was NO role-based landing. Now sign-in goes to `/app/landing`, a page that redirects at once: staff whose permissions are ALL `pharmacy.*` (and Pharmacy is on for the branch) go to `/app/pharmacy`, everyone else to `/app`. The rule is the pure function `landingPathFor` in `lib/auth/landing.ts`. HQ is unchanged. No new login page. The Dashboard link and a direct `/app` visit still work for everyone.

## Decisions that were not in the task

- **Permission code names** follow the OPD style (`pharmacy.<area>.<action>`). The plan's "view medicines" is `masters.read`; "edit medicines and suppliers" is `masters.write`. `stock.audit` is PharmacyAdmin only, as the plan says for adjustments, write-offs and audits.
- **Health route permission** is `pharmacy.stock.read`. A person holding only, say, `prescriptions.print` (a receptionist) sees the Pharmacy menu and an empty home, but the health route is closed to them. Each later screen and route will use its own code.
- **`shellNavFromEnabledModules(modules, permissions?)`:** the new second argument is optional so existing callers and tests keep working; the staff layout always passes it.
- **Existing test changed on purpose:** `staff.endpoints.spec.ts` lists the role templates; it now lists `PHARMACIST` and `PHARMACY_ADMIN` too.
- **Starter set lists live in `src/modules/pharmacy-stock/`**, not in `prisma/seeds`, because production code in `src` does not import the seeds folder. A test proves the PharmacyAdmin set equals the whole Pharmacy catalog, so a new code cannot be forgotten.

## Access rules and the tests that prove them

| Rule                                                                   | Proof                                                                                                                                                                                                        |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No new login page; Pharmacy-only staff land on the Pharmacy home       | `lib/auth/landing.spec.ts` (5), `app/app/pharmacy.spec.tsx` (landing redirects)                                                                                                                              |
| Super Admin and Admin get every Pharmacy code                          | `pharmacy-access.endpoints.spec.ts`: both system roles hold all 15 in a new hospital                                                                                                                         |
| ... in an existing hospital                                            | same spec: codes removed from the system roles, `ensureSystemRolesForTenant` restores them. the upgrade script `roles:upgrade` does that for existing hospitals (see below).                                 |
| Branch Admin only for his own branches                                 | same spec: 200 in his branch, refused with a token naming another branch                                                                                                                                     |
| Module off: no menu entry, `MODULE_OFF` for everyone                   | same spec (branch off, hospital never had it, hospital-restricted, Super Admin each time); web layout test; nav test                                                                                         |
| A Pharmacist cannot call OPD billing, patient, doctor or refund routes | same spec: 13 real routes answer 403 for Pharmacist and PharmacyAdmin, plus a scan of every route in the app: only routes under `/pharmacy` ask for a Pharmacy code, and the starting sets hold nothing else |
| Sidebar shows Pharmacy only with a Pharmacy permission                 | `config/modules/pharmacy-nav.spec.ts` (5)                                                                                                                                                                    |
| Test users                                                             | Pharmacist, PharmacyAdmin, Super Admin, Branch Admin (own and other branch), receptionist with no pharmacy permission, person with no role, module off (branch and hospital)                                 |

## Self-review (skeptical pass)

| Attack                                                        | Covered?                                                                                                    |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Wrong branch (Branch Admin names a branch he does not hold)   | Yes (refused)                                                                                               |
| Wrong tenant (hospital B uses Pharmacy)                       | Yes (MODULE_OFF, the other hospital's id is not in the body)                                                |
| Module switched off by Indigo, or restricted by the hospital  | Yes, both                                                                                                   |
| Missing permission (receptionist, no role)                    | Yes (plain 403, no `MODULE_OFF` hint)                                                                       |
| No token                                                      | Yes (401)                                                                                                   |
| Expired or old token, replay, two requests at once, bad input | Not new: the global `AuthGuard` is unchanged, and the route is read-only with no input and no state         |
| Pharmacist reaches OPD, patients, doctors, refunds            | Yes (13 routes and a whole-app scan)                                                                        |
| Open redirect through the landing page                        | None: it redirects only to two fixed paths and needs a hospital session                                     |
| Web guard bypassed by typing the address                      | Layout redirects; and the API decides every call anyway                                                     |
| A role given Pharmacy codes in a hospital without the module  | Possible and harmless: every route answers `MODULE_OFF`. Not blocked in the roles screen (not changed here) |
| Existing real hospitals never receive the codes               | Closed by the upgrade script (see below)                                                                    |

Verdict: the new code is safe to approve. The one decision (how existing hospitals receive the codes) is answered below.

## Existing hospitals: the upgrade script (decided by Rakshith, built in the follow-up round)

`ensureSystemRolesForTenant` is the only thing that gives a hospital's Super Admin and Admin roles a new permission code, and it runs only for new hospitals and the dev seeds. For a hospital that already exists, the owner script `npm run roles:upgrade -w @hospigo/api` (`apps/api/scripts/upgrade-system-roles.ts`, logic in `src/database/upgrade-system-roles.ts`) does it. No migration is involved.

- **Default is a dry run**: it prints, per hospital and per role, the permission codes it would add, and writes nothing. `--apply` adds them. `--hospital CODE` limits the run to one hospital.
- **System roles only** (Super Admin and Admin, found by their system code); custom roles are never read or changed.
- **Only adds.** A missing role-permission row is created; nothing is removed, and a row that exists (even switched off) is left as it is. The same exclusion lists as `ensureSystemRolesForTenant` decide what each role may hold.
- **Safe to run twice**: the second apply reports nothing and adds nothing. One transaction per hospital.
- **Audit** (`system.roles.upgrade`, one entry per hospital) carries permission codes only, no values and no person.
- A hospital whose system role is missing is reported with a warning and is not repaired.
- **Tests** (`src/database/upgrade-system-roles.spec.ts`, 7): dry run changes nothing; apply adds exactly the missing codes with an audit entry of codes only; a second apply is a no-op; a custom role is untouched; another hospital is unaffected by a run limited to one hospital; never removes or switches a row; unknown hospital code refused and a missing system role warned about.
- **Run step:** `docs/guides/staging-checklist.md` (Deploy order, after the seed) and `docs/guides/new-hospital-runbook.md` (section 6).

## Follow-up round (after the P1-0 approval)

1. **Upgrade script** as above.
2. **Landing uses a replace redirect.** `/app/landing` calls `redirect(path, RedirectType.replace)`, so it leaves no history entry. Proved by `e2e/pharmacy-landing.spec.ts` (5 browser tests): from the Pharmacy home, a visit to `/app` and then `/app/landing` ends on the Pharmacy home, Back goes to `/app` (not the landing page), Forward goes to the Pharmacy home, and Back from a fresh sign-in leaves the application without showing the landing page or looping. A unit test checks the redirect type.
3. **Demo logins** in a Pharmacy-owned seed file (`apps/api/prisma/seeds/pharmacy-dev.ts`, called by `seedDevTenants` for a demo hospital with Pharmacy on, today `DEMO_NORTH`). `pharmacist1@demo-north.example.test` and `pharmacyadmin1@demo-north.example.test`, access code `demo-north-main`, password `SEED_STAFF_PASSWORD` (same as the other staff). Their roles are made from the same starting sets as the role templates. Listed in `docs/guides/dev-accounts.md`.
4. **Browser and Postman runs.** `npm run e2e:fresh`, the isolated stack, then the whole browser suite: 100 passed, 10 skipped (the opt-in screenshot specs), 0 failed. Postman `hospigo-p1-0-pharmacy-access` (reseeded first, Newman against the isolated stack): 14 requests, 16 assertions, 0 failed. The collection now also logs in the demo Pharmacist and PharmacyAdmin and checks that they reach no patient, doctor, refund or report route.
5. **Web test baseline measured, not derived:** clean `develop` (`d577a69`) in a separate worktree: 2042 tests, 179 suites. (The earlier derived figure, 2043, was one too high.)

## Sidebar rule for every module entry (decided by Rakshith, built in the second follow-up)

A sidebar module entry shows only when the module is on for the branch AND the person holds at least one permission that belongs to the module. The prefix of each module's codes is in its own nav config (`config/modules/opd.ts`: `opd.`, `config/modules/pharmacy.ts`: `pharmacy.`), the check is in `shellNavFromEnabledModules`, and no role name is used anywhere.

- **What changed for people:** a Pharmacist no longer sees "OPD queue"; anyone with no `opd.*` permission loses the OPD entry (opening it only ever showed the no-access message, and the API refused every call). Super Admin, Admin, Doctor, Nurse and Receptionist hold `opd.*` and see exactly the same entries as before.
- **Modules with no permission codes yet** (IPD, Lab, Radiology, Online booking: placeholder pages) cannot have a prefix, because nobody can hold a code that does not exist; hiding them would hide them from the Super Admin too. They stay on the module switch alone and count as the "shared entries" every user sees. A test (`config/modules/nav-permissions.spec.ts`) reads the API catalog and fails the day one of these modules gets its first code without declaring its prefix, so the rule cannot be forgotten. A Pharmacist at `DEMO_NORTH` therefore still sees "IPD wards" (module on there), a placeholder.
- **Tests:** `nav-permissions.spec.ts` (9): Super Admin and Admin see all six entries; Doctor, Nurse and Receptionist (taken from the real role templates) see OPD and the shared entries, no Pharmacy; a Pharmacist sees Pharmacy and the shared entries, not OPD; a role with no permission for a module does not see it; a module that is off is never shown; every starting set matches the rule; the guard above. Browser: the Pharmacist test asserts OPD queue and Patients are absent, and the receptionist and Super Admin tests assert OPD queue is shown.
- **Existing tests changed on purpose (2):** two fixtures gave a receptionist-like person only patient permissions and expected an OPD entry (`shell-frame.spec.tsx`, `shell.spec.tsx`); they now also hold `opd.queue.read`, as a real receptionist does.

## Not done

- No table, migration, medicine change, stock, billing, print or prescription inbox (P1-1 onward).
- The Pharmacy home was not opened at phone, tablet and wide widths: it uses the same page header and empty state as the other pages, with no fixed sizes.
