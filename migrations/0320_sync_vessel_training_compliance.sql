-- Vessel page on the ship: Training Matrix and Officer Matrix "Check Compliance" need data that
-- never reached the ship. Decision of 10 Dec 2026: the office sends it, one way, office to ship.
--
-- 1. sync_table_config.keep_id: the whole-row sync never copies the serial id. Four of the tables
--    below point at each other by integer id (adm_company_trainings_v2.training_master_id,
--    adm_company_training_requirements_v2.company_training_id and rank_id, and applicableTrainingIds
--    inside a saved matrix revision), so for those the ship must keep the office's id.
--    The provisioning file already loads those ids; keep_id keeps later changes on the same ids.
-- 2. updated_at on adm_training_matrix_equivalents_v2 and crew_assignment_rule_context. The sync reads
--    whole rows by updated_at and these two had none. No backfill UPDATE: both tables have a
--    trigger that refuses updates of saved history. The column default is enough (all existing
--    rows get the time of this migration, so they go to a ship once).
-- 3. The 12 tables are registered ONE_WAY_SHORE_TO_SHIP, in the order their foreign keys need.
--      adm_training_master_v2, adm_company_training_groups_v2, adm_available_ranks_v2   2
--      adm_company_trainings_v2                                                         3
--      adm_company_training_requirements_v2                                             4
--      adm_training_matrix_vessel_revisions_v2                                          5
--      adm_training_matrix_equivalents_v2  (FKs to the master and the revisions)       6
--      crew_assignment_rule_context (FK to crew_assignments, 20), crew_training_courses,
--      crew_personal_details, crew_sea_service                                          25
--    (people 10, assignments 20, plans 30, plan attachments 40: see 0315 and 0318.)
--    crew_sea_service was kept off the ship by decision P0-6 (7 Dec). That decision is reversed:
--    Check Compliance reads it.
-- 4. 0304's updated_at trigger on all 12 tables.
-- 5. A person who already existed gets an assignment to the vessel: their certificates, personal
--    details and sea service did not change, so they would never be sent. 0315's trigger on
--    crew_assignments touched the person row; it now touches these three tables too.
--
-- Not synced here: oil_major_rules (no uuid column; provisioning only), certificate files, and the
-- relief-planning readiness data (documents, visas, licenses, medicals). See the vessel sync guide.
--
-- Safe to run again.

ALTER TABLE sync_table_config ADD COLUMN IF NOT EXISTS keep_id boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF to_regclass('public.adm_training_matrix_equivalents_v2') IS NOT NULL THEN
    ALTER TABLE public.adm_training_matrix_equivalents_v2 ADD COLUMN IF NOT EXISTS updated_at timestamp NOT NULL DEFAULT now();
  END IF;
  IF to_regclass('public.crew_assignment_rule_context') IS NOT NULL THEN
    ALTER TABLE public.crew_assignment_rule_context ADD COLUMN IF NOT EXISTS updated_at timestamp NOT NULL DEFAULT now();
  END IF;
END
$$;

-- identity, scope (own / parent / none), keep_id, row filter, apply order.
INSERT INTO sync_table_config
  (table_name, category, identity_column, scope_mode, vessel_column, parent_table, parent_fk_column, parent_identity_column,
   row_filter, keep_id, apply_order, notes) VALUES
  ('adm_training_master_v2', 'ONE_WAY_SHORE_TO_SHIP', 'tm_uuid', 'none', NULL, NULL, NULL, NULL, NULL, true, 2,
   'Training Matrix reference list. Office-owned. Keeps the office id: company trainings point at it by id.'),
  ('adm_company_training_groups_v2', 'ONE_WAY_SHORE_TO_SHIP', 'ctg_uuid', 'none', NULL, NULL, NULL, NULL, NULL, false, 2,
   'Training Matrix groups. Office-owned. Referenced by code, so no id needed.'),
  ('adm_available_ranks_v2', 'ONE_WAY_SHORE_TO_SHIP', 'ar_uuid', 'none', NULL, NULL, NULL, NULL, NULL, true, 2,
   'Rank Master. Office-owned. Keeps the office id: training requirements point at it by id (rank_id).'),
  ('adm_company_trainings_v2', 'ONE_WAY_SHORE_TO_SHIP', 'ct_uuid', 'none', NULL, NULL, NULL, NULL, NULL, true, 3,
   'Company trainings of the Training Matrix. Office-owned. Keeps the office id: saved matrix revisions list these ids.'),
  ('adm_company_training_requirements_v2', 'ONE_WAY_SHORE_TO_SHIP', 'ctr_uuid', 'none', NULL, NULL, NULL, NULL, NULL, true, 4,
   'Mandatory / recommended cells of the Training Matrix. Office-owned.'),
  ('adm_training_matrix_vessel_revisions_v2', 'ONE_WAY_SHORE_TO_SHIP', 'tmvr_uuid', 'own', 'vessel_id', NULL, NULL, NULL, NULL, false, 5,
   'Saved Training Matrix of the vessel. Office-owned. vessel_id holds the vessel uuid.'),
  ('adm_training_matrix_equivalents_v2', 'ONE_WAY_SHORE_TO_SHIP', 'link_uuid', 'own', 'vessel_uuid', NULL, NULL, NULL,
   'revision_uuid IS NOT NULL', false, 6,
   'Accepted equivalent courses of a saved revision. Drafts stay in the office.'),
  ('crew_assignment_rule_context', 'ONE_WAY_SHORE_TO_SHIP', 'assign_uuid', 'parent', NULL, 'crew_assignments', 'assign_uuid', 'assign_uuid', NULL, false, 25,
   'Captured contract rank of an assignment. Office-owned. Applied after the assignment (foreign key).'),
  ('crew_training_courses', 'ONE_WAY_SHORE_TO_SHIP', 'train_uuid', 'parent', NULL, 'crew_assignments', 'crew_uuid', 'crew_uuid', NULL, false, 25,
   'Training certificates of the people assigned to the vessel. Office-owned. Certificate files do not sync.'),
  ('crew_personal_details', 'ONE_WAY_SHORE_TO_SHIP', 'cpd_uuid', 'parent', NULL, 'crew_assignments', 'crew_uuid', 'crew_uuid', NULL, false, 25,
   'Personal details (for example manning agent) of the people assigned to the vessel. Office-owned.'),
  ('crew_sea_service', 'ONE_WAY_SHORE_TO_SHIP', 'sea_uuid', 'parent', NULL, 'crew_assignments', 'crew_uuid', 'crew_uuid', NULL, false, 25,
   'Sea service of the people assigned to the vessel (Check Compliance reads it). Office-owned. Reverses P0-6.')
ON CONFLICT (table_name) DO UPDATE SET
  category = EXCLUDED.category, identity_column = EXCLUDED.identity_column,
  scope_mode = EXCLUDED.scope_mode, vessel_column = EXCLUDED.vessel_column,
  parent_table = EXCLUDED.parent_table, parent_fk_column = EXCLUDED.parent_fk_column,
  parent_identity_column = EXCLUDED.parent_identity_column,
  row_filter = EXCLUDED.row_filter, keep_id = EXCLUDED.keep_id,
  apply_order = EXCLUDED.apply_order, notes = EXCLUDED.notes, updated_at = now();

-- updated_at trigger (0304's function and trigger name), on all 12 tables.
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    -- Sync engine sets this session flag before replaying a row from the
    -- other side (ship<->shore), so the original updated_at survives instead
    -- of being overwritten with this server's NOW().
    IF current_setting('sync.bypass_trigger', true) = 'true' THEN
        RETURN NEW;
    END IF;

    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql
SET search_path = pg_catalog, public;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'adm_training_master_v2', 'adm_company_training_groups_v2', 'adm_available_ranks_v2',
    'adm_company_trainings_v2', 'adm_company_training_requirements_v2',
    'adm_training_matrix_vessel_revisions_v2', 'adm_training_matrix_equivalents_v2',
    'crew_assignment_rule_context', 'crew_training_courses', 'crew_personal_details', 'crew_sea_service'
  ] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = t AND column_name = 'updated_at') THEN
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'trg_' || t || '_updated_at', t);
      EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
                     'trg_' || t || '_updated_at', t);
    ELSE
      RAISE NOTICE 'vessel training sync: % or its updated_at column is missing here, trigger skipped', t;
    END IF;
  END LOOP;
END
$$;

-- 0315's trigger function, now also touching the person's certificates, personal details and sea service.
-- Skips while a sync is replaying a received row (sync.bypass_trigger). A table missing on this database is skipped.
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
  RETURN NEW;
END;
$$ LANGUAGE plpgsql
SET search_path = pg_catalog, public;
