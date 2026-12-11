-- Follow-up to 0320 (found by moving an existing assignment onto a vessel in the sync lab, 10 Dec 2026).
--
-- 0320 made the trigger on crew_assignments also touch the person's certificates, personal details and
-- sea service, so a person who is moved to (or newly assigned to) a vessel has them re-sent. The
-- assignment's own crew_assignment_rule_context row was left out: it is keyed by the assignment, its
-- updated_at did not change, so after a MOVE (an existing assignment gets a new vessel_uuid) the row
-- was in the vessel's scope but older than the ship's checkpoint and was never sent. Check Compliance
-- and the Training Matrix then read the assignment without its captured contract rank.
--
-- The trigger now touches that row too. The frozen-history trigger on the table only refuses a change of
-- the captured rank, source or joining history; touching updated_at is allowed. A brand new assignment has
-- no context row yet (it is created afterwards with its own updated_at), so there is nothing to touch.
-- Skips while a sync is replaying a received row (sync.bypass_trigger).
--
-- Safe to run again. Nothing is deleted.

CREATE OR REPLACE FUNCTION public.touch_crew_member_for_assignment()
RETURNS TRIGGER AS $$
BEGIN
  IF current_setting('sync.bypass_trigger', true) = 'true' THEN
    RETURN NEW;
  END IF;
  UPDATE public.crew_members_v2 SET updated_at = now() WHERE crew_uuid = NEW.crew_uuid;
  IF to_regclass('public.crew_training_courses') IS NOT NULL THEN
    UPDATE public.crew_training_courses SET updated_at = now() WHERE crew_uuid = NEW.crew_uuid;
  END IF;
  IF to_regclass('public.crew_personal_details') IS NOT NULL THEN
    UPDATE public.crew_personal_details SET updated_at = now() WHERE crew_uuid = NEW.crew_uuid;
  END IF;
  IF to_regclass('public.crew_sea_service') IS NOT NULL THEN
    UPDATE public.crew_sea_service SET updated_at = now() WHERE crew_uuid = NEW.crew_uuid;
  END IF;
  IF to_regclass('public.crew_assignment_rule_context') IS NOT NULL THEN
    UPDATE public.crew_assignment_rule_context SET updated_at = now() WHERE assign_uuid = NEW.assign_uuid;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql
SET search_path = pg_catalog, public;
