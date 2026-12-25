-- The last Super Admin, in the database (docs/security/protect-super-admin-plan.md, step 4).
--
-- A backstop behind the API's check (account-guard.ts, requireAnotherSuperAdmin): a hospital always keeps at
-- least one Super Admin who can sign in. "Can sign in" is the same count as the API's: switched on, a password
-- of their own (a new or just-promoted person has none), an active branch, and the Super Admin role for the
-- whole hospital.
--
-- It runs only when a write takes a Super Admin away (switched off, password taken away, role removed, branch
-- membership removed), never on sign-in, a password change or a new person. It runs at COMMIT, so a save that
-- takes the roles off and puts them back is judged on the result. It takes the same per-hospital lock as the
-- API, so two removals at once are counted one after the other. Under a stricter isolation level the count
-- after the wait would be an old one, so such a write is refused.
--
-- The rules are for the application's login only: the owner login stays the recovery door, and the Indigo HQ
-- functions (hq login) do not take a Super Admin away. The login is tested in each trigger's WHEN, so another
-- login queues no deferred event (which would block an ALTER TABLE in the same transaction, as in a migration).
--
-- A refusal is SQLSTATE HG001 with 'HOSPIGO_RULE:<code word>'; the API answers 409 with that word.
-- No grant, role or policy change. Everything is inside the trigger functions: a helper function would need
-- an EXECUTE grant. Updates only: the application has no DELETE right on any account table
-- (20261128090000_revoke_users_delete), and a test pins that.

CREATE FUNCTION accounts_keep_one_super_admin()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_old jsonb := to_jsonb(OLD);
  v_tenant text := v_old->>'tenant_id';
BEGIN
  -- only the application's writes reach here (the WHEN of each trigger)
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION USING ERRCODE = 'HG001', MESSAGE = 'HOSPIGO_RULE:TRY_AGAIN';
  END IF;

  -- Does the written row belong to a Super Admin? Anyone else can go without a count.
  IF TG_TABLE_NAME = 'role_assignments' THEN
    -- the row may have been moved to another role or person, so its old role is what says it
    IF NOT EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.tenant_id = v_tenant AND r.id = v_old->>'role_id' AND r.code = 'SUPER_ADMIN'
    ) THEN
      RETURN NULL;
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM public.role_assignments ra
    JOIN public.roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id
    WHERE ra.tenant_id = v_tenant
      AND ra.user_id = CASE TG_TABLE_NAME WHEN 'users' THEN v_old->>'id' ELSE v_old->>'user_id' END
      AND ra.is_active AND r.code = 'SUPER_ADMIN'
  ) THEN
    RETURN NULL;
  END IF;

  -- the API's staff lock (account-guard.ts, lockStaff): held to the end of the transaction
  PERFORM pg_advisory_xact_lock(hashtextextended('staff|' || v_tenant, 0));

  IF NOT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.tenant_id = v_tenant
      AND u.is_active
      AND u.indigo_hq_user_id IS NULL
      AND u.password_changed_at IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.user_branches ub
        JOIN public.branches b ON b.tenant_id = ub.tenant_id AND b.id = ub.branch_id
        WHERE ub.tenant_id = u.tenant_id AND ub.user_id = u.id AND ub.is_active AND b.is_active
      )
      AND EXISTS (
        SELECT 1 FROM public.role_assignments ra
        JOIN public.roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id
        WHERE ra.tenant_id = u.tenant_id AND ra.user_id = u.id AND ra.is_active
          AND ra.scope_type = 'HOSPITAL' AND r.code = 'SUPER_ADMIN'
      )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'HG001', MESSAGE = 'HOSPIGO_RULE:LAST_SUPER_ADMIN';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER users_keep_one_super_admin
  AFTER UPDATE ON users
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (
    session_user = 'hospigo_app'
    AND (
      (OLD.is_active AND NOT NEW.is_active)
      OR (OLD.password_changed_at IS NOT NULL AND NEW.password_changed_at IS NULL)
      OR (OLD.indigo_hq_user_id IS NULL AND NEW.indigo_hq_user_id IS NOT NULL)
    )
  )
  EXECUTE FUNCTION accounts_keep_one_super_admin();

CREATE CONSTRAINT TRIGGER role_assignments_keep_one_super_admin
  AFTER UPDATE ON role_assignments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (
    session_user = 'hospigo_app'
    AND OLD.is_active AND OLD.scope_type = 'HOSPITAL'
    AND (
      NOT NEW.is_active
      OR NEW.scope_type <> 'HOSPITAL'
      OR NEW.role_id <> OLD.role_id
      OR NEW.user_id <> OLD.user_id
    )
  )
  EXECUTE FUNCTION accounts_keep_one_super_admin();

CREATE CONSTRAINT TRIGGER user_branches_keep_one_super_admin
  AFTER UPDATE ON user_branches
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (
    session_user = 'hospigo_app'
    AND OLD.is_active
    AND (NOT NEW.is_active OR NEW.branch_id <> OLD.branch_id OR NEW.user_id <> OLD.user_id)
  )
  EXECUTE FUNCTION accounts_keep_one_super_admin();

-- The ready-made roles (Super Admin and Admin) keep their code, their system flag and stay switched on, and no
-- other role can be turned into one. Their names, descriptions and permissions are not frozen here.
CREATE FUNCTION roles_keep_system_roles()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_system boolean := OLD.is_system OR OLD.code IN ('SUPER_ADMIN', 'BRANCH_ADMIN');
  v_refused boolean;
BEGIN
  IF session_user <> 'hospigo_app' THEN
    RETURN NEW;
  END IF;
  IF v_system THEN
    v_refused := NEW.code <> OLD.code
      OR (OLD.is_system AND NOT NEW.is_system)
      OR (OLD.is_active AND NOT NEW.is_active);
  ELSE
    v_refused := NEW.is_system OR NEW.code IN ('SUPER_ADMIN', 'BRANCH_ADMIN');
  END IF;
  IF v_refused THEN
    RAISE EXCEPTION USING ERRCODE = 'HG001', MESSAGE = 'HOSPIGO_RULE:SYSTEM_ROLE';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER roles_keep_system_roles
  BEFORE UPDATE ON roles
  FOR EACH ROW EXECUTE FUNCTION roles_keep_system_roles();
