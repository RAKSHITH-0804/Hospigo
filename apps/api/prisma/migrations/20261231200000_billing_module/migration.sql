-- Billing becomes a module of its own, listed and switched like OPD, IPD, Radiology and Pharmacy. No permission
-- code, grant, role or row level security policy changes.
--
-- So that nobody loses the collection report, Billing is switched ON for every hospital that has one of those
-- four on, and for every branch of it where one of them is on. Existing rows are never changed or removed.

-- The module tables have forced row level security: a role held back by it would see no hospital here and the
-- statements below would silently do nothing. So the migration stops loudly instead.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'billing module: role % is held back by row level security and would see no hospital', current_user;
  END IF;
END $$;

INSERT INTO "modules" ("id", "code", "name", "is_active", "created_at", "updated_at")
VALUES (cuid_like(), 'BILLING', 'Billing', true, now(), now())
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "hospital_module_subscriptions"
  ("id", "tenant_id", "module_id", "is_active", "created_at", "updated_at")
SELECT cuid_like(), held."tenant_id", billing."id", true, now(), now()
FROM (
  SELECT DISTINCT s."tenant_id"
  FROM "hospital_module_subscriptions" s
  JOIN "modules" m ON m."id" = s."module_id"
  WHERE s."is_active" AND m."code" IN ('OPD', 'IPD', 'RADIOLOGY', 'PHARMACY')
) held
CROSS JOIN "modules" billing
WHERE billing."code" = 'BILLING'
ON CONFLICT ("tenant_id", "module_id") DO NOTHING;

INSERT INTO "branch_modules"
  ("id", "tenant_id", "branch_id", "module_id", "enabled_by_indigo", "restricted_by_hospital",
   "is_active", "created_at", "updated_at")
SELECT cuid_like(), working."tenant_id", working."branch_id", billing."id", true, false, true, now(), now()
FROM (
  SELECT DISTINCT bm."tenant_id", bm."branch_id"
  FROM "branch_modules" bm
  JOIN "modules" m ON m."id" = bm."module_id"
  JOIN "hospital_module_subscriptions" s
    ON s."tenant_id" = bm."tenant_id" AND s."module_id" = bm."module_id"
  WHERE bm."is_active" AND bm."enabled_by_indigo" AND NOT bm."restricted_by_hospital" AND s."is_active"
    AND m."code" IN ('OPD', 'IPD', 'RADIOLOGY', 'PHARMACY')
) working
CROSS JOIN "modules" billing
WHERE billing."code" = 'BILLING'
ON CONFLICT ("tenant_id", "branch_id", "module_id") DO NOTHING;
