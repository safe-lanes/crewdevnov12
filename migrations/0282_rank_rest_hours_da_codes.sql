-- Rank ID conversion, Stage 5: Rank Master codes for Rest Hours and Drugs & Alcohol.
-- Adds one code column next to each saved rank name, kept up to date by the shared trigger
-- function from Stage 3 (rank_text_codes_sync). Old text columns stay and are still written
-- on save. This file changes no data (the backfill is in the next file).

ALTER TABLE rh_crew_records_v2 ADD COLUMN IF NOT EXISTS rank_code text;
ALTER TABLE rh_daily_records_v2 ADD COLUMN IF NOT EXISTS rank_code text;
ALTER TABLE rh_nc_reports_v2 ADD COLUMN IF NOT EXISTS rank_code text;
ALTER TABLE rh_fixed_tasks_v2 ADD COLUMN IF NOT EXISTS rank_code text;
ALTER TABLE da_personnel_tested_v2 ADD COLUMN IF NOT EXISTS rank_code text;

DROP TRIGGER IF EXISTS trg_rh_crew_records_v2_rank_codes ON rh_crew_records_v2;
CREATE TRIGGER trg_rh_crew_records_v2_rank_codes
  BEFORE INSERT OR UPDATE ON rh_crew_records_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank', 'rank_code');

DROP TRIGGER IF EXISTS trg_rh_daily_records_v2_rank_codes ON rh_daily_records_v2;
CREATE TRIGGER trg_rh_daily_records_v2_rank_codes
  BEFORE INSERT OR UPDATE ON rh_daily_records_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank', 'rank_code');

DROP TRIGGER IF EXISTS trg_rh_nc_reports_v2_rank_codes ON rh_nc_reports_v2;
CREATE TRIGGER trg_rh_nc_reports_v2_rank_codes
  BEFORE INSERT OR UPDATE ON rh_nc_reports_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank', 'rank_code');

DROP TRIGGER IF EXISTS trg_rh_fixed_tasks_v2_rank_codes ON rh_fixed_tasks_v2;
CREATE TRIGGER trg_rh_fixed_tasks_v2_rank_codes
  BEFORE INSERT OR UPDATE ON rh_fixed_tasks_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank', 'rank_code');

DROP TRIGGER IF EXISTS trg_da_personnel_tested_v2_rank_codes ON da_personnel_tested_v2;
CREATE TRIGGER trg_da_personnel_tested_v2_rank_codes
  BEFORE INSERT OR UPDATE ON da_personnel_tested_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank', 'rank_code');
