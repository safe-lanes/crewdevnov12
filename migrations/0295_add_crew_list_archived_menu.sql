-- Migration 0295: Add Vessel -> Crew List archived (View-only) Access Control menu
-- Places "Crew List archived" directly after "Crew List" under Vessel and seeds each
-- role's View grant from its existing Crew List View grant (Create/Edit/Delete false).
-- No other adm_roleaccess_ac rows are modified.

DO $$
DECLARE
  v_vessel_muid text;
  v_crew_list_muid text;
  v_archived_muid CONSTANT text := 'a4790000-0000-4000-8000-000000000002';
BEGIN
  IF (SELECT count(*) FROM adm_menumaster_ac
      WHERE name = 'Vessel' AND is_active AND NOT coalesce(is_deleted, false)) <> 1 THEN
    RAISE EXCEPTION 'Crew List archived requires exactly one active Vessel menu';
  END IF;

  SELECT muid INTO v_vessel_muid FROM adm_menumaster_ac
    WHERE name = 'Vessel' AND is_active AND NOT coalesce(is_deleted, false);

  IF (SELECT count(*) FROM adm_menumaster_ac
      WHERE name = 'Crew List' AND is_active AND NOT coalesce(is_deleted, false)) <> 1 THEN
    RAISE EXCEPTION 'Crew List archived requires exactly one active Crew List menu';
  END IF;

  SELECT muid INTO v_crew_list_muid FROM adm_menumaster_ac
    WHERE name = 'Crew List' AND is_active AND NOT coalesce(is_deleted, false);

  IF EXISTS (SELECT 1 FROM adm_menumaster_ac
      WHERE lower(btrim(name)) = 'crew list archived'
        AND muid <> v_archived_muid
        AND NOT coalesce(is_deleted, false)) THEN
    RAISE EXCEPTION 'Crew List archived menu name is already in use';
  END IF;

  -- Idempotently align Vessel child sort_order so Crew List archived sits directly after Crew List (2).
  UPDATE adm_menumaster_ac SET sort_order = 4
    WHERE parent_menu = v_vessel_muid AND lower(btrim(route)) = '/vessel/training-matrix' AND NOT coalesce(is_deleted, false);
  UPDATE adm_menumaster_ac SET sort_order = 5
    WHERE parent_menu = v_vessel_muid AND lower(btrim(route)) = '/vessel/officer-matrix' AND NOT coalesce(is_deleted, false);
  UPDATE adm_menumaster_ac SET sort_order = 6
    WHERE parent_menu = v_vessel_muid AND lower(btrim(route)) = '/vessel/planning' AND NOT coalesce(is_deleted, false);
  UPDATE adm_menumaster_ac SET sort_order = 7
    WHERE parent_menu = v_vessel_muid AND lower(btrim(route)) = '/vessel/crew-list/appraisal' AND NOT coalesce(is_deleted, false);
  UPDATE adm_menumaster_ac SET sort_order = 8
    WHERE parent_menu = v_vessel_muid AND lower(btrim(route)) = '/vessel/crew-list/handover' AND NOT coalesce(is_deleted, false);

  INSERT INTO adm_menumaster_ac (muid, name, display_name, route, parent_menu, is_active, sort_order)
  VALUES (v_archived_muid, 'Crew List archived', 'Crew List archived', '/vessel/crew-list/archived', v_vessel_muid, true, 3)
  ON CONFLICT (muid) DO NOTHING;

  -- Seed adm_roleaccess_ac ONLY for Crew List archived, copying each role's existing Crew List View.
  INSERT INTO adm_roleaccess_ac (rauid, role_id, menu_id, canview, cancreate, canedit, candelete, sort_order, is_deleted, is_sync)
  SELECT
    gen_random_uuid()::text,
    src.role_id,
    v_archived_muid,
    coalesce(src.canview, false),
    false,
    false,
    false,
    0,
    false,
    false
  FROM adm_roleaccess_ac src
  WHERE src.menu_id = v_crew_list_muid
    AND NOT coalesce(src.is_deleted, false)
    AND NOT EXISTS (
      SELECT 1 FROM adm_roleaccess_ac existing
      WHERE existing.role_id = src.role_id
        AND existing.menu_id = v_archived_muid
        AND NOT coalesce(existing.is_deleted, false)
    );
END $$;
