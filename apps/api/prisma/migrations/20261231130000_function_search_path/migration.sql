-- Money guards step 1 (docs/ipd/money-guards-plan.md, finding 1).
--
-- PostgreSQL looks in the session's temporary schema FIRST for a table or type name unless the search path names
-- pg_temp itself. A function with "search_path = pg_catalog, public" could therefore be given a temporary table
-- wearing the name of a money table: the function then writes it, and a trigger the caller put on it runs with
-- the function owner's rights. So every function of ours in the public schema ends its search path with pg_temp.
--
-- Functions that belong to an extension are left alone. ALTER changes only this setting: the body, the owner,
-- SECURITY DEFINER and who may run the function stay as they were. A later CREATE OR REPLACE must carry the
-- SET line again (function-safety-db.spec.ts fails if it does not).

DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS fn
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND p.proowner = current_user::regrole
       AND NOT EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER ROUTINE %s SET search_path = pg_catalog, public, pg_temp', f.fn);
  END LOOP;
END $$;

-- The functions that belong to hospigo_security are changed as that role, their owner.
SET ROLE hospigo_security;
DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS fn
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND p.proowner = current_user::regrole
       AND NOT EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER ROUTINE %s SET search_path = pg_catalog, public, pg_temp', f.fn);
  END LOOP;
END $$;
RESET ROLE;

-- A function of a third owner would have been skipped in silence: stop instead.
DO $$
DECLARE
  missed text;
BEGIN
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO missed
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND NOT EXISTS (SELECT 1 FROM pg_depend d
                      WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
     AND NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false);
  IF missed IS NOT NULL THEN
    RAISE EXCEPTION 'functions without pg_temp at the end of their search path: %', missed;
  END IF;
END $$;
