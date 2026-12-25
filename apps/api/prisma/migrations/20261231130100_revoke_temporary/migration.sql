-- Money guards step 1: no application login may make temporary tables.
--
-- A new database gives every role the TEMPORARY right through PUBLIC. Nothing in the application uses temporary
-- tables, and a temporary table is how a function could be fooled (20261231130000). The database owner, who runs
-- the migrations, keeps the right. The same line is in scripts/db/create-roles.mjs and recreate-dev-db.mjs.

DO $$
DECLARE
  still text;
BEGIN
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
  -- A REVOKE by someone who may not revoke only warns, so ask the database whether it happened.
  SELECT string_agg(r.role_name, ', ') INTO still
    FROM unnest(ARRAY['public', 'hospigo_app', 'hospigo_hq', 'hospigo_patient', 'hospigo_security'])
         AS r(role_name)
   WHERE has_database_privilege(r.role_name, current_database(), 'TEMPORARY');
  IF still IS NOT NULL THEN
    RAISE EXCEPTION 'TEMPORARY on database % is still held by: %. Run this migration as the database owner.',
      current_database(), still;
  END IF;
END $$;
