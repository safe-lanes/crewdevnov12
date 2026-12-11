-- Migration 0296: Seed Handover (View, Create, Delete) for Ship roles holding Crew List View
-- whose Handover row is currently all false (or absent), preserving today's Ship behaviour on release.
-- Route-based lookups only (/vessel/crew-list and /vessel/crew-list/handover).
-- Office roles and any other adm_roleaccess_ac rows are not modified.

DO $$
DECLARE
  v_crew_list_muid text;
  v_handover_muid text;
BEGIN
  IF (SELECT count(*) FROM adm_menumaster_ac
      WHERE lower(btrim(route)) = '/vessel/crew-list'
        AND is_active
        AND NOT coalesce(is_deleted, false)) <> 1 THEN
    RAISE EXCEPTION 'Ship Handover seeding requires exactly one active /vessel/crew-list menu';
  END IF;

  SELECT muid INTO v_crew_list_muid FROM adm_menumaster_ac
    WHERE lower(btrim(route)) = '/vessel/crew-list'
      AND is_active
      AND NOT coalesce(is_deleted, false);

  IF (SELECT count(*) FROM adm_menumaster_ac
      WHERE lower(btrim(route)) = '/vessel/crew-list/handover'
        AND is_active
        AND NOT coalesce(is_deleted, false)) <> 1 THEN
    RAISE EXCEPTION 'Ship Handover seeding requires exactly one active /vessel/crew-list/handover menu';
  END IF;

  SELECT muid INTO v_handover_muid FROM adm_menumaster_ac
    WHERE lower(btrim(route)) = '/vessel/crew-list/handover'
      AND is_active
      AND NOT coalesce(is_deleted, false);

  -- 1. Update existing all-false Handover rows for eligible Ship/Vessel roles.
  UPDATE adm_roleaccess_ac ho
  SET canview = true,
      cancreate = true,
      canedit = false,
      candelete = true
  FROM adm_rolemaster_ac r
  JOIN adm_roleaccess_ac cl
    ON cl.role_id = r.ruid
   AND cl.menu_id = v_crew_list_muid
   AND NOT coalesce(cl.is_deleted, false)
   AND coalesce(cl.canview, false) = true
  WHERE ho.role_id = r.ruid
    AND ho.menu_id = v_handover_muid
    AND NOT coalesce(ho.is_deleted, false)
    AND NOT coalesce(r.is_deleted, false)
    AND lower(btrim(coalesce(r.roletype, ''))) IN ('ship', 'vessel')
    AND NOT coalesce(ho.canview, false)
    AND NOT coalesce(ho.cancreate, false)
    AND NOT coalesce(ho.canedit, false)
    AND NOT coalesce(ho.candelete, false);

  -- 2. Insert Handover rows for eligible Ship/Vessel roles that do not yet have a row.
  INSERT INTO adm_roleaccess_ac (rauid, role_id, menu_id, canview, cancreate, canedit, candelete, sort_order, is_deleted, is_sync)
  SELECT
    gen_random_uuid()::text,
    r.ruid,
    v_handover_muid,
    true,
    true,
    false,
    true,
    0,
    false,
    false
  FROM adm_rolemaster_ac r
  JOIN adm_roleaccess_ac cl
    ON cl.role_id = r.ruid
   AND cl.menu_id = v_crew_list_muid
   AND NOT coalesce(cl.is_deleted, false)
   AND coalesce(cl.canview, false) = true
  WHERE NOT coalesce(r.is_deleted, false)
    AND lower(btrim(coalesce(r.roletype, ''))) IN ('ship', 'vessel')
    AND NOT EXISTS (
      SELECT 1 FROM adm_roleaccess_ac existing
      WHERE existing.role_id = r.ruid
        AND existing.menu_id = v_handover_muid
        AND NOT coalesce(existing.is_deleted, false)
    );
END $$;
