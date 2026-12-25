# Going live: check the Super Admin and Admin accounts

For the release that carries "protect the Super Admin and Admin, step 1" ([plan](protect-super-admin-plan.md)).
Before this release an Admin could change another person's email address and take the account. The new code stops
that from now on, but it cannot say whether it happened before: **every earlier save of a person was logged as an
email change**, so the activity log proves nothing either way.

Run the SQL with the **owner** login (it sees every hospital), in pgAdmin or `psql`, on the database being released.

## 1. Deploy the new code first

Until it runs, anything you correct below can be changed back.

## 2. Ask each hospital's Super Admin to confirm the accounts

List them (read only):

```sql
SELECT h.name AS hospital, u.code, u.display_name, u.email, r.name AS role,
       u.is_active AS switched_on,
       u.password_changed_at IS NOT NULL AS has_own_password,
       u.last_login_at
FROM users u
JOIN hospitals h ON h.id = u.tenant_id
JOIN role_assignments ra ON ra.tenant_id = u.tenant_id AND ra.user_id = u.id AND ra.is_active
JOIN roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id
WHERE u.indigo_hq_user_id IS NULL
  AND (
    r.code IN ('SUPER_ADMIN', 'BRANCH_ADMIN')
    OR EXISTS (
      SELECT 1
      FROM role_permissions rp
      JOIN permissions p ON p.id = rp.permission_id
      WHERE rp.tenant_id = r.tenant_id AND rp.role_id = r.id AND rp.is_active
        AND p.code IN ('user.write', 'role.write')
    )
  )
ORDER BY h.name, r.name, u.display_name;
```

Give each Super Admin their own hospital's rows. For every row they answer: is this person meant to be an Admin, and
is this their email address? Check the address letter by letter. Ask also that each hospital has **two** Super Admins
who have signed in.

## 3. Correct every wrong or unknown address

Do this **before** cancelling the links: while an address is still wrong, "Forgot password" sends a new link to it.

For each such account:

1. **Correct the email address.** A Super Admin does it on the Staff screen. A Super Admin's own address is corrected by
   a second Super Admin; with only one, Indigo HQ issues a one-time password, the owner signs in with the address HQ
   shows, and changes it in My profile (the code goes to the new address).
2. **End the sessions.** Use the person's staff code and the hospital's name from the list above:

```sql
UPDATE auth_sessions s SET revoked_at = now()
FROM users u
JOIN hospitals h ON h.id = u.tenant_id
WHERE s.tenant_id = u.tenant_id AND s.user_id = u.id AND s.revoked_at IS NULL
  AND h.name = 'HOSPITAL NAME' AND u.code = 'STAFF CODE';
```

A person who is signed in keeps working for the few minutes their present access token lasts.

An account nobody knows: the Super Admin switches it off (Staff → Deactivate). Nothing is deleted.

## 4. Cancel every unused link

After the addresses are right. Activation and reset links sent before stop working; anyone who still needs one uses
"Forgot password", or the Super Admin sends it again from Staff.

```sql
UPDATE auth_action_tokens SET used_at = now() WHERE used_at IS NULL;
```

## 5. Set a new password on every account you corrected

Someone else may know the old one. The Super Admin sends a password reset link from Staff (refused for one hour after
an address change), or the person uses "Forgot password". Using the link ends the person's sessions.
