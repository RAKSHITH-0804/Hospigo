-- HQ Users tab (Batch 3 fix round 2): HQ sees the Super Admin AND the Admin accounts of a hospital. APPROVED for this
-- batch: ONE read-only SECURITY DEFINER function and its EXECUTE for hospigo_hq, nothing else.
--
-- What it returns, and only this: id, email, display name, role (SUPER_ADMIN or BRANCH_ADMIN, the Admin), whether the
-- account is active, and the last sign-in. No patient data, no password hash, no phone number, no other role.
-- The hospital must be one of the hospitals the HQ person may see (p_hospitals is the list the API worked out for them).
-- The function reads through its owner, hospigo_security, which already reads users, roles and role assignments for
-- hq_list_superadmins: NO table grant, role or policy changes here. hospigo_hq itself still has no access to any table.

CREATE OR REPLACE FUNCTION hq_list_hospital_admins(p_tenant_id text, p_hospitals text[])
RETURNS TABLE (id text, email text, display_name text, role_code text, is_active boolean, last_login_at timestamptz)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.id, u.email, u.display_name, r.code AS role_code, u.is_active, u.last_login_at
  FROM users u
  JOIN role_assignments ra ON ra.tenant_id = u.tenant_id AND ra.user_id = u.id AND ra.is_active
  JOIN roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id
  WHERE u.tenant_id = p_tenant_id
    AND p_tenant_id = ANY (p_hospitals)
    AND r.code IN ('SUPER_ADMIN', 'BRANCH_ADMIN')
  ORDER BY (r.code = 'SUPER_ADMIN') DESC, u.display_name, u.email;
$$;
ALTER FUNCTION hq_list_hospital_admins(text, text[]) OWNER TO hospigo_security;
SET ROLE hospigo_security;
REVOKE ALL ON FUNCTION hq_list_hospital_admins(text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hq_list_hospital_admins(text, text[]) TO hospigo_hq;
RESET ROLE;
