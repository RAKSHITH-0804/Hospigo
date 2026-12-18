# Decisions: HQ console batch (Batch 3)

Branch `feature/hq-console-batch` (from `feature/radiology-r8-ux-review`, not pushed). Plan approved 18 Dec 2026 with the answers below.
Manual test: `docs/modules/hq/manual-test.md`. Postman: `postman/collections/hospigo-batch3-hq-console.postman_collection.json`.

## What was built

| Item     | What                                                                                                                                                                                                                          |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1 to A5 | Scan status Actions column; Register and Edit patient order (Patient details, Address, Relation details); HQ hospital page sections as boxes; Terminology tab table; hospital list name link and Modules and Users shortcuts. |
| B        | Profile photo for hospital staff and HQ staff (`user_photos`, `hq_user_photos`, crop in the browser, private serving, audit), a minimal `/admin/profile`.                                                                     |
| C        | The activity log: central interceptor, refusal filter, sign-in events, sensitive reads, hospital page (`/app/activity`, permission `audit.read`) and HQ page (`/admin/activity`, function `hq_activity_feed`).                |
| D        | HQ "Data upload" tab per hospital (the hospital's own Excel engine through the tenant door), allow-list of master lists, the STAFF list (create-only, one-time passwords).                                                    |

## Decisions that were not in the task

1. **No new permission for the hospital log.** `audit.read` already existed (unused), and the Super Admin and Admin system roles already hold it. So no `roles:upgrade` is needed. The Super Admin sees the whole hospital; an Admin sees the lines of the branches in scope (the role-plus-scope rule), never lines that belong to no branch.
2. **The log line.** `audit_logs` and `hq_activity_log` got columns (actor name and role, module, action kind, result, status code, record label, request id, source). A `BEFORE INSERT` trigger fills what the code did not give (so the 90+ existing explicit lines are complete too). `entity_label` is a code only (letters, digits, `/ . _ -`, 60 characters): a database check, so clinical text cannot be stored. Old rows keep NULLs (append-only). Action kinds use whole words only (a test keeps the code and the trigger in step).
3. **One central mechanism.** A global interceptor writes a line for every write of a signed-in person (success or failure) unless the feature already wrote its own line for that request; a filter logs refused actions (403); sign-in, sign-out, refresh failure and password events are explicit. Every GET must declare `@AuditRead` (sensitive: record openings, prints, downloads, exports) or `@NotSensitive`: a test fails for a GET that declares neither, so a new endpoint cannot be forgotten. A second test calls every signed-in write route and checks it leaves a line.
4. **Fail open and fail closed (answer 6).** Routine interceptor lines on hospital requests never break the request (a server-log error names the request). Lines in the same transaction as the action, and every HQ line, stay fail-closed.
5. **The one grant beyond the approved EXECUTE.** `audit_logs` has forced row level security, so the owner of `hq_activity_feed` (`hospigo_security`) needed read access: `SELECT` on **13 safe columns** of `audit_logs` and one `SELECT` policy. It has no access to `entity_id`, `entity_label`, `reason`, `metadata` or `branch_id`. `hospigo_hq` itself still has `INSERT` only on `audit_logs`. A test proves HQ never receives a UHID, name, amount, label, reason or metadata. **Rakshith to confirm this grant.**
6. **Names in the audit trail.** The actor's name and role are now on the line by design. This changes the old rule "Audit stores field names, not personal values"; CLAUDE.md now reads: "Audit lines hold the actor's name and role and a code-only record label. Never clinical text, notes, patient names or amounts."
7. **HQ upload through the tenant door.** HQ never gets a grant on the import tables. The door checks `hq.upload` and the hospital scope from the database on every call, then runs the existing engine as the hospital (`hospigo_app`, tenant set) with `hqActor` in the request context. The context stamps the real HQ person on every audit line (trigger reads `app.hq_actor_*`), on the batch (`created_by_hq_user_id`, `created_by_hq_name`, `approved_by_hq_user_id`, migration `20261223090000`) and in HQ's own log.
8. **Price rows need a hospital author.** `charge_item_prices.created_by` and `doctor_fees.created_by` are foreign keys to users. For an HQ upload they hold the hospital's technical owner (its first active Super Admin), the same rule as HQ print designs. The batch, the log lines and HQ's log name the real HQ person. Alternative if this is not wanted: nullable author columns on both tables (a new migration).
9. **Allow-list.** HQ may upload `TESTS`, `DOCTOR_FEES`, `MEDICINES`, `SUPPLIERS`, `RADIOLOGY_SCANS`, `STAFF` and nothing else (explicit in code; a test compares the list). Opening stock is left out (quantities).
10. **STAFF list.** Create-only (an email that exists is left as it is). Refused roles: Super Admin, Admin (`BRANCH_ADMIN`), the hidden Indigo roles, and **any role holding `user.write` or `role.write`** (an administrator under another name). At most 200 people per file (every password is hashed inside the one transaction). A doctor role makes the doctor profile. The hospital's own upload screen never offers STAFF.
11. **One-time passwords.** Made by the server, hashed (argon2id) into the user, `mustChangePassword`. The clear text exists only in the memory of the server for 15 minutes, handed over once to the HQ person who uploaded (a second ask, another person, or a late ask gets 410). Never in the database, an import row, a log, an email or a URL. The screen can save them to a file while the page is open. **Limit:** a server restart, or a second server, forgets them; the hospital Super Admin can then send each person a reset link.
12. **Profile photo.** JPG or PNG, 2 MB, decided by the real bytes in the browser and again in the API (also minimum 64 px). Stored through `StorageService` with sha256; Remove deletes the bytes and keeps the audit line; served only to signed-in people of the same hospital (HQ photos to HQ people). No public address.
13. **Dev data.** The browser test database needed the Radiology permissions on the Receptionist role (the fixture predates batch 2); this is a test-data matter only.

## Manager questions (not decided; nothing in the code depends on the answer)

- **Q14 Report review.** Should a Report review be free at any time, and for the same doctor, and for emergency or walk-in scans? Today it is free only within the follow-up days (unchanged).
- **Q15 Viewing passwords and Indigo support access.** Viewing passwords is not built. If Indigo needs support access: a read-only session on the hospital's consent? Patient names hidden or visible? Maximum duration? Approval each time? Nothing is built for this.
- **Q16 Log retention.** How long must activity lines be kept? Nothing is deleted today; the tables are append-only. Paging and indexes keep the page fast.
- **Q17 Sign-in IP address.** Should the IP address be logged for sign-ins? Not logged now.

## Follow-ups (noticed, not fixed)

- **Patient-app events are not logged** (patient OTP, refresh, logout and `/patient/me` have no staff actor and are in the known public list). Needed before the patient app goes live.
- **Per-write cost.** Every write now adds one small transaction (look for an earlier line, then insert). Measure it under load before release.
- The one-time passwords vault is in memory (decision 11).
- The HQ activity page, once, showed a hydration warning in the development server that did not repeat in three reruns; look at it if it comes back.
- HQ "Users" tab: the "New one-time password" button is cut by the table edge at 1024 px (pre-existing layout).
- Existing hospitals created before Batch 3 need nothing for the log (`audit.read` was already on the system roles).
