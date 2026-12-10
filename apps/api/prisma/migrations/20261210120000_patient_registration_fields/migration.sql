-- Patient registration form (manager's design, 10 Dec 2026): the optional fields Title, Relation, Relative name,
-- Consultant, Referred by, Category, Organisation and Staff number, added to EVERY existing hospital through the
-- same mechanism as every other custom field (patient_custom_fields + options + patient_field_settings).
--
--  * Each field is optional (is_required = false) and switched on; the hospital can rename, move, require or
--    switch off any of them afterwards in Settings. Saved answers are never deleted.
--  * A hospital that already has a custom field with the same code OR the same name (any letters) keeps its own
--    field untouched: nothing is overwritten or duplicated.
--  * The new fields follow the hospital's existing fields in the form order (sort_order = highest + 1, +2, ...).
--  * The Title sits in the PERSONAL section, Relation and Relative name in RELATIVE (the patient label prints that
--    section as "the relative"), the others in OTHER.
--  * No table, column, index, grant or policy changes: the tables keep their row level security. The codes are the
--    ones the registration form and the patient label already read (relation_type, relative_name).
--  * New hospitals get the same set from the hospital starter (--registration-fields); keep the two in step with
--    REGISTRATION_FORM_FIELD_SET (patient-reference-fields.ts).

CREATE TEMP TABLE "_pf_defs" (
  "code" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "data_type" "patient_custom_field_data_type" NOT NULL,
  "section" "patient_field_section" NOT NULL,
  "rank" INTEGER NOT NULL
);
INSERT INTO "_pf_defs" ("code", "label", "data_type", "section", "rank") VALUES
  ('title', 'Title', 'DROPDOWN', 'PERSONAL', 1),
  ('relation_type', 'Relation', 'DROPDOWN', 'RELATIVE', 2),
  ('relative_name', 'Relative name', 'TEXT', 'RELATIVE', 3),
  ('consultant', 'Consultant', 'TEXT', 'OTHER', 4),
  ('referred_by', 'Referred by', 'TEXT', 'OTHER', 5),
  ('category', 'Category', 'DROPDOWN', 'OTHER', 6),
  ('organisation', 'Organisation', 'TEXT', 'OTHER', 7),
  ('staff_number', 'Staff number', 'TEXT', 'OTHER', 8);

CREATE TEMP TABLE "_pf_options" (
  "code" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "position" INTEGER NOT NULL
);
INSERT INTO "_pf_options" ("code", "label", "position") VALUES
  ('title', 'Mr.', 0), ('title', 'Mrs.', 1), ('title', 'Ms.', 2), ('title', 'Master', 3),
  ('title', 'Baby', 4), ('title', 'Dr.', 5),
  ('relation_type', 'S/o', 0), ('relation_type', 'D/o', 1), ('relation_type', 'W/o', 2),
  ('relation_type', 'H/o', 3), ('relation_type', 'F/o', 4), ('relation_type', 'M/o', 5),
  ('relation_type', 'Other', 6),
  ('category', 'General', 0), ('category', 'Staff', 1), ('category', 'Senior citizen', 2),
  ('category', 'Insured', 3);

-- one row per hospital and missing field, with the id the field will get
CREATE TEMP TABLE "_pf_new" AS
SELECT
  'pcf' || replace(gen_random_uuid()::text, '-', '') AS "id",
  h."id" AS "tenant_id",
  d."code", d."label", d."data_type", d."section", d."rank",
  COALESCE(
    (SELECT max(s."sort_order") FROM "patient_field_settings" s WHERE s."tenant_id" = h."id"),
    0
  ) AS "base_order"
FROM "hospitals" h
CROSS JOIN "_pf_defs" d
WHERE NOT EXISTS (
  SELECT 1 FROM "patient_custom_fields" f
  WHERE f."tenant_id" = h."id"
    AND (f."code" = d."code" OR lower(f."label") = lower(d."label"))
);

INSERT INTO "patient_custom_fields"
  ("id", "tenant_id", "code", "label", "data_type", "section", "is_active", "created_at", "updated_at")
SELECT "id", "tenant_id", "code", "label", "data_type", "section", true, now(), now()
FROM "_pf_new";

INSERT INTO "patient_custom_field_options"
  ("id", "tenant_id", "field_id", "label", "sort_order", "is_active", "created_at", "updated_at")
SELECT
  'pco' || replace(gen_random_uuid()::text, '-', ''),
  n."tenant_id", n."id", o."label", o."position", true, now(), now()
FROM "_pf_new" n
JOIN "_pf_options" o ON o."code" = n."code";

INSERT INTO "patient_field_settings"
  ("id", "tenant_id", "custom_field_id", "is_enabled", "is_required", "label", "sort_order",
   "changed_at", "created_at", "updated_at")
SELECT
  'pfs' || replace(gen_random_uuid()::text, '-', ''),
  n."tenant_id", n."id", true, false, n."label", n."base_order" + n."rank",
  now(), now(), now()
FROM "_pf_new" n;

DROP TABLE "_pf_new";
DROP TABLE "_pf_options";
DROP TABLE "_pf_defs";
