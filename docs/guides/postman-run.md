# Running the Postman collections (exact steps)

All collections test the **API only**. Run them against the isolated test stack, never your dev database.

## 1. One-time: the environment file

Create an environment (Postman: "Hospigo isolated", or a JSON file kept OUTSIDE the repo for Newman) with exactly these five variables and nothing else:

| Variable              | Value                             |
| --------------------- | --------------------------------- |
| `baseUrl`             | `http://127.0.0.1:3100`           |
| `staffPassword`       | `SEED_STAFF_PASSWORD` from `.env` |
| `superadminPassword`  | `SEED_SUPERADMIN_PASSWORD`        |
| `branchAdminPassword` | `SEED_BRANCH_ADMIN_PASSWORD`      |
| `indigoPassword`      | `SEED_INDIGO_PASSWORD`            |

**Do not add variables named `...Access`, `...Token` or `...Refresh`** (for example `southAccess`, `recvAccess`, `rSuper`): the collections store their access tokens in variables with those names while they run, and a value in the environment would override the token and make every later request answer 401. (This one mistake made six collections look broken in December 2026.)

## 2. Every time: a fresh database and the stack

```powershell
npm run e2e:fresh                    # rebuilds hospigo_test and seeds the demo hospitals
npm run build -w @hospigo/api
npm run e2e:stack                    # own terminal: API on 3100 (web on 3101)
```

Some collections leave state that hospital users cannot remove (a design chosen for one branch, a hospital logo, library logos). So **run the whole set in the order below on a fresh database**; running one collection a second time on a used database can fail on purpose-built checks such as "no logo yet" or "scope is hospital".

## 3. The order (file name order) and the spacing

`2-1f-library`, `2-2a-hq-without-entry`, `2-2b-hq-console`, `2-4-hq-fixes`, `2-4b-rules`, `3d-branch-switch`, `4a-opd-visit-billing`, `5a-doctor-queue`, `5a1-split-payment`, `6a-investigations-refunds`, `7-reports-print-templates`, `7b-settings`, `7c-doctor-profile`, `7d-staff-roles`, `7e-pictures`, `7f-audit-fixes`, `8b-availability`, `8b-masters-setup`, `8c-settings-and-gaps`.

The login routes allow about 20 requests a minute per address and every collection logs in several times. **Wait 65 seconds between collections.** Do not lower the rate limit and do not run two collections at the same time (they share one database).

## 4. Newman (run from the repository root; the logo fixture path is relative to it)

```powershell
npx newman run postman/collections/hospigo-2-1f-library.postman_collection.json --environment path\to\env.json --timeout-request 60000
```

One collection per command, 65 seconds apart. Postman's own "Run collection" works the same way: set the working directory to the repository folder so `postman/fixtures/logo-64.png` (the tiny PNG used by 7e) is found.

The one-file alternative `hospigo-phase2-all.postman_collection.json` runs everything in the order above and throttles the logins itself. Rebuild it after any collection changes: `node scripts/build-postman-phase2.mjs`.

## 5. Results of the last full run (isolated stack, fresh database)

See `docs/plans/postman-repair-findings.md`.
