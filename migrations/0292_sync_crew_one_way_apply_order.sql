-- Crew data goes one way, office to ship (decision of 7 Dec 2026), and tables are applied in a
-- set order.
--
-- 1. sync_table_config.apply_order: the tables of a pull or a push are applied lowest number
--    first (parents before children). Default 100. Without it the order was whatever the
--    database returned.
-- 2. crew_members_v2 and crew_assignments become ONE_WAY_SHORE_TO_SHIP: only the office writes
--    them; the ship receives the people assigned to its vessel and those assignments.
--      crew_assignments  own scope, by vessel_uuid
--      crew_members_v2   scoped through crew_assignments (a person with an assignment to the vessel)
--    On a database that already has these rows registered another way (a development database
--    had both as BOTH_EDITABLE) this replaces that on purpose: the office owns them.
--    crew_sea_service stays office-only and is NOT registered: the ship has no copy and no screen for it.
-- 3. The sync reads whole rows by updated_at, so updated_at must change on every update:
--    the 0281 trigger goes on both tables (replaces 0150's trigger of the same name).
-- 4. A person who already existed gets an assignment to the vessel: the person row itself did
--    not change, so it would never be sent. A trigger on crew_assignments touches the person
--    row. It does nothing while a sync is replaying a received row (sync.bypass_trigger).
--
-- Safe to run again. Nothing is deleted.

ALTER TABLE sync_table_config ADD COLUMN IF NOT EXISTS apply_order integer NOT NULL DEFAULT 100;

-- Parents before children. Rest Hours: month record, crew record, daily rows, then the rest.
UPDATE sync_table_config SET apply_order = 10 WHERE table_name IN ('rh_vessel_records_v2', 'vessel_planning_v2');
UPDATE sync_table_config SET apply_order = 20 WHERE table_name IN ('rh_crew_records_v2', 'vessel_planning_attachments_v2');
UPDATE sync_table_config SET apply_order = 30 WHERE table_name = 'rh_daily_records_v2';
UPDATE sync_table_config SET apply_order = 40 WHERE table_name IN (
  'rh_vessel_violation_comments_v2', 'rh_office_violation_comments_v2', 'rh_nc_reports_v2',
  'rh_fixed_tasks_v2', 'rh_variable_tasks_v2', 'rh_dateline_adjustments_v2');

-- crew_assignments first in the table, so the scope join of crew_members_v2 can read it; the
-- apply order below puts the person before the assignment.
INSERT INTO sync_table_config (table_name, category, identity_column, scope_mode, vessel_column, notes, apply_order) VALUES
  ('crew_assignments', 'ONE_WAY_SHORE_TO_SHIP', 'assign_uuid', 'own', 'vessel_uuid',
   'Crew data is office-owned and goes to the ship of the vessel. The ship is read-only.', 20)
ON CONFLICT (table_name) DO UPDATE SET
  category = EXCLUDED.category, identity_column = EXCLUDED.identity_column,
  scope_mode = EXCLUDED.scope_mode, vessel_column = EXCLUDED.vessel_column,
  notes = EXCLUDED.notes, apply_order = EXCLUDED.apply_order, updated_at = now();

INSERT INTO sync_table_config
  (table_name, category, identity_column, scope_mode, vessel_column, parent_table, parent_fk_column, parent_identity_column, notes, apply_order) VALUES
  ('crew_members_v2', 'ONE_WAY_SHORE_TO_SHIP', 'crew_uuid', 'parent', NULL, 'crew_assignments', 'crew_uuid', 'crew_uuid',
   'Office-owned. A ship receives the people who have an assignment to its vessel (scope is read through crew_assignments).', 10)
ON CONFLICT (table_name) DO UPDATE SET
  category = EXCLUDED.category, identity_column = EXCLUDED.identity_column,
  scope_mode = EXCLUDED.scope_mode, vessel_column = EXCLUDED.vessel_column,
  parent_table = EXCLUDED.parent_table, parent_fk_column = EXCLUDED.parent_fk_column,
  parent_identity_column = EXCLUDED.parent_identity_column,
  notes = EXCLUDED.notes, apply_order = EXCLUDED.apply_order, updated_at = now();

-- updated_at trigger (0281's function and name).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['crew_members_v2', 'crew_assignments'] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = t AND column_name = 'updated_at') THEN
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'trg_' || t || '_updated_at', t);
      EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
                     'trg_' || t || '_updated_at', t);
    ELSE
      RAISE NOTICE 'crew sync: % or its updated_at column is missing here, trigger skipped', t;
    END IF;
  END LOOP;
END
$$;

-- A new or moved assignment makes the person row "changed" so it is sent with the assignment.
CREATE OR REPLACE FUNCTION public.touch_crew_member_for_assignment()
RETURNS TRIGGER AS $$
BEGIN
  -- The sync applier replaying a received row must not stamp anything.
  IF current_setting('sync.bypass_trigger', true) = 'true' THEN
    RETURN NEW;
  END IF;
  UPDATE public.crew_members_v2 SET updated_at = now() WHERE crew_uuid = NEW.crew_uuid;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql
SET search_path = pg_catalog, public;

DO $$
BEGIN
  IF to_regclass('public.crew_assignments') IS NOT NULL AND to_regclass('public.crew_members_v2') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_crew_assignments_touch_member ON public.crew_assignments;
    CREATE TRIGGER trg_crew_assignments_touch_member
      AFTER INSERT OR UPDATE OF vessel_uuid, is_deleted ON public.crew_assignments
      FOR EACH ROW EXECUTE FUNCTION public.touch_crew_member_for_assignment();
  END IF;
END
$$;
