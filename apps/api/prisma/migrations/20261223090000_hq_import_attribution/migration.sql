-- HQ data upload (Batch 3, D): Indigo uploads master data FOR a hospital through the hospital's own database door
-- (HQ never gets a grant on the import tables). The batch records WHO from HQ did it, so the upload is never credited to
-- a hospital person: created_by becomes optional, and exactly one of created_by or created_by_hq_user_id is set.
--   * created_by_hq_name is a snapshot of the HQ person's name (the hospital's own login cannot read HQ people).
--   * approved_by_hq_user_id is the HQ person who approved (a hospital person stays in approved_by).
-- No role, grant or policy changes: import_batches keeps its table-level SELECT, INSERT and UPDATE for hospigo_app.

ALTER TABLE "import_batches"
  ALTER COLUMN "created_by" DROP NOT NULL,
  ADD COLUMN "created_by_hq_user_id" TEXT,
  ADD COLUMN "created_by_hq_name" TEXT,
  ADD COLUMN "approved_by_hq_user_id" TEXT;

ALTER TABLE "import_batches"
  ADD CONSTRAINT "import_batches_one_creator_chk"
  CHECK (("created_by" IS NOT NULL) <> ("created_by_hq_user_id" IS NOT NULL));

-- An approval may now be by an Indigo person: the status check accepts either kind of approver.
CREATE OR REPLACE FUNCTION import_batches_enforce_status_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- Same-status SET is refused (no-op status updates are not allowed).
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'import_batches: status no-op refused (already %)', OLD.status;
  END IF;

  -- Terminal states: no exit
  IF OLD.status IN ('UNDONE', 'FAILED') THEN
    RAISE EXCEPTION 'import_batches: status % is terminal; cannot move to %', OLD.status, NEW.status;
  END IF;

  IF OLD.status = 'DRAFT' AND NEW.status IN ('PREVIEWED', 'FAILED') THEN
    NULL;
  ELSIF OLD.status = 'PREVIEWED' AND NEW.status IN ('APPROVED', 'FAILED') THEN
    NULL;
  ELSIF OLD.status = 'APPROVED' AND NEW.status IN ('POSTED', 'FAILED') THEN
    NULL;
  ELSIF OLD.status = 'POSTED' AND NEW.status = 'UNDONE' THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'import_batches: illegal status transition % -> %', OLD.status, NEW.status;
  END IF;

  IF NEW.status = 'APPROVED' THEN
    IF (NEW.approved_by IS NULL AND NEW.approved_by_hq_user_id IS NULL) OR NEW.approved_at IS NULL THEN
      RAISE EXCEPTION 'import_batches: APPROVED requires an approver and approved_at';
    END IF;
  END IF;

  IF NEW.status = 'POSTED' THEN
    IF (OLD.approved_by IS NULL AND OLD.approved_by_hq_user_id IS NULL) OR OLD.approved_at IS NULL THEN
      RAISE EXCEPTION 'import_batches: POSTED requires an earlier approval';
    END IF;
  END IF;

  IF NEW.status = 'UNDONE' THEN
    IF NEW.undone_by IS NULL OR NEW.undone_at IS NULL
       OR NEW.undo_reason IS NULL OR length(btrim(NEW.undo_reason)) = 0 THEN
      RAISE EXCEPTION 'import_batches: UNDONE requires undone_by, undone_at and undo_reason';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
