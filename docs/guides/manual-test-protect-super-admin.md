# Manual test: protect the Super Admin and Admin (steps 1 to 5)

On your development data (hospital Nandavana). The API and web must be running the new code. Open the web app at
`http://127.0.0.1:3001`. Passwords: the variables named in [dev-accounts.md](dev-accounts.md).

## 1. Postman (the refusals)

Import `postman/collections/hospigo-protect-super-admin.postman_collection.json`. In the environment "Hospigo Local"
add `branchAdminPassword` (`SEED_BRANCH_ADMIN_PASSWORD`) beside `superadminPassword`. Press **Run collection**.

All green. Nothing in your data changes: every request is refused or saves what is already there. The run stops after
the third request if the Super Admin is not shown as locked (the API is then not on the new code).

## 2. As the Admin (`shobha.patil@…`, code `nandavana-hubballi`)

Administration → Staff.

| Do                                                 | You should see                                                             |
| -------------------------------------------------- | -------------------------------------------------------------------------- |
| Look at Ramesh Kulkarni (Super Admin)              | "Only the Super Admin can change this person." and no buttons              |
| Press **Add staff**                                | Super Admin and Admin cannot be ticked: "Only the Super Admin can give…"   |
| Press **Edit** on your own row                     | Email cannot be typed in, "Change your email in My profile."; roles locked |
| Change your phone there and save                   | "Saved."                                                                   |
| Press **Edit** on a receptionist, change the phone | "Saved." (ordinary staff are managed as before)                            |
| Deactivate that receptionist, then Activate        | Both work                                                                  |
| Repeat the first four rows on a phone-wide window  | The note and the hint are readable, nothing runs off the side; also tablet |

## 3. As the Super Admin (`ramesh.kulkarni@…`)

| Do                                                     | You should see                                                                                   |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Look at Shobha Patil (Admin)                           | Edit, Deactivate and Send password reset link are there                                          |
| Edit Mohammed Irfan, also tick **Admin**, press Save   | "Is … their email address?" with an **unticked** box "Ask them to set a new password …"          |
| Press **Go back**                                      | Nothing is saved                                                                                 |
| Press Save again, leave the box, press **Yes**         | "Saved. Their password is unchanged; they sign in again."                                        |
| In a private window, sign in as Mohammed, old password | It works                                                                                         |
| Edit him again, untick **Admin**, save                 | "Saved." (nothing is asked)                                                                      |
| Tick **Admin**, save, tick the box, press **Yes**      | "Saved. An activation email was sent to …"; the row says Waiting to activate                     |
| In the private window, sign in with the old password   | The usual "wrong details" message                                                                |
| Administration → Activity log                          | His lines say "kept their password" for the first promotion, "set a new password" for the second |
| Show only Failure                                      | Lines such as "Refused: only the Super Admin may change a Super Admin.", with the staff code     |

The ticked promotion really changes Mohammed Irfan: they must activate again. Do it last, or run `npm run dev:reset`
afterwards.

## 4. Steps 2 and 3: Postman

Import `postman/collections/hospigo-protect-super-admin-2-3.postman_collection.json`, same environment
(`superadminPassword`, `branchAdminPassword`). **Run collection**: all green. It leaves a switched-off role "Front desk
lead" and a switched-off person "Nisha Bhat", signs the Admin out once, and types one wrong password on purpose, so do
not run it more than a few times in a quarter of an hour.

## 5. Roles and Doctors (Super Admin `ramesh.kulkarni@…`, then Admin `shobha.patil@…`)

| Who, where                                                       | Do                                                | You should see                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------- |
| Super Admin, Administration, Roles                               | Add role "Ward lead" with one patient power, save | "Role added."                                                                   |
| Super Admin, Staff                                               | Give it to a receptionist                         | "Saved."                                                                        |
| In a private window                                              | Sign in as that receptionist                      | Works                                                                           |
| Super Admin, Roles                                               | Edit "Ward lead", tick the staff write power      | "People who hold this role become Admins: they are signed out…"; Save           |
| Private window                                                   | Press any menu item                               | Signed out; signing in again with the same password works                       |
| Admin, Roles                                                     | Look at "Ward lead"                               | "Only the Super Admin can change this role…" and no buttons                     |
| Super Admin, Settings, Doctors                                   | Look at every row                                 | Edit is there                                                                   |
| Admin, Settings, Doctors (after giving an Admin the Doctor role) | Look at that doctor                               | "Only the Super Admin can change these details…", no Edit; Availability is open |

## 6. Links, sessions and your own email

| Do                                                                                | You should see                                                            |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Sign in as a receptionist in two browsers                                         | Both work                                                                 |
| In the first: My profile, Change email, new address, a **wrong** current password | "Cannot save: the current password is not right…"; still signed in        |
| Same with the right password, then type the code from the new mailbox             | "Your email address is changed."; the old mailbox gets a notice           |
| First browser: open another page. Second browser: the same, 15 minutes later      | First works. Second must sign in again                                    |
| Sign out, use **Forgot password** once, and do not open the mail yet              | A reset link is waiting                                                   |
| Sign in, My profile, change the password, then open that older link               | The link is refused                                                       |
| Super Admin: change that person's email on the Staff screen                       | They are signed out; the old mailbox gets a notice                        |
| Super Admin: Deactivate then Activate a signed-in person                          | They must sign in again                                                   |
| Activity log                                                                      | "An old, used or cancelled sign-in link was refused", with the staff code |
| Repeat the My profile and Roles screens on phone and tablet widths                | Nothing runs off the side                                                 |

Put a changed email back afterwards (or run `npm run dev:reset`).

## 7. Steps 4 and 5: the database rules

Nothing new shows on screen: the same rules are now held by the database as well. First apply the two migrations to
the dev database and restart the API:

```bash
npm run prisma:migrate -w @hospigo/api
```

Import `postman/collections/hospigo-protect-super-admin-4-5.postman_collection.json`, same environment
(`superadminPassword`, `branchAdminPassword`). **Run collection**: all green. It leaves a switched-off role "Ward desk
lead" and a switched-off person "Kavya Hegde", and can be run again.

Then check by hand that the usual work still goes through with the rules on:

| Who, where                        | Do                                                         | You should see                   |
| --------------------------------- | ---------------------------------------------------------- | -------------------------------- |
| A new person, the activation mail | Activate and sign in                                       | Works                            |
| Anyone, **Forgot password**       | Set a new password from the mail and sign in               | Works                            |
| Super Admin, Staff                | Make someone an Admin, then take Admin away                | "Saved." both times              |
| Indigo console                    | Create a hospital with its first Super Admin               | Created, one-time password shown |
| Indigo console                    | Reset a Super Admin's password; sign in with it, change it | Works                            |
| Indigo console, data upload       | Upload a small staff list                                  | The people are made              |

The last Super Admin rule cannot be reached from a screen (the person doing it is always a second one); it is proved by
`apps/api/src/database/account-rules-db.spec.ts`. The owner database login is not judged: it stays the way to repair an
account.
