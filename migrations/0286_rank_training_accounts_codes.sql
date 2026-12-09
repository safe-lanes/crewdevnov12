-- Rank ID conversion, Stage 7: Rank Master codes for Training Needs (Others rows), Advances
-- and Allotments. Each saved rank name gets a code next to it, kept up to date by the same
-- trigger used since Stage 3 (rank_text_codes_sync). Old name columns stay and are still
-- written on save. training_needs_other_v2 already has an unused, empty rank_id column; it
-- becomes that table's code column. The only data change here: any value in that unused column
-- that is not a Rank Master code is cleared first (each row's "last updated" time is kept), so
-- the backfill in the next file can fill it. Never fails on data.

ALTER TABLE acc_advances_v2 ADD COLUMN IF NOT EXISTS rank_code text;
ALTER TABLE acc_allotments_v2 ADD COLUMN IF NOT EXISTS rank_code text;

DO $mig$
DECLARE
  previous_bypass text := current_setting('sync.bypass_trigger', true);
  cleared integer;
BEGIN
  PERFORM set_config('sync.bypass_trigger', 'true', true);
  UPDATE training_needs_other_v2 t SET rank_id = NULL
  WHERE t.rank_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM adm_available_ranks_v2 r WHERE r.rank_id = t.rank_id);
  GET DIAGNOSTICS cleared = ROW_COUNT;
  RAISE NOTICE 'Rank codes: training_needs_other_v2.rank_id cleared % values that were not Rank Master codes', cleared;
  PERFORM set_config('sync.bypass_trigger', coalesce(previous_bypass, ''), true);
EXCEPTION WHEN others THEN
  PERFORM set_config('sync.bypass_trigger', coalesce(previous_bypass, ''), true);
  RAISE NOTICE 'Rank codes: clearing training_needs_other_v2.rank_id skipped: %', SQLERRM;
END
$mig$;

DROP TRIGGER IF EXISTS trg_training_needs_other_v2_rank_codes ON training_needs_other_v2;
CREATE TRIGGER trg_training_needs_other_v2_rank_codes
  BEFORE INSERT OR UPDATE ON training_needs_other_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank', 'rank_id');

DROP TRIGGER IF EXISTS trg_acc_advances_v2_rank_codes ON acc_advances_v2;
CREATE TRIGGER trg_acc_advances_v2_rank_codes
  BEFORE INSERT OR UPDATE ON acc_advances_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank', 'rank_code');

DROP TRIGGER IF EXISTS trg_acc_allotments_v2_rank_codes ON acc_allotments_v2;
CREATE TRIGGER trg_acc_allotments_v2_rank_codes
  BEFORE INSERT OR UPDATE ON acc_allotments_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank', 'rank_code');
