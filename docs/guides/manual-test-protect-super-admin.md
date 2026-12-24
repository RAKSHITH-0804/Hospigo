# Manual test: protect the Super Admin and Admin (step 1)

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

| Do                                                     | You should see                                                                                                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Look at Shobha Patil (Admin)                           | Edit, Deactivate and Send password reset link are there                                                                      |
| Edit Mohammed Irfan, also tick **Admin**, press Save   | A question naming the email address: "Send a new activation link to …?"                                                      |
| Press **Go back**                                      | Nothing is saved                                                                                                             |
| Press Save again, then **Yes, this is their address**  | "Saved. An activation email was sent to …"; the row says Waiting to activate                                                 |
| In a private window, sign in as Mohammed, old password | The usual "wrong details" message                                                                                            |
| Administration → Activity log, show only Failure       | Lines such as "Tried to change a staff member. Refused: only the Super Admin may change a Super Admin.", with the staff code |

The fourth row really changes Mohammed Irfan: they must activate again. Do it last, or run `npm run dev:reset`
afterwards.

## 4. Not in this step

Roles screen and doctor screens (step 2), and links, sessions and your own email change (step 3): see the
[plan](../security/protect-super-admin-plan.md).
