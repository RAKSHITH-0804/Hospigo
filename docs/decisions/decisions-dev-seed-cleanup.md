# Decisions, dev seed cleanup (chore/dev-seed-cleanup)

Branch `chore/dev-seed-cleanup`, from `develop` at `e75854e`. Decided by Rakshith on 3 Dec 2026 after `npm run prisma:seed` put two Demo-named clinics into the development database `hospigo`. No migration, no schema change.

## The problem

Two different seeds both wrote hospitals, and the wrong one ran on the dev database:

- `prisma:seed` ran the **test fixtures** (`DEMO_NORTH`, `DEMO_SOUTH`, "Seed ..." people, "Mock ..." medicines) that Jest, Postman and the browser tests depend on.
- `dev:reset` runs the **showcase** (Nandavana and Sagarika, realistic Indian names), which refuses a database that holds test hospitals.

## What changed

1. **`prisma:seed` is reference data only** (modules, permission codes, upload types, role templates). It creates no hospital, person or patient, in any database, and is safe to run on every deploy.
2. **`prisma:seed-fixtures`** (new) holds the test fixtures. It **refuses any database except `hospigo_test`** (or `hospigo_test_<suffix>`) before a connection is made (`src/config/fixture-seed-guard.ts`). `e2e:fresh` calls it. The Jest rebuild only ever seeded reference data, so it needed no change.
3. **`seedDevPharmacyStaff` left the fixtures.** The browser and Postman tests still need a Pharmacist and a PharmacyAdmin, so `e2e:fresh` makes them in a step of its own, `prisma:seed-browser-people` (`apps/api/scripts/seed-browser-people.ts`, same guard, same emails and `SEED_STAFF_PASSWORD`, display names "Pharmacist North" and "Pharmacy Admin North"). The fixture seed itself creates no Pharmacy login. Tests that used these logins are unchanged: `e2e/pharmacy-landing.spec.ts`, `e2e/pharmacy-medicines.spec.ts`, `e2e/pharmacy-suppliers.spec.ts` and the three Pharmacy Postman collections (only their description text changed).
4. **The showcase (`dev:reset`) grew:**
   - Nandavana has its six modules switched on in both branches (as `hospigo` had them), Sagarika has OPD. The modules of a showcase hospital are now data (`moduleCodes` in `showcase-data.ts`).
   - A Pharmacist, **Lakshmi Prabhu** (Hubballi Main), and a PharmacyAdmin, **Mahesh Shetty** (both branches), made from the role templates at Nandavana, which has Pharmacy on. Emails `lakshmi.prabhu@nandavana.example.org` and `mahesh.shetty@nandavana.example.org`.
   - Five invented suppliers with contact person, phone, email, address, GSTIN and drug licence as realistic-looking text.
   - The 30 realistic medicines carry strength, unit, pack size, a (fictional) maker, a schedule label and a reorder level.
   - The two Indigo people are **Anil Deshmukh** (`anil.deshmukh@indigo.example.org`, HQ Admin) and **Divya Menon** (`divya.menon@indigo.example.org`, HQ Staff). This was a small change (one constant in `showcase-library.ts`, plus the manual guides and the screenshot script that named the old emails). The test fixtures keep their own `hq.admin@` and `hq.staff@` people in `hospigo_test`.
5. **Email convention:** `firstname.lastname@<hospital>.example.org`. `example.org` is reserved by RFC 2606 and can never receive mail, and it contains none of the banned words (the `.test` domain would contain "test", and `demo.com` is a real domain).
6. **Rules and docs:** `CLAUDE.md` and `.cursor/rules/hospigo.mdc` carry the rule (dev databases only through `dev:reset`; fixtures for `hospigo_test` only; no demo, test, dev, mock or seed words in visible data). `docs/guides/dev-accounts.md` is rewritten for the real-named hospitals. `dev-commands.md`, `staging-checklist.md`, `e2e.md`, `postman-run.md` and the new-hospital runbook say `dev:reset`, `roles:upgrade` or `prisma:seed-fixtures` where that is what they mean. `dev-commands.md` has a "Before you reset" checklist.

## Tests

- `fixture-seed-guard.spec.ts`: the guard accepts `hospigo_test` and `hospigo_test_<suffix>`; refuses `hospigo`, `hospigo_demo`, look-alikes, no database, a broken URL and no URL, without showing the password; the two real commands stop before connecting (a refused port proves it); `prisma:seed` does not import the fixtures; the fixtures create no Pharmacy login.
- `showcase-data.spec.ts`: no banned word in anything visible; the named people and domains; every medicine and supplier passes the very rules the API applies to a typed value.
- `showcase-setup.spec.ts`: the showcase setup run on the test database: modules, the two Pharmacy people with their permissions and branches (and no OPD permission), suppliers, medicine fields, a second run changes nothing.

## Not done and things to know

- The test fixtures still carry Demo, Mock and Seed words (in `hospigo_test`, which no person uses). Renaming them is a separate job (about 70 to 100 files: browser helpers, Postman collections, specs, docs).
- **Existing `DEMO_NORTH` and `DEMO_SOUTH` rows in `hospigo`** cannot be deleted one by one (about 25 tables refuse DELETE by trigger, and the hospital delete cascades into them). They go away with `npm run dev:reset`, which the owner runs after merging.
- The Super Admin of Sagarika and the Pharmacist of Nandavana are both named Lakshmi Prabhu (different hospitals, different emails). Kept as decided.
