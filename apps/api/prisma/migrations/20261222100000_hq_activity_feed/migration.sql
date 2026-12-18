-- The HQ activity feed (Batch 3, C): HQ reads the hospitals' activity lines through ONE function that can only return
-- who, which hospital, module, action, kind, result and time. APPROVED for this batch: the function and its EXECUTE for
-- hospigo_hq (the only change for the HQ login).
--
-- What the function needs behind it (a consequence of FORCE row level security on audit_logs, listed here so it is visible):
--   * hospigo_security (the owner of the function) gets SELECT on THIRTEEN COLUMNS of audit_logs and one SELECT policy.
--     The columns are the safe ones. It gets no access to entity_id, entity_label, reason, metadata or branch_id, so the
--     function could never return a UHID, a bill number, a reason or a field name even by mistake.
--   * hospigo_hq itself gets NOTHING on audit_logs (still INSERT only): it can only call the function.
--
-- The function never returns a patient name, a UHID or a bill number, an amount, a record label, a reason or metadata:
-- the database role behind it cannot read them. A test proves it from the HQ login.

GRANT SELECT ("id", "tenant_id", "actor_user_id", "action", "entity_type", "actor_name", "actor_role", "module",
              "action_type", "result", "status_code", "source", "created_at")
  ON TABLE "audit_logs" TO hospigo_security;

CREATE POLICY audit_logs_security_feed ON audit_logs
  FOR SELECT TO hospigo_security
  USING (true);

CREATE OR REPLACE FUNCTION hq_activity_feed(
  p_hospitals text[],
  p_user text,
  p_role text,
  p_module text,
  p_type text,
  p_result text,
  p_from timestamptz,
  p_to timestamptz,
  p_q text,
  p_cursor_at timestamptz,
  p_cursor_id text,
  p_limit integer
)
RETURNS TABLE (
  id text,
  created_at timestamptz,
  tenant_id text,
  actor_name text,
  actor_role text,
  module text,
  action text,
  action_type text,
  result text,
  status_code integer,
  entity_type text,
  source text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT a.id, a.created_at, a.tenant_id, a.actor_name, a.actor_role, a.module, a.action,
         coalesce(a.action_type, 'OTHER'), a.result, a.status_code, a.entity_type, a.source
  FROM audit_logs a
  WHERE (p_hospitals IS NULL OR a.tenant_id = ANY (p_hospitals))
    AND (p_user IS NULL OR a.actor_name ILIKE '%' || p_user || '%')
    AND (p_role IS NULL OR a.actor_role LIKE '%' || p_role || '%')
    AND (p_module IS NULL OR a.module = p_module)
    AND (p_type IS NULL OR a.action_type = p_type)
    AND (p_result IS NULL OR a.result = p_result)
    AND (p_from IS NULL OR a.created_at >= p_from)
    AND (p_to IS NULL OR a.created_at < p_to)
    AND (p_q IS NULL OR a.actor_name ILIKE '%' || p_q || '%' OR a.action ILIKE '%' || p_q || '%')
    AND (p_cursor_at IS NULL OR a.created_at < p_cursor_at
         OR (a.created_at = p_cursor_at AND a.id < p_cursor_id))
  ORDER BY a.created_at DESC, a.id DESC
  LIMIT least(greatest(p_limit, 1), 101)
$$;
ALTER FUNCTION hq_activity_feed(text[], text, text, text, text, text, timestamptz, timestamptz, text, timestamptz, text, integer)
  OWNER TO hospigo_security;
SET ROLE hospigo_security;
REVOKE ALL ON FUNCTION hq_activity_feed(text[], text, text, text, text, text, timestamptz, timestamptz, text, timestamptz, text, integer)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hq_activity_feed(text[], text, text, text, text, text, timestamptz, timestamptz, text, timestamptz, text, integer)
  TO hospigo_hq;
RESET ROLE;
