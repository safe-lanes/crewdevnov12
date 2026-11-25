-- A status-only or actor-only direct INSERT is also a decision recording.
-- Pending administrative assignments have NULL decision fields and sequence 0.
CREATE OR REPLACE FUNCTION recruitment_c1_initial_decision_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW.decision_sequence=0 AND (NEW.status IS NOT NULL OR NEW.decision_by_uuid IS NOT NULL
    OR NEW.decision_by_name IS NOT NULL OR NEW.decision_by_designation IS NOT NULL) THEN
    RAISE EXCEPTION 'Every C1 decision change requires its append-only history entry';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS recruitment_c1_initial_decision_guard ON cand_approvals;
CREATE TRIGGER recruitment_c1_initial_decision_guard BEFORE INSERT ON cand_approvals
  FOR EACH ROW EXECUTE FUNCTION recruitment_c1_initial_decision_guard();
