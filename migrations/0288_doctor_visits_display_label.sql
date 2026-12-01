-- Presentation only. The permission key, UUID, route, grants and audit facts stay unchanged.
DO $$
BEGIN
  IF (SELECT count(*) FROM adm_menumaster_ac
      WHERE muid='a4790000-0000-4000-8000-000000000001'
        AND name='Onboard Medical' AND is_active AND NOT coalesce(is_deleted,false)) <> 1 THEN
    RAISE EXCEPTION 'Doctor Visits rename requires the existing active medical resource';
  END IF;
  IF EXISTS (SELECT 1 FROM adm_menumaster_ac
      WHERE muid<>'a4790000-0000-4000-8000-000000000001'
        AND is_active AND NOT coalesce(is_deleted,false)
        AND (name='Doctor Visits' OR display_name='Doctor Visits')) THEN
    RAISE EXCEPTION 'Doctor Visits display label is already in use';
  END IF;
  UPDATE adm_menumaster_ac SET display_name='Doctor Visits'
    WHERE muid='a4790000-0000-4000-8000-000000000001'
      AND display_name IS DISTINCT FROM 'Doctor Visits';
END $$;
-- Rollback requires a forward migration changing only display_name back.
-- Never rename old audit snapshots or remove the resource/grants.
