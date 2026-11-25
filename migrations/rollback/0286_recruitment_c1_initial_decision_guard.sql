BEGIN;
-- Refuse to downgrade protection once verified data/history exists.
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM cand_approvals WHERE assigned_at IS NOT NULL)
    OR EXISTS(SELECT 1 FROM recruitment_c1_decision_history) THEN
    RAISE EXCEPTION 'Rollback refused: verified C1 records/history exist';
  END IF;
END $$;
DROP TRIGGER IF EXISTS recruitment_c1_initial_decision_guard ON cand_approvals;
DROP FUNCTION IF EXISTS recruitment_c1_initial_decision_guard();
COMMIT;
