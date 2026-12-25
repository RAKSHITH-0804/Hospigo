# Manual test: visiting doctor, billing type change and one visit's amount

On your development data. **Apply the migrations first, then start the API and the web:**

```bash
npm run prisma:migrate -w @hospigo/api
```

Open `http://127.0.0.1:3001`. Passwords: the variables named in [dev-accounts.md](dev-accounts.md). You need
Inpatient on, an admitted patient and a free bed. Use a real looking name for the outside doctor.

## 1. Make his login once (Super Admin)

1. Administration, Roles, **New role**, start from **Visiting doctor**. It ticks one right only. Save.
2. Administration, Staff: add a person (name, email such as `girish.patil@<hospital>.example.org`), tick every
   branch he visits, give that role only. Set the password from the activation email.

## 2. Postman

Import `postman/collections/hospigo-visiting-doctor.postman_collection.json`, choose "Hospigo Local"
(`superadminPassword`, `staffPassword`, `visitingPassword`) and press **Run collection**. All green. Set the
collection variable `visitingEmail` to the login of step 1 first. It undoes what it makes at the end.

## 3. Outside consultant on admission (Receptionist)

| Do                                                        | You should see                                                |
| --------------------------------------------------------- | ------------------------------------------------------------- |
| New admission, type **Referred by**, choose no consultant | **Make (that name) the consultant**                           |
| Press it                                                  | **Outside doctor…** chosen, the name filled, the phone empty  |
| Type a phone, save                                        | The file says **Name (visiting)** and that he cannot sign yet |
| New admission again, Outside doctor, same phone           | Refused: that number is saved; choose him in the list         |
| Admissions, filter by Doctor                              | He is in the list as "(visiting)"                             |
| Edit details                                              | The billing type is shown as words, with no buttons           |

## 4. Billing type

On the patient file press **Change billing type**, choose Insurance, leave the reason empty: it is asked for.
Type one, save. The badge and the Billing line change, and **History of changes** shows "Self-pay → Insurance"
with the reason and your name. No charge changes.

## 5. Fee, visit and signature

| Do                                                               | You should see                                                 |
| ---------------------------------------------------------------- | -------------------------------------------------------------- |
| Admin, Settings, IPD setup, **Visit fees**: set his fee          | He is listed, with "Cannot be signed"                          |
| Nurse, patient file, Billing tally: write his visit              | **Waiting**, with "Cannot be signed: ... no working login"     |
| Admin, Inpatient dashboard                                       | "tally days of visiting doctors who cannot sign"               |
| Super Admin, IPD setup, **Visiting doctors**, **Link login**     | Only logins whose one role is Visiting doctor are listed       |
| Sign in as him (another browser)                                 | The tally page only: his lines and **My patients**. No amounts |
| As him, type `/app/patients` or `/app/ipd/admissions` in the bar | No permission                                                  |
| **Sign**                                                         | Signed; on the Admin's side the visit is charged at his fee    |

## 6. Change one visit's amount (Admin)

Patient file, Billing tally, **Change amount** on his visit: type a new amount and a reason. The line shows
"Amount changed from ... by ...". **Charges and deposits**, activity record: the old charge (reversed) and the
new one. Sign in as the nurse: she sees neither amount nor reason. If another Admin changed the amount after your
window opened, yours is refused: close it and look again.

## 7. Afterwards

**Unlink** asks for a reason. **Switch off** takes him out of the Consultant list; his old admissions keep his name.
