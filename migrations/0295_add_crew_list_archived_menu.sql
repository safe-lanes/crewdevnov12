-- Migration 0295: Add Vessel -> Crew List archived (View-only) Access Control menu
-- Route-only lookups (/vessel with no parent, /vessel/crew-list, /vessel/crew-list/archived).
-- Seeds each role's View grant from its existing Crew List View grant (Create/Edit/Delete false).
-- No other adm_roleaccess_ac rows are modified; visual ordering is controlled by the display tree.

DO $$
DECLARE
  v_vessel_muid text;
  v_crew_list_muid text;
  v_archived_muid CONSTANT text := 'a4790000-0000-4000-8000-000000000002';
BEGIN
  IF (SELECT count(*) FROM adm_menumaster_ac
      WHERE lower(btrim(route)) = '/vessel'
        AND parent_menu IS NULL
        AND is_active
        AND NOT coalesce(is_deleted, false)) <> 1 THEN
    RAISE EXCEPTION 'Crew List archived requires exactly one active top-level /vessel menu';
  END IF;

  SELECT muid INTO v_vessel_muid FROM adm_menumaster_ac
    WHERE lower(btrim(route)) = '/vessel'
      AND parent_menu IS NULL
      AND is_active
      AND NOT coalesce(is_deleted, false);

  IF (SELECT count(*) FROM adm_menumaster_ac
      WHERE parent_menu = v_vessel_muid
        AND lower(btrim(route)) = '/vessel/crew-list'
        AND is_active
        AND NOT coalesce(is_deleted, false)) <> 1 THEN
    RAISE EXCEPTION 'Crew List archived requires exactly one active /vessel/crew-list menu under /vessel';
  END IF;

  SELECT muid INTO v_crew_list_muid FROM adm_menumaster_ac
    WHERE parent_menu = v_vessel_muid
      AND lower(btrim(route)) = '/vessel/crew-list'
      AND is_active
      AND NOT coalesce(is_deleted, false);

  IF EXISTS (SELECT 1 FROM adm_menumaster_ac
      WHERE lower(btrim(route)) = '/vessel/crew-list/archived'
        AND muid <> v_archived_muid
        AND NOT coalesce(is_deleted, false)) THEN
    RAISE EXCEPTION 'Route /vessel/crew-list/archived is already in use';
  END IF;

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
