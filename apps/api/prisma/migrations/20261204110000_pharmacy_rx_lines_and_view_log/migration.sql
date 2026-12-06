-- Pharmacy P2a(a): the prescription inbox.
--
-- The inbox READS the OPD prescription (consultations, prescription_items) and never changes it. These two tables
-- are the pharmacy's own records:
--
-- pharmacy_rx_line_states: what the pharmacy did with one prescription line. No row means Pending. NOT_TAKEN and
--   BOUGHT_OUTSIDE are marked in this step; GIVEN and PARTLY_GIVEN are set later by dispensing. PENDING is the
--   value a person gets back to when a mark was a mistake. Expired is never stored: it is worked out from the
--   completion day and the validity setting when the line is read. One row per line (unique). The branch of the row
--   must be the branch of the prescription line (trigger).
-- pharmacy_rx_view_log: who opened or printed which prescription, and when (DPDP). Insert only.
--
-- Grants: hospigo_app gets SELECT and INSERT on both, and UPDATE of the state columns only on the line states;
-- never DELETE. hospigo_owner gets ALL. hospigo_hq, hospigo_patient and hospigo_security get nothing. Forced RLS.

CREATE TABLE "pharmacy_rx_line_states" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "prescription_item_id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "marked_by" TEXT NOT NULL,
    "marked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_rx_line_states_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_rx_line_states_state_chk"
      CHECK ("state" IN ('PENDING', 'GIVEN', 'PARTLY_GIVEN', 'NOT_TAKEN', 'BOUGHT_OUTSIDE'))
);

CREATE UNIQUE INDEX "pharmacy_rx_line_states_tenant_id_id_key" ON "pharmacy_rx_line_states"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_rx_line_states_item_key"
  ON "pharmacy_rx_line_states"("tenant_id", "prescription_item_id");

CREATE TABLE "pharmacy_rx_view_log" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "viewer_user_id" TEXT NOT NULL,
    "consultation_id" TEXT NOT NULL,
    "patient_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_rx_view_log_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_rx_view_log_action_chk" CHECK ("action" IN ('OPEN', 'PRINT'))
);

CREATE UNIQUE INDEX "pharmacy_rx_view_log_tenant_id_id_key" ON "pharmacy_rx_view_log"("tenant_id", "id");
CREATE INDEX "pharmacy_rx_view_log_branch_idx"
  ON "pharmacy_rx_view_log"("tenant_id", "branch_id", "created_at" DESC);
CREATE INDEX "pharmacy_rx_view_log_consultation_idx"
  ON "pharmacy_rx_view_log"("tenant_id", "consultation_id", "created_at" DESC);

ALTER TABLE "pharmacy_rx_line_states"
  ADD CONSTRAINT "pharmacy_rx_line_states_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_rx_line_states_branch_fkey"
    FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_rx_line_states_item_fkey"
    FOREIGN KEY ("tenant_id", "prescription_item_id") REFERENCES "prescription_items"("tenant_id", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_rx_line_states_user_fkey"
    FOREIGN KEY ("tenant_id", "marked_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_rx_view_log"
  ADD CONSTRAINT "pharmacy_rx_view_log_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_rx_view_log_branch_fkey"
    FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_rx_view_log_user_fkey"
    FOREIGN KEY ("tenant_id", "viewer_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_rx_view_log_consultation_fkey"
    FOREIGN KEY ("tenant_id", "consultation_id") REFERENCES "consultations"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_rx_view_log_patient_fkey"
    FOREIGN KEY ("tenant_id", "patient_id") REFERENCES "patients"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The row must be in the branch of the prescription line it marks (the application filters by branch too).
CREATE FUNCTION pharmacy_rx_line_states_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM prescription_items
       WHERE tenant_id = NEW.tenant_id AND id = NEW.prescription_item_id AND branch_id = NEW.branch_id
    ) THEN
      RAISE EXCEPTION 'pharmacy_rx_line_states: the line belongs to another branch' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.branch_id <> OLD.branch_id
       OR NEW.prescription_item_id <> OLD.prescription_item_id THEN
      RAISE EXCEPTION 'pharmacy_rx_line_states: only the state columns can change' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pharmacy_rx_line_states_biu BEFORE INSERT OR UPDATE ON "pharmacy_rx_line_states"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_rx_line_states_guard();

ALTER TABLE "pharmacy_rx_line_states" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_rx_line_states" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_rx_view_log" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_rx_view_log" FORCE ROW LEVEL SECURITY;

CREATE POLICY pharmacy_rx_line_states_app_all ON pharmacy_rx_line_states
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_rx_view_log_app_all ON pharmacy_rx_view_log
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT ON TABLE pharmacy_rx_line_states, pharmacy_rx_view_log TO hospigo_app;
GRANT UPDATE ("state", "marked_by", "marked_at") ON TABLE pharmacy_rx_line_states TO hospigo_app;
GRANT ALL ON TABLE pharmacy_rx_line_states, pharmacy_rx_view_log TO hospigo_owner;
