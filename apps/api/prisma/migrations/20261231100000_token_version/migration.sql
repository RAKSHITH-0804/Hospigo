-- A version number on each account (docs/security/old-token-after-promotion-plan.md).
--
-- An access token and a refresh session remember the number they were made with. A promotion and every new
-- password raise the number, so what was made before stops working at once. Both columns start at 0: a token
-- without a number counts as 0, so nobody is signed out by this migration.
--
-- No grant or policy change: the rights on "users" and "auth_sessions" that write these columns are on the
-- whole table.

ALTER TABLE "users" ADD COLUMN "token_version" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "auth_sessions" ADD COLUMN "user_token_version" INTEGER NOT NULL DEFAULT 0;

-- The HQ reset of a Super Admin password is a new password too. Same function, one more column. It is replaced
-- as its owner (hospigo_security), which keeps who may run it.
SET ROLE hospigo_security;
CREATE OR REPLACE FUNCTION hq_reset_superadmin(p_tenant_id text, p_user_id text, p_password_hash text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_ok boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM users u
    JOIN role_assignments ra ON ra.tenant_id = u.tenant_id AND ra.user_id = u.id AND ra.is_active
    JOIN roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id AND r.code = 'SUPER_ADMIN'
    WHERE u.tenant_id = p_tenant_id AND u.id = p_user_id
  ) INTO v_ok;
  IF NOT v_ok THEN
    RETURN false;
  END IF;
  UPDATE users SET password_hash = p_password_hash, must_change_password = true, is_active = true,
    token_version = token_version + 1, updated_at = NOW()
  WHERE tenant_id = p_tenant_id AND id = p_user_id;
  UPDATE auth_sessions SET revoked_at = NOW()
  WHERE tenant_id = p_tenant_id AND user_id = p_user_id AND revoked_at IS NULL;
  INSERT INTO audit_logs (id, tenant_id, actor_user_id, branch_id, action, entity_type, entity_id, reason, metadata, created_at)
  VALUES (cuid_like(), p_tenant_id, NULL, NULL, 'HQ_RESET_SUPERADMIN_PASSWORD', 'users', p_user_id, 'HQ one-time password', '{}'::jsonb, NOW());
  RETURN true;
END;
$$;
RESET ROLE;
