-- Refuse rollback until an operator has dealt with all new records through an
-- approved procedure. This rollback never deletes/edits decisions or history.
BEGIN;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM recruitment_c1_decision_history)
    OR EXISTS(SELECT 1 FROM cand_approvals WHERE assigned_at IS NOT NULL OR decision_sequence>0 OR replaces_approval_uuid IS NOT NULL)
    OR EXISTS(SELECT 1 FROM adm_recruitment_section_overrides WHERE resource_key LIKE 'recruitment.part_c.%') THEN
    RAISE EXCEPTION 'Rollback refused: Part C verified records, history or denials must not be discarded';
  END IF;
END $$;
DROP TRIGGER IF EXISTS recruitment_c1_require_history ON cand_approvals;
DROP TRIGGER IF EXISTS recruitment_c1_identity_guard ON cand_approvals;
DROP FUNCTION IF EXISTS recruitment_c1_require_history();
DROP TABLE recruitment_c1_decision_history;
DROP FUNCTION IF EXISTS recruitment_c1_validate_history();
DROP FUNCTION IF EXISTS recruitment_c1_identity_guard();
DROP FUNCTION IF EXISTS recruitment_c1_snapshot(cand_approvals);
ALTER TABLE cand_approvals DROP COLUMN assigned_name,DROP COLUMN assigned_designation,
  DROP COLUMN assigned_at,DROP COLUMN assigned_by_uuid,DROP COLUMN decision_by_uuid,
  DROP COLUMN decision_by_name,DROP COLUMN decision_by_designation,DROP COLUMN decided_at,
  DROP COLUMN decision_sequence,DROP COLUMN replaces_approval_uuid,DROP COLUMN replacement_reason;
ALTER TABLE adm_recruitment_section_overrides DROP CONSTRAINT adm_recruitment_section_overrides_resource_key_check;
ALTER TABLE adm_recruitment_section_overrides ADD CONSTRAINT adm_recruitment_section_overrides_resource_key_check CHECK(resource_key IN (
 'recruitment.part_a','recruitment.part_b.b1','recruitment.part_b.b2','recruitment.part_b.b3','recruitment.part_b.b4',
 'recruitment.part_b.b5','recruitment.part_b.b6','recruitment.part_b.b7','recruitment.part_b.b8'));
COMMIT;
