-- Additive only: legacy provenance remains NULL; no grants or clinical backfill.
ALTER TABLE crew_doctor_visits ADD COLUMN IF NOT EXISTS recording_origin text;
ALTER TABLE crew_doctor_visits ADD COLUMN IF NOT EXISTS recorded_by_uuid text;
ALTER TABLE crew_doctor_visits ADD COLUMN IF NOT EXISTS recorded_by_name text;
ALTER TABLE crew_doctor_visits ADD COLUMN IF NOT EXISTS recorded_by_designation text;
ALTER TABLE crew_doctor_visits ADD COLUMN IF NOT EXISTS recorded_at timestamptz;
ALTER TABLE crew_doctor_visits ADD COLUMN IF NOT EXISTS recorded_assignment_uuid text;
ALTER TABLE crew_doctor_visits ADD COLUMN IF NOT EXISTS recorded_vessel_uuid text;

DO $$
DECLARE parent_uuid text;
BEGIN
  IF (SELECT count(*) FROM adm_menumaster_ac
      WHERE name='Vessel' AND is_active AND NOT coalesce(is_deleted,false)) <> 1 THEN
    RAISE EXCEPTION 'Onboard Medical requires exactly one active Vessel menu';
  END IF;
  SELECT muid INTO parent_uuid FROM adm_menumaster_ac
    WHERE name='Vessel' AND is_active AND NOT coalesce(is_deleted,false);
  IF EXISTS (SELECT 1 FROM adm_menumaster_ac
      WHERE name='Onboard Medical' AND muid<>'a4790000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'Onboard Medical menu name is already in use';
  END IF;
  INSERT INTO adm_menumaster_ac(muid,name,display_name,route,parent_menu,is_active,sort_order)
    VALUES('a4790000-0000-4000-8000-000000000001','Onboard Medical','Onboard Medical',
      '/vessel/onboard-medical',parent_uuid,true,50)
    ON CONFLICT (muid) DO NOTHING;
END $$;
-- No adm_roleaccess_ac INSERT: default OFF for every role.
-- Rollback: keep provenance and records; removing columns loses attribution.
-- Hide/disable the new menu if rollback is needed; do not reopen Crew DB writes.
