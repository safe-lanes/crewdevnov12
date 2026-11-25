-- Next release only. No legacy backfill, grants or decision rows are inserted.
-- Rollback limitation: refuse while Part C denials, verified assignments,
-- replacement provenance or decision history exist. Never alter/delete drafts,
-- decisions or history to make rollback succeed. See rollback/0284 counterpart.
ALTER TABLE adm_recruitment_section_overrides DROP CONSTRAINT IF EXISTS adm_recruitment_section_overrides_resource_key_check;
ALTER TABLE adm_recruitment_section_overrides ADD CONSTRAINT adm_recruitment_section_overrides_resource_key_check
  CHECK(resource_key IN ('recruitment.part_a',
  'recruitment.part_b.b1','recruitment.part_b.b2','recruitment.part_b.b3','recruitment.part_b.b4',
  'recruitment.part_b.b5','recruitment.part_b.b6','recruitment.part_b.b7','recruitment.part_b.b8',
  'recruitment.part_c.c1','recruitment.part_c.c2','recruitment.part_c.c3'));
ALTER TABLE cand_approvals
  ADD COLUMN IF NOT EXISTS assigned_name text,
  ADD COLUMN IF NOT EXISTS assigned_designation text,
  ADD COLUMN IF NOT EXISTS assigned_at timestamptz,
  ADD COLUMN IF NOT EXISTS assigned_by_uuid uuid,
  ADD COLUMN IF NOT EXISTS decision_by_uuid uuid,
  ADD COLUMN IF NOT EXISTS decision_by_name text,
  ADD COLUMN IF NOT EXISTS decision_by_designation text,
  ADD COLUMN IF NOT EXISTS decided_at timestamptz,
  ADD COLUMN IF NOT EXISTS decision_sequence integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS replaces_approval_uuid text,
  ADD COLUMN IF NOT EXISTS replacement_reason text;

CREATE TABLE IF NOT EXISTS recruitment_c1_decision_history(
  submission_uuid uuid PRIMARY KEY,
  approval_uuid text NOT NULL REFERENCES cand_approvals(approval_uuid),
  candidate_uuid text NOT NULL,
  sequence_number integer NOT NULL CHECK(sequence_number>0),
  actor_uuid uuid NOT NULL,
  actor_name text NOT NULL,
  actor_designation text NOT NULL,
  submitted_at timestamptz NOT NULL,
  previous_decision jsonb NOT NULL CHECK(jsonb_typeof(previous_decision)='object'),
  new_decision jsonb NOT NULL CHECK(jsonb_typeof(new_decision)='object'),
  UNIQUE(approval_uuid,sequence_number)
);
-- Reuse #457's database append-only guards, not a second mutability policy.
DROP TRIGGER IF EXISTS recruitment_c1_immutable_rows ON recruitment_c1_decision_history;
CREATE TRIGGER recruitment_c1_immutable_rows BEFORE UPDATE OR DELETE ON recruitment_c1_decision_history
  FOR EACH ROW EXECUTE FUNCTION recruitment_screening_refuse_rewrite();
DROP TRIGGER IF EXISTS recruitment_c1_immutable_truncate ON recruitment_c1_decision_history;
CREATE TRIGGER recruitment_c1_immutable_truncate BEFORE TRUNCATE ON recruitment_c1_decision_history
  FOR EACH STATEMENT EXECUTE FUNCTION recruitment_screening_refuse_rewrite();

CREATE OR REPLACE FUNCTION recruitment_c1_snapshot(p cand_approvals) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object('approvalDate',p.approval_date,'status',p.status,
    'approvalResult',p.approval_result,'comments',p.comments)
$$;
CREATE OR REPLACE FUNCTION recruitment_c1_identity_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.decision_sequence>0 THEN RAISE EXCEPTION 'C1 decisions with history cannot be deleted'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' THEN
    IF NEW.rec_can_uuid IS DISTINCT FROM OLD.rec_can_uuid OR NEW.approval_uuid IS DISTINCT FROM OLD.approval_uuid THEN
      RAISE EXCEPTION 'C1 ownership cannot change';
    END IF;
    IF OLD.assigned_at IS NULL THEN
      IF NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Legacy C1 identities are read-only; create an explicit verified replacement'; END IF;
      RETURN NEW;
    END IF;
    IF OLD.decision_sequence>0 AND (NEW.is_deleted IS DISTINCT FROM OLD.is_deleted
      OR NEW.approver_uuid IS DISTINCT FROM OLD.approver_uuid
      OR NEW.assigned_name IS DISTINCT FROM OLD.assigned_name
      OR NEW.assigned_designation IS DISTINCT FROM OLD.assigned_designation) THEN
      RAISE EXCEPTION 'A recorded C1 decision cannot be removed or reassigned';
    END IF;
  END IF;
  IF NEW.approver_uuid IS NULL OR NEW.approver_uuid !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (SELECT count(*) FROM master_users WHERE user_uuid=NEW.approver_uuid)<>1
    OR NEW.assigned_at IS NULL OR NEW.assigned_by_uuid IS NULL
    OR NEW.assigned_name IS NULL OR NEW.assigned_designation IS NULL THEN
    RAISE EXCEPTION 'C1 requires a verified user UUID and frozen assignment facts';
  END IF;
  IF NEW.replaces_approval_uuid IS NOT NULL AND
    (nullif(btrim(NEW.replacement_reason),'') IS NULL OR NOT EXISTS(
      SELECT 1 FROM cand_approvals a WHERE a.approval_uuid=NEW.replaces_approval_uuid
        AND a.rec_can_uuid=NEW.rec_can_uuid AND NOT coalesce(a.is_deleted,false))) THEN
    RAISE EXCEPTION 'A legacy replacement needs its exact source and a written reason';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS recruitment_c1_identity_guard ON cand_approvals;
CREATE TRIGGER recruitment_c1_identity_guard BEFORE INSERT OR UPDATE OR DELETE ON cand_approvals
  FOR EACH ROW EXECUTE FUNCTION recruitment_c1_identity_guard();

CREATE OR REPLACE FUNCTION recruitment_c1_validate_history() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE p cand_approvals; prev recruitment_c1_decision_history;
BEGIN
  SELECT * INTO p FROM cand_approvals WHERE approval_uuid=NEW.approval_uuid FOR UPDATE;
  IF NOT FOUND OR p.rec_can_uuid<>NEW.candidate_uuid OR p.decision_sequence<>NEW.sequence_number
    OR p.decision_by_uuid IS DISTINCT FROM NEW.actor_uuid
    OR p.decision_by_name IS DISTINCT FROM NEW.actor_name
    OR p.decision_by_designation IS DISTINCT FROM NEW.actor_designation
    OR p.decided_at IS DISTINCT FROM NEW.submitted_at
    OR recruitment_c1_snapshot(p)<>NEW.new_decision THEN
    RAISE EXCEPTION 'C1 history does not match its recorded decision';
  END IF;
  IF NEW.sequence_number>1 THEN
    SELECT * INTO prev FROM recruitment_c1_decision_history
      WHERE approval_uuid=NEW.approval_uuid AND sequence_number=NEW.sequence_number-1;
    IF NOT FOUND OR prev.new_decision<>NEW.previous_decision THEN
      RAISE EXCEPTION 'C1 decision history chain is incomplete';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS recruitment_c1_validate_history ON recruitment_c1_decision_history;
CREATE TRIGGER recruitment_c1_validate_history BEFORE INSERT ON recruitment_c1_decision_history
  FOR EACH ROW EXECUTE FUNCTION recruitment_c1_validate_history();

CREATE OR REPLACE FUNCTION recruitment_c1_require_history() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE previous jsonb; h recruitment_c1_decision_history; changed boolean;
BEGIN
  IF TG_OP='INSERT' THEN
    previous=jsonb_build_object('approvalDate',NULL,'status',NULL,'approvalResult',NULL,'comments',NULL);
    changed=NEW.decision_sequence>0 OR NEW.decided_at IS NOT NULL OR
      NEW.approval_result IS NOT NULL OR NEW.comments IS NOT NULL OR NEW.approval_date IS NOT NULL;
  ELSE
    previous=recruitment_c1_snapshot(OLD);
    changed=recruitment_c1_snapshot(NEW) IS DISTINCT FROM previous
      OR NEW.decided_at IS DISTINCT FROM OLD.decided_at
      OR NEW.decision_sequence IS DISTINCT FROM OLD.decision_sequence
      OR NEW.decision_by_uuid IS DISTINCT FROM OLD.decision_by_uuid
      OR NEW.decision_by_name IS DISTINCT FROM OLD.decision_by_name
      OR NEW.decision_by_designation IS DISTINCT FROM OLD.decision_by_designation;
  END IF;
  IF NOT changed THEN RETURN NULL; END IF;
  SELECT * INTO h FROM recruitment_c1_decision_history
    WHERE approval_uuid=NEW.approval_uuid AND sequence_number=NEW.decision_sequence;
  IF NOT FOUND OR h.previous_decision<>previous OR h.new_decision<>recruitment_c1_snapshot(NEW)
    OR NEW.decision_sequence<>(CASE WHEN TG_OP='INSERT' THEN 1 ELSE OLD.decision_sequence+1 END) THEN
    RAISE EXCEPTION 'Every C1 decision change requires its append-only history entry';
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS recruitment_c1_require_history ON cand_approvals;
CREATE CONSTRAINT TRIGGER recruitment_c1_require_history AFTER INSERT OR UPDATE ON cand_approvals
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION recruitment_c1_require_history();
