# Manual test: old sign-ins stop working

What was built: [the plan](../security/old-token-after-promotion-plan.md). On your development data (hospital
Nandavana). Passwords: the variables named in [dev-accounts.md](dev-accounts.md).

## 1. Bring your database up to date (once)

This change has a migration. From the repo root:

```powershell
npm run prisma:migrate -w @hospigo/api
```

Then start the API and the web app. If you skip it, the API says "THE DATABASE IS BEHIND THE CODE" when it starts.
Nobody is signed out by the migration.

## 2. Postman

Import `postman/collections/hospigo-old-tokens.postman_collection.json`. In the environment "Hospigo Local" add
`staffPassword` (`SEED_STAFF_PASSWORD`). Press **Run collection**: all green.

It changes Anitha Gowda's password and changes it back. If a run stops in the middle, her password is the usual one
followed by `Tmp9!`; change it back in the app, or run `npm run dev:reset`.

## 3. Two browsers

Use a normal window and a private window, both at `http://127.0.0.1:3001`, code `nandavana-hubballi`.

| Do                                                                      | You should see                                                 |
| ----------------------------------------------------------------------- | -------------------------------------------------------------- |
| Private window: sign in as Mohammed Irfan and open any screen           | It works                                                       |
| Normal window: as Ramesh Kulkarni, Staff, Edit Mohammed, tick **Admin** | The address question; tick the new-password box, press **Yes** |
| Private window: press any menu item, at once                            | The sign-in page. No Admin screen appears                      |
| Private window: sign in as Mohammed with the old password               | The usual "wrong details" message                              |
| Sign in as Anitha in both windows; in one, My profile, change password  | That window signs out                                          |
| In the other window, press any menu item                                | The sign-in page                                               |
| Sign in with the new password                                           | It works; change it back, or `npm run dev:reset`               |

The second row really changes Mohammed Irfan: they must activate again. Run `npm run dev:reset` afterwards.
