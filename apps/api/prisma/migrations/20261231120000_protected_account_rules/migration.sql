-- Only a Super Admin changes a Super Admin, an Admin or an Admin-level role: in the database too
-- (docs/security/protect-super-admin-plan.md, step 5). A backstop behind account-guard.ts.
--
-- Who is acting: the application sets app.actor_user_id (the user id only) inside its tenant transaction
-- (database/tenant-db.ts). Empty means nobody is signed in (password reset, activation, Indigo upload and
-- hospital set-up). The database believes what the application sends: this catches a route that forgot its
-- check, not someone who holds the application's database password.
--
-- Levels are the API's: a Super Admin holds the Super Admin role; an Admin holds the Admin role or a role with
-- user.write or role.write. A write by a Super Admin of the hospital is not judged here (the last one is kept
-- by 20261231110000). Writes about ordinary people and ordinary roles are not judged. For a protected person:
--
--   the person themselves:  name, phone, email, password fields, last sign-in (never status or staff code)
--   nobody signed in:       password fields and last sign-in only
--   anyone else:            nothing
--
-- A hospital that has no Super Admin yet is being set up (Indigo onboarding writes the ready-made roles with
-- nobody signed in), so its roles are not judged.
--
-- Application login only; the owner login stays the recovery door. A refusal is SQLSTATE HG001 with
-- 'HOSPIGO_RULE:<code word>'; the API answers 409 with that word. No grant, role or policy change.
-- Inserts and updates only: the application has no DELETE right on any of these tables
-- (20261128090000_revoke_users_delete), and a test pins that.

CREATE FUNCTION accounts_protect_admins()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  -- what a person may change on their own account, and what a reset or activation may change
  c_password constant text[] := ARRAY['password_hash', 'must_change_password', 'password_changed_at',
    'token_version', 'last_login_at', 'updated_at'];
  c_own constant text[] := ARRAY['display_name', 'phone', 'email'];
  v_old jsonb;
  v_new jsonb;
  v_rows jsonb[];
  v_tenant text;
  v_actor text := nullif(current_setting('app.actor_user_id', true), '');
  v_allowed text[];
  v_user_ids text[] := '{}';
  v_role_ids text[] := '{}';
  v_level integer;
  v_admin_role boolean;
  v_code text;
BEGIN
  IF session_user <> 'hospigo_app' THEN
    RETURN NEW;
  END IF;
  v_new := to_jsonb(NEW);
  IF TG_OP = 'UPDATE' THEN v_old := to_jsonb(OLD); END IF;
  v_tenant := v_new->>'tenant_id';

  -- Cheapest first, no query: a sign-in, the person's own details, or a reset writing password fields.
  IF TG_TABLE_NAME = 'users' AND TG_OP = 'UPDATE' THEN
    v_allowed := CASE
      WHEN v_actor IS NULL THEN c_password
      WHEN v_actor = v_old->>'id' THEN c_password || c_own
      ELSE ARRAY['updated_at']
    END;
    IF (v_new - v_allowed) = (v_old - v_allowed) THEN
      RETURN NEW;
    END IF;
  END IF;
  v_rows := array_remove(ARRAY[v_old, v_new], NULL);

  -- A Super Admin of this hospital, switched on: the same test as the API's.
  IF v_actor IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.role_assignments ra
    JOIN public.roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id
    JOIN public.users u ON u.tenant_id = ra.tenant_id AND u.id = ra.user_id
    WHERE ra.tenant_id = v_tenant AND ra.user_id = v_actor AND ra.is_active
      AND ra.scope_type = 'HOSPITAL' AND r.code = 'SUPER_ADMIN' AND u.is_active
  ) THEN
    RETURN NEW;
  END IF;

  -- Whom and which role does this write touch?
  IF TG_TABLE_NAME = 'users' THEN
    IF TG_OP = 'INSERT' THEN
      RETURN NEW; -- a new person holds no role yet
    END IF;
    v_user_ids := ARRAY[v_old->>'id'];
  ELSIF TG_TABLE_NAME = 'user_branches' THEN
    SELECT array_agg(x->>'user_id') INTO v_user_ids FROM unnest(v_rows) AS x;
  ELSIF TG_TABLE_NAME = 'role_assignments' THEN
    SELECT array_agg(x->>'user_id'), array_agg(x->>'role_id')
      INTO v_user_ids, v_role_ids FROM unnest(v_rows) AS x;
  ELSIF TG_TABLE_NAME = 'role_assignment_branches' THEN
    -- through the assignment
    SELECT coalesce(array_agg(ra.user_id), '{}'), coalesce(array_agg(ra.role_id), '{}')
      INTO v_user_ids, v_role_ids
    FROM public.role_assignments ra
    WHERE ra.tenant_id = v_tenant
      AND ra.id IN (SELECT x->>'assignment_id' FROM unnest(v_rows) AS x);
  ELSE
    -- roles and role_permissions
    IF v_actor IS NULL AND NOT EXISTS (
      SELECT 1 FROM public.role_assignments ra
      JOIN public.roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id
      WHERE ra.tenant_id = v_tenant AND r.code = 'SUPER_ADMIN'
    ) THEN
      RETURN NEW; -- the hospital is being set up
    END IF;
    SELECT array_agg(x->>(CASE TG_TABLE_NAME WHEN 'roles' THEN 'id' ELSE 'role_id' END))
      INTO v_role_ids FROM unnest(v_rows) AS x;
  END IF;

  -- 2 = a Super Admin, 1 = an Admin, among the people touched (by the roles they hold, also switched off)
  SELECT max(CASE
      WHEN r.code = 'SUPER_ADMIN' THEN 2
      WHEN r.code = 'BRANCH_ADMIN' OR EXISTS (
        SELECT 1 FROM public.role_permissions rp
        JOIN public.permissions p ON p.id = rp.permission_id
        WHERE rp.tenant_id = r.tenant_id AND rp.role_id = r.id AND rp.is_active
          AND p.code IN ('user.write', 'role.write')
      ) THEN 1
      ELSE 0
    END)
    INTO v_level
  FROM public.role_assignments ra
  JOIN public.roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id
  WHERE ra.tenant_id = v_tenant AND ra.user_id = ANY (v_user_ids) AND ra.is_active;

  v_admin_role := EXISTS (
    SELECT 1 FROM public.roles r
    WHERE r.tenant_id = v_tenant AND r.id = ANY (v_role_ids)
      AND (r.code IN ('SUPER_ADMIN', 'BRANCH_ADMIN') OR EXISTS (
        SELECT 1 FROM public.role_permissions rp
        JOIN public.permissions p ON p.id = rp.permission_id
        WHERE rp.tenant_id = r.tenant_id AND rp.role_id = r.id AND rp.is_active
          AND p.code IN ('user.write', 'role.write')
      ))
  );

  -- the code words are the API's (account-guard.ts)
  IF v_level = 2 THEN
    v_code := 'SUPER_ADMIN_PROTECTED';
  ELSIF v_level = 1 THEN
    v_code := 'ADMIN_PROTECTED';
  ELSIF TG_TABLE_NAME IN ('roles', 'role_permissions') THEN
    IF v_admin_role THEN
      v_code := 'ADMIN_ROLE_PROTECTED';
    ELSIF TG_TABLE_NAME = 'roles' THEN
      IF v_new->>'code' IN ('SUPER_ADMIN', 'BRANCH_ADMIN') THEN
        v_code := 'ONLY_SUPER_ADMIN_MAKES_ADMIN';
      END IF;
    ELSIF (v_new->>'is_active')::boolean AND EXISTS (
      SELECT 1 FROM public.permissions p
      WHERE p.id = v_new->>'permission_id' AND p.code IN ('user.write', 'role.write')
    ) THEN
      v_code := 'ONLY_SUPER_ADMIN_MAKES_ADMIN';
    END IF;
  ELSIF v_admin_role THEN
    v_code := 'ONLY_SUPER_ADMIN_MAKES_ADMIN';
  END IF;

  IF v_code IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'HG001', MESSAGE = 'HOSPIGO_RULE:' || v_code;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_protect_admins
  BEFORE INSERT OR UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION accounts_protect_admins();
CREATE TRIGGER role_assignments_protect_admins
  BEFORE INSERT OR UPDATE ON role_assignments
  FOR EACH ROW EXECUTE FUNCTION accounts_protect_admins();
CREATE TRIGGER role_assignment_branches_protect_admins
  BEFORE INSERT OR UPDATE ON role_assignment_branches
  FOR EACH ROW EXECUTE FUNCTION accounts_protect_admins();
CREATE TRIGGER user_branches_protect_admins
  BEFORE INSERT OR UPDATE ON user_branches
  FOR EACH ROW EXECUTE FUNCTION accounts_protect_admins();
CREATE TRIGGER roles_protect_admins
  BEFORE INSERT OR UPDATE ON roles
  FOR EACH ROW EXECUTE FUNCTION accounts_protect_admins();
CREATE TRIGGER role_permissions_protect_admins
  BEFORE INSERT OR UPDATE ON role_permissions
  FOR EACH ROW EXECUTE FUNCTION accounts_protect_admins();
