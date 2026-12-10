-- Handwritten (pen) consultation notes (11 Dec 2026).
--
-- A doctor may write the Symptoms, Diagnosis or Advice block with the pen. The strokes are stored as JSON (points
-- with x, y, pressure and time), never as a picture. A background job converts them to text on the hospital's own
-- server; the text is also written into the old note column (complaints, diagnosis, advice) by the API, so search,
-- Admin amend versions and old reports keep working.
--
--   consultation_note_inks: one LIVE row per (consultation, field), version_id NULL. When an Admin amends a COMPLETED
--   note, the API first writes the new consultation_versions row, then COPIES the live ink to a history row
--   (version_id set = "the ink as it was before that version"), then updates the live row. The trigger below enforces
--   exactly that order, so the original ink is never lost. History rows are never changed or deleted.
--
-- Also two OPD settings: handwriting_conversion (on/off per hospital) and pen_allow_mouse (lets a mouse write on a computer).

CREATE TYPE "consultation_note_field" AS ENUM ('SYMPTOMS', 'DIAGNOSIS', 'ADVICE');
CREATE TYPE "consultation_note_source" AS ENUM ('TYPED', 'PEN');
CREATE TYPE "ink_conversion_status" AS ENUM ('NONE', 'PENDING', 'DONE', 'FAILED');

ALTER TABLE "opd_settings"
  ADD COLUMN "handwriting_conversion" boolean NOT NULL DEFAULT true,
  ADD COLUMN "pen_allow_mouse" boolean NOT NULL DEFAULT false;

CREATE TABLE "consultation_note_inks" (
  "id" text NOT NULL,
  "tenant_id" text NOT NULL,
  "branch_id" text NOT NULL,
  "consultation_id" text NOT NULL,
  "visit_id" text NOT NULL,
  "field" "consultation_note_field" NOT NULL,
  "source" "consultation_note_source" NOT NULL DEFAULT 'PEN',
  "strokes" jsonb NOT NULL,
  "converted_text" text,
  "conversion_status" "ink_conversion_status" NOT NULL DEFAULT 'PENDING',
  "version_id" text,
  "created_at" timestamptz(3) NOT NULL DEFAULT now(),
  "updated_at" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "consultation_note_inks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "consultation_note_inks_strokes_type_chk" CHECK (jsonb_typeof("strokes") IN ('object', 'array')),
  -- 2 MB of JSON per field (the API also refuses more than 50,000 points)
  CONSTRAINT "consultation_note_inks_strokes_size_chk" CHECK (octet_length("strokes"::text) <= 2097152),
  CONSTRAINT "consultation_note_inks_text_len_chk" CHECK ("converted_text" IS NULL OR char_length("converted_text") <= 4000)
);

-- the composite foreign key below needs this unique key on the versions table
CREATE UNIQUE INDEX "consultation_versions_tenant_consultation_id_key"
  ON "consultation_versions"("tenant_id", "consultation_id", "id");

ALTER TABLE "consultation_note_inks"
  ADD CONSTRAINT "consultation_note_inks_tenant_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "consultation_note_inks_consultation_fkey" FOREIGN KEY ("tenant_id", "consultation_id", "visit_id", "branch_id")
    REFERENCES "consultations"("tenant_id", "id", "visit_id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "consultation_note_inks_version_fkey" FOREIGN KEY ("tenant_id", "consultation_id", "version_id")
    REFERENCES "consultation_versions"("tenant_id", "consultation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- one live row per field; several history rows (one per amend version) may exist
CREATE UNIQUE INDEX "consultation_note_inks_live_uq"
  ON "consultation_note_inks"("tenant_id", "consultation_id", "field") WHERE "version_id" IS NULL;
CREATE UNIQUE INDEX "consultation_note_inks_history_uq"
  ON "consultation_note_inks"("tenant_id", "consultation_id", "field", "version_id") WHERE "version_id" IS NOT NULL;
CREATE INDEX "consultation_note_inks_visit_idx" ON "consultation_note_inks"("tenant_id", "visit_id");

ALTER TABLE "consultation_note_inks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "consultation_note_inks" FORCE ROW LEVEL SECURITY;
CREATE POLICY consultation_note_inks_app_all ON consultation_note_inks FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE consultation_note_inks TO hospigo_app;
GRANT UPDATE ("source", "strokes", "converted_text", "conversion_status", "updated_at") ON TABLE consultation_note_inks TO hospigo_app;
GRANT ALL ON TABLE consultation_note_inks TO hospigo_owner;

-- ---------------------------------------------------------------------------------------------
-- The freeze rule
--   * Nothing is ever deleted (history is kept; a doctor who goes back to typing only flips source to TYPED).
--   * A history row (version_id set) is never changed.
--   * While the note is a DRAFT the live row changes freely.
--   * Once the note is COMPLETED the live row can change ONLY
--       (a) when a background conversion finishes: the row is PENDING and strokes and source stay the same, or
--       (b) in an Admin amend: a consultation_versions row was created in THIS transaction AND a history row already
--           holds the old state (same field, strokes, text, source). The API copies first, then updates.
--     A NEW live row on a completed note needs the same version-in-this-transaction proof.
-- ---------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION consultation_note_inks_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_status text;
  v_version_now boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'note ink is never deleted' USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.version_id IS NOT NULL THEN
      RAISE EXCEPTION 'a saved ink version is never changed' USING ERRCODE = '23514';
    END IF;
    IF NEW.version_id IS DISTINCT FROM OLD.version_id OR NEW.field <> OLD.field
       OR NEW.consultation_id <> OLD.consultation_id OR NEW.tenant_id <> OLD.tenant_id THEN
      RAISE EXCEPTION 'ink identity cannot change' USING ERRCODE = '23514';
    END IF;
  END IF;

  -- a history row is only ever inserted (by the amend); nothing more to check
  IF TG_OP = 'INSERT' AND NEW.version_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT status::text INTO v_status FROM consultations
   WHERE tenant_id = NEW.tenant_id AND id = NEW.consultation_id;
  IF v_status IS DISTINCT FROM 'COMPLETED' THEN
    RETURN NEW;
  END IF;

  -- COMPLETED note
  IF TG_OP = 'UPDATE' AND OLD.conversion_status = 'PENDING'
     AND NEW.strokes = OLD.strokes AND NEW.source = OLD.source THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM consultation_versions v
     WHERE v.tenant_id = NEW.tenant_id AND v.consultation_id = NEW.consultation_id AND v.xmin = pg_current_xact_id()::xid
  ) INTO v_version_now;
  IF NOT v_version_now THEN
    RAISE EXCEPTION 'the ink of a completed note changes only in an Admin amend' USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' AND NOT EXISTS (
    SELECT 1 FROM consultation_note_inks h
     WHERE h.tenant_id = OLD.tenant_id AND h.consultation_id = OLD.consultation_id AND h.field = OLD.field
       AND h.version_id IS NOT NULL AND h.source = OLD.source AND h.strokes = OLD.strokes
       AND h.converted_text IS NOT DISTINCT FROM OLD.converted_text
       AND h.xmin = pg_current_xact_id()::xid
  ) THEN
    RAISE EXCEPTION 'the old ink must be copied to a version before it is changed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER consultation_note_inks_guard BEFORE INSERT OR UPDATE OR DELETE ON consultation_note_inks
  FOR EACH ROW EXECUTE FUNCTION consultation_note_inks_guard();
CREATE TRIGGER consultation_note_inks_refuse_truncate BEFORE TRUNCATE ON consultation_note_inks
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();

-- ---------------------------------------------------------------------------------------------
-- "A finished note says something" now also counts pen writing.
-- The old CHECK (complaints or diagnosis not blank) could not see the ink table, and a doctor whose handwriting could not
-- be converted must still be able to complete the note. The same rule moves into the guard trigger: a note is completed
-- only when complaints or diagnosis hold text, OR the doctor wrote Symptoms or Diagnosis with the pen.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "consultations" DROP CONSTRAINT "consultations_content_chk";

CREATE OR REPLACE FUNCTION consultations_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_status text;
BEGIN
  IF (NEW.tenant_id, NEW.branch_id, NEW.visit_id, NEW.doctor_profile_id, NEW.created_at)
     IS DISTINCT FROM
     (OLD.tenant_id, OLD.branch_id, OLD.visit_id, OLD.doctor_profile_id, OLD.created_at) THEN
    RAISE EXCEPTION 'consultation identity columns are immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'COMPLETED' THEN
    RAISE EXCEPTION 'a completed note cannot be changed (write an addendum)' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'COMPLETED' THEN
    SELECT status::text INTO v_status
      FROM opd_visits WHERE tenant_id = NEW.tenant_id AND id = NEW.visit_id FOR SHARE;
    IF v_status IS DISTINCT FROM 'IN_CONSULTATION' THEN
      RAISE EXCEPTION 'a note can only be completed while the visit is in consultation' USING ERRCODE = '23514';
    END IF;
    -- (kept from the doctor-details migration) the copy of the doctor's details taken at completion
    SELECT jsonb_build_object(
             'name', u.display_name,
             'printedName', d.printed_name,
             'department', d.department,
             'qualifications', d.qualifications,
             'speciality', d.speciality,
             'registrationNo', d.registration_no,
             'signatureImageId', (
               SELECT s.id FROM stored_images s
                WHERE s.tenant_id = d.tenant_id AND s.doctor_profile_id = d.id
                  AND s.purpose = 'DOCTOR_SIGNATURE' AND s.is_current
             )
           )
      INTO NEW.doctor_details
      FROM doctor_profiles d
      JOIN users u ON u.tenant_id = d.tenant_id AND u.id = d.user_id
     WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.doctor_profile_id;
    IF length(btrim(coalesce(NEW.complaints, ''))) = 0
       AND length(btrim(coalesce(NEW.diagnosis, ''))) = 0
       AND NOT EXISTS (
         SELECT 1 FROM consultation_note_inks i
          WHERE i.tenant_id = NEW.tenant_id AND i.consultation_id = NEW.id AND i.version_id IS NULL
            AND i.source = 'PEN' AND i.field IN ('SYMPTOMS', 'DIAGNOSIS')
       ) THEN
      RAISE EXCEPTION 'a finished note must say something (symptoms or diagnosis, typed or written with the pen)'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
