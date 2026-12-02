# Proposal: the "Users" tab of an HQ hospital page (needs approval, a migration)

Status: PROPOSAL, nothing built. Needs Rakshith's approval (review gate: tenant isolation, RLS, a migration).

## Security gate: what HQ can read today

- The `hospigo_hq` database role has **no grant** on `users`, `roles`, `role_assignments`, `user_branches` (migration `20261124090000_staff_and_roles`: "hospigo_hq: intentionally NO grants"). Forced RLS stays on for all of them.
- The only user data HQ can read is the Super Admin list, through the SECURITY DEFINER function `hq_list_superadmins(tenant)` (migration `20261129099000_hq_superadmin_reset`; owner `hospigo_security`, `REVOKE ... FROM PUBLIC`, `GRANT EXECUTE ... TO hospigo_hq`). The endpoint is `GET /indigo/hospitals/:id/super-admins`, permission `hq.hospitals.view`, hospital assignment checked by `scoped()`.
- So **a list of all staff users is NOT available**. It needs a new function and a migration. Per the brief, nothing of that was built. In the meantime the tab is renamed to "Users" (`?tab=users`, `?tab=superAdmin` still opens it) and shows the Super Admin rows in the shared table, with the reset action.

## Proposed change (same pattern as `hq_list_superadmins`)

New migration (name after `20261202090000_tests_receipt_doc_type`), for example `20261203090000_hq_list_hospital_users`:

```sql
CREATE OR REPLACE FUNCTION hq_list_hospital_users(p_tenant_id text)
RETURNS TABLE (id text, email text, display_name text, is_active boolean,
               last_login_at timestamptz, role_codes text[], branch_names text[])
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT u.id, u.email, u.display_name, u.is_active, u.last_login_at,
         COALESCE((SELECT array_agg(DISTINCT r.code ORDER BY r.code)
                     FROM role_assignments ra JOIN roles r
                       ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id
                    WHERE ra.tenant_id = u.tenant_id AND ra.user_id = u.id AND ra.is_active), '{}'),
         COALESCE((SELECT array_agg(DISTINCT b.name ORDER BY b.name)
                     FROM user_branches ub JOIN branches b
                       ON b.tenant_id = ub.tenant_id AND b.id = ub.branch_id
                    WHERE ub.tenant_id = u.tenant_id AND ub.user_id = u.id AND ub.is_active), '{}')
  FROM users u
  WHERE u.tenant_id = p_tenant_id
    AND NOT u.is_indigo_acting          -- the hidden Indigo "acting" rows: name the real column when building
  ORDER BY u.display_name
  LIMIT 500;
$$;
ALTER FUNCTION hq_list_hospital_users(text) OWNER TO hospigo_security;
SET ROLE hospigo_security;
REVOKE ALL ON FUNCTION hq_list_hospital_users(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hq_list_hospital_users(text) TO hospigo_hq;
RESET ROLE;
```

(The exact "acting user" marker must be read from the schema before writing it; the column above is a placeholder.)

- **Endpoint:** `GET /indigo/hospitals/:id/users` in `hq-monitoring.service.ts`, next to `superAdmins()`. Same two checks first: `perms.require(hqUser, 'hq.hospitals.view')` and `scoped(hqUser, hospitalId)` (an unassigned hospital answers 403). Existing permission reused; **no new permission**.
- **Columns returned:** id, email, display name, active flag, last sign-in, role codes, branch names. Never `password_hash`, tokens, sessions, phone, or any patient data. The function selects only those columns, so a later code mistake cannot leak more.
- **Tenant isolation / RLS:** no policy and no table grant changes; forced RLS stays. The function takes ONE tenant id and filters on it; it is the only door and returns only the listed columns. Risk: SECURITY DEFINER bypasses RLS by design, so the tenant filter is the control; a test must prove another hospital's users never appear.
- **Audit:** each view appends `HQ_VIEW_HOSPITAL_USERS` (entity `hospital`, ids only, no names) through `createMany`, like other HQ actions.
- **UI:** shared DataTable with search (name, email, role, branch), role badges, Active/Inactive badge, last sign-in, the reset action only on Super Admin rows (existing route and permission `hq.superadmin.reset`), loading and empty states, cards on a phone. No edit, deactivate or role change from HQ.

## Tests to add with it

HQ Admin and permitted HQ Staff see the list; HQ Staff without `hq.hospitals.view` gets 403; an unassigned hospital gets 403; hospital A's users never appear in B's list (two hospitals in the test data); the response has no hash or secret field (key allow-list check); the hidden acting rows are excluded; the audit row is written with ids only; migration guard and `hospigo_test` rebuild still pass.

## Decision needed

Approve the migration and endpoint above (or ask for changes). Until then the tab lists only Super Admins.
