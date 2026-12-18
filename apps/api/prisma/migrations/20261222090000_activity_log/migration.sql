-- Full activity log (Batch 3, C). The audit tables become the activity log: who (name and role), which hospital and branch,
-- what, which record (a UHID or a bill number, never content), when, and whether it worked.
--   * New nullable columns on audit_logs and hq_activity_log; old rows keep NULLs (the tables are append-only, nothing is
--     rewritten). A BEFORE INSERT trigger fills what the code did not give (actor name and role, request id, module,
--     action type), so every line is complete whoever wrote it, the explicit lines of the 90+ call sites included.
--   * entity_label is a code, never text: letters, digits and / . _ - only, at most 60 characters (a database check).
--   * Indexes for paging newest first and for each filter. Nothing is ever deleted (retention is an open question, Q16).
--   * hq_activity_log.hq_user_id becomes nullable: a failed HQ sign-in by an unknown email has no HQ person yet.
-- The action type is worked out inside each trigger (one CASE, written twice) so no function needs an EXECUTE grant.
-- No role, grant or policy is changed here.


-- ---------------------------------------------------------------- audit_logs (the hospital's lines)
ALTER TABLE "audit_logs"
  ADD COLUMN "actor_name" TEXT,
  ADD COLUMN "actor_role" TEXT,
  ADD COLUMN "module" TEXT,
  ADD COLUMN "action_type" TEXT,
  ADD COLUMN "result" TEXT NOT NULL DEFAULT 'SUCCESS',
  ADD COLUMN "status_code" INTEGER,
  ADD COLUMN "entity_label" TEXT,
  ADD COLUMN "request_id" TEXT,
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'EXPLICIT';

ALTER TABLE "audit_logs"
  ADD CONSTRAINT "audit_logs_result_chk" CHECK ("result" IN ('SUCCESS', 'FAILURE')),
  ADD CONSTRAINT "audit_logs_source_chk" CHECK ("source" IN ('EXPLICIT', 'AUTO', 'READ', 'AUTH')),
  ADD CONSTRAINT "audit_logs_label_chk" CHECK ("entity_label" IS NULL OR "entity_label" ~ '^[A-Za-z0-9/._-]{1,60}$');

CREATE INDEX "audit_logs_tenant_created_id_idx" ON "audit_logs"("tenant_id", "created_at" DESC, "id" DESC);
CREATE INDEX "audit_logs_tenant_module_created_idx" ON "audit_logs"("tenant_id", "module", "created_at" DESC);
CREATE INDEX "audit_logs_tenant_actor_created_idx" ON "audit_logs"("tenant_id", "actor_user_id", "created_at" DESC);
CREATE INDEX "audit_logs_tenant_type_created_idx" ON "audit_logs"("tenant_id", "action_type", "created_at" DESC);
CREATE INDEX "audit_logs_tenant_branch_created_idx" ON "audit_logs"("tenant_id", "branch_id", "created_at" DESC);
CREATE INDEX "audit_logs_tenant_request_idx" ON "audit_logs"("tenant_id", "request_id") WHERE "request_id" IS NOT NULL;
CREATE INDEX "audit_logs_created_id_idx" ON "audit_logs"("created_at" DESC, "id" DESC);

CREATE FUNCTION audit_logs_fill() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.request_id IS NULL THEN
    NEW.request_id := nullif(current_setting('app.request_id', true), '');
  END IF;
  IF NEW.module IS NULL THEN
    NEW.module := nullif(current_setting('app.activity_module', true), '');
  END IF;
  -- work an Indigo person does FOR a hospital (the HQ tenant door): the line names that person, never a hospital user
  IF NEW.actor_user_id IS NULL AND NEW.actor_name IS NULL
     AND nullif(current_setting('app.hq_actor_id', true), '') IS NOT NULL THEN
    NEW.actor_name := current_setting('app.hq_actor_name', true);
    NEW.actor_role := current_setting('app.hq_actor_role', true);
    NEW.metadata := coalesce(NEW.metadata, '{}'::jsonb)
                    || jsonb_build_object('hqUserId', current_setting('app.hq_actor_id', true));
    IF NEW.module IS NULL THEN
      NEW.module := 'HQ';
    END IF;
  END IF;
  IF NEW.module IS NULL AND NEW.entity_type = 'auth' THEN
    NEW.module := 'AUTH'; -- the sign-in lines are written before any route is known
  END IF;
  IF NEW.action_type IS NULL THEN
    NEW.action_type := CASE
      WHEN NEW.action IS NULL THEN 'OTHER'
      WHEN NEW.action ~* '(^|[^A-Za-z])(LOGIN|LOGINS)([^A-Za-z]|$)' THEN 'LOGIN'
      WHEN NEW.action ~* '(^|[^A-Za-z])(LOGOUT|LOGOUTS)([^A-Za-z]|$)' THEN 'LOGOUT'
      WHEN NEW.action ~* '(^|[^A-Za-z])(PASSWORD|PASSWORDS|OTP|TOKEN|TOKENS|ACTIVATE|ACTIVATION|REFRESH)([^A-Za-z]|$)' THEN 'SECURITY'
      WHEN NEW.action ~* '(^|[^A-Za-z])(ROLE|ROLES|PERMISSION|PERMISSIONS|SCOPE|SUPERADMIN|SUPERADMINS|EMPLOYEE|EMPLOYEES)([^A-Za-z]|$)' THEN 'ACCESS'
      WHEN NEW.action ~* '(^|[^A-Za-z])(UPLOAD|UPLOADS|IMPORT|IMPORTS)([^A-Za-z]|$)' THEN 'UPLOAD'
      WHEN NEW.action ~* '(^|[^A-Za-z])(PRINT|PRINTS)([^A-Za-z]|$)' THEN 'PRINT'
      WHEN NEW.action ~* '(^|[^A-Za-z])(DOWNLOAD|DOWNLOADS)([^A-Za-z]|$)' THEN 'DOWNLOAD'
      WHEN NEW.action ~* '(^|[^A-Za-z])(EXPORT|EXPORTS)([^A-Za-z]|$)' THEN 'EXPORT'
      WHEN NEW.action ~* '(^|[^A-Za-z])(VIEW|OPEN|READ)([^A-Za-z]|$)' THEN 'VIEW'
      WHEN NEW.action ~* '(^|[^A-Za-z])(DELETE|REMOVE|DEACTIVATE|CANCEL|VOID|RETIRE|REJECT|REVERSE)([^A-Za-z]|$)' THEN 'DELETE'
      WHEN NEW.action ~* '(^|[^A-Za-z])(CREATE|ADD|REGISTER|RECEIVE|ISSUE|BILL|NEW|ONBOARD|START|ORDER|RAISE|SEND|SHARE)([^A-Za-z]|$)' THEN 'CREATE'
      WHEN NEW.action ~* '(^|[^A-Za-z])(UPDATE|CHANGE|SAVE|SET|EDIT|REPLACE|APPROVE|REACTIVATE|CHOOSE|AMEND|CORRECT|ADJUST|TOGGLE|ENABLE|DISABLE|RESET|SWITCH|MARK|COMPLETE|CLOSE|SUBMIT)([^A-Za-z]|$)' THEN 'UPDATE'
      ELSE 'OTHER'
    END;
  END IF;
  -- a line the HQ role writes about a hospital (no hospital person; the HQ person is named in the metadata)
  IF NEW.actor_user_id IS NULL AND NEW.actor_name IS NULL AND NEW.metadata ? 'hqUserId' THEN
    BEGIN
      SELECT h.display_name, CASE WHEN h.indigo_role = 'EMPLOYEE' THEN 'HQ_STAFF' ELSE 'HQ_ADMIN' END
      INTO NEW.actor_name, NEW.actor_role
      FROM hq_users h WHERE h.id = NEW.metadata ->> 'hqUserId';
      IF NEW.module IS NULL THEN
        NEW.module := 'HQ';
      END IF;
    EXCEPTION WHEN insufficient_privilege THEN
      NULL; -- the hospital's own login cannot read HQ people
    END;
  END IF;
  IF NEW.actor_user_id IS NOT NULL AND (NEW.actor_name IS NULL OR NEW.actor_role IS NULL) THEN
    BEGIN
      IF NEW.actor_name IS NULL THEN
        SELECT u.display_name INTO NEW.actor_name
        FROM users u WHERE u.tenant_id = NEW.tenant_id AND u.id = NEW.actor_user_id;
      END IF;
      IF NEW.actor_role IS NULL THEN
        SELECT string_agg(DISTINCT r.code, ',' ORDER BY r.code) INTO NEW.actor_role
        FROM role_assignments ra
        JOIN roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id
        WHERE ra.tenant_id = NEW.tenant_id AND ra.user_id = NEW.actor_user_id
          AND ra.is_active AND r.is_active;
      END IF;
    EXCEPTION WHEN insufficient_privilege THEN
      NULL; -- a database login that may not read people (the code gives the name itself then)
    END;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER audit_logs_fill BEFORE INSERT ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION audit_logs_fill();

-- ---------------------------------------------------------------- hq_activity_log (HQ's own lines)
ALTER TABLE "hq_activity_log"
  ALTER COLUMN "hq_user_id" DROP NOT NULL,
  ADD COLUMN "actor_name" TEXT,
  ADD COLUMN "actor_role" TEXT,
  ADD COLUMN "module" TEXT,
  ADD COLUMN "action_type" TEXT,
  ADD COLUMN "result" TEXT NOT NULL DEFAULT 'SUCCESS',
  ADD COLUMN "status_code" INTEGER,
  ADD COLUMN "request_id" TEXT,
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'EXPLICIT';

ALTER TABLE "hq_activity_log"
  ADD CONSTRAINT "hq_activity_log_result_chk" CHECK ("result" IN ('SUCCESS', 'FAILURE')),
  ADD CONSTRAINT "hq_activity_log_source_chk" CHECK ("source" IN ('EXPLICIT', 'AUTO', 'READ', 'AUTH'));

CREATE INDEX "hq_activity_log_created_id_idx" ON "hq_activity_log"("created_at" DESC, "id" DESC);
CREATE INDEX "hq_activity_log_tenant_created_idx" ON "hq_activity_log"("tenant_id", "created_at" DESC);
CREATE INDEX "hq_activity_log_user_created_idx" ON "hq_activity_log"("hq_user_id", "created_at" DESC);
CREATE INDEX "hq_activity_log_request_idx" ON "hq_activity_log"("request_id") WHERE "request_id" IS NOT NULL;

CREATE FUNCTION hq_activity_log_fill() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.action_type IS NULL THEN
    NEW.action_type := CASE
      WHEN NEW.action IS NULL THEN 'OTHER'
      WHEN NEW.action ~* '(^|[^A-Za-z])(LOGIN|LOGINS)([^A-Za-z]|$)' THEN 'LOGIN'
      WHEN NEW.action ~* '(^|[^A-Za-z])(LOGOUT|LOGOUTS)([^A-Za-z]|$)' THEN 'LOGOUT'
      WHEN NEW.action ~* '(^|[^A-Za-z])(PASSWORD|PASSWORDS|OTP|TOKEN|TOKENS|ACTIVATE|ACTIVATION|REFRESH)([^A-Za-z]|$)' THEN 'SECURITY'
      WHEN NEW.action ~* '(^|[^A-Za-z])(ROLE|ROLES|PERMISSION|PERMISSIONS|SCOPE|SUPERADMIN|SUPERADMINS|EMPLOYEE|EMPLOYEES)([^A-Za-z]|$)' THEN 'ACCESS'
      WHEN NEW.action ~* '(^|[^A-Za-z])(UPLOAD|UPLOADS|IMPORT|IMPORTS)([^A-Za-z]|$)' THEN 'UPLOAD'
      WHEN NEW.action ~* '(^|[^A-Za-z])(PRINT|PRINTS)([^A-Za-z]|$)' THEN 'PRINT'
      WHEN NEW.action ~* '(^|[^A-Za-z])(DOWNLOAD|DOWNLOADS)([^A-Za-z]|$)' THEN 'DOWNLOAD'
      WHEN NEW.action ~* '(^|[^A-Za-z])(EXPORT|EXPORTS)([^A-Za-z]|$)' THEN 'EXPORT'
      WHEN NEW.action ~* '(^|[^A-Za-z])(VIEW|OPEN|READ)([^A-Za-z]|$)' THEN 'VIEW'
      WHEN NEW.action ~* '(^|[^A-Za-z])(DELETE|REMOVE|DEACTIVATE|CANCEL|VOID|RETIRE|REJECT|REVERSE)([^A-Za-z]|$)' THEN 'DELETE'
      WHEN NEW.action ~* '(^|[^A-Za-z])(CREATE|ADD|REGISTER|RECEIVE|ISSUE|BILL|NEW|ONBOARD|START|ORDER|RAISE|SEND|SHARE)([^A-Za-z]|$)' THEN 'CREATE'
      WHEN NEW.action ~* '(^|[^A-Za-z])(UPDATE|CHANGE|SAVE|SET|EDIT|REPLACE|APPROVE|REACTIVATE|CHOOSE|AMEND|CORRECT|ADJUST|TOGGLE|ENABLE|DISABLE|RESET|SWITCH|MARK|COMPLETE|CLOSE|SUBMIT)([^A-Za-z]|$)' THEN 'UPDATE'
      ELSE 'OTHER'
    END;
  END IF;
  IF NEW.hq_user_id IS NOT NULL AND (NEW.actor_name IS NULL OR NEW.actor_role IS NULL) THEN
    BEGIN
      SELECT coalesce(NEW.actor_name, h.display_name),
             coalesce(NEW.actor_role, CASE WHEN h.indigo_role = 'EMPLOYEE' THEN 'HQ_STAFF' ELSE 'HQ_ADMIN' END)
      INTO NEW.actor_name, NEW.actor_role
      FROM hq_users h WHERE h.id = NEW.hq_user_id;
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hq_activity_log_fill BEFORE INSERT ON "hq_activity_log" FOR EACH ROW EXECUTE FUNCTION hq_activity_log_fill();
