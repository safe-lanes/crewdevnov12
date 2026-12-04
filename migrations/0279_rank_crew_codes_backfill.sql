-- Rank ID conversion, Stage 3: fills the new code columns for existing Crew Pool and
-- Recruitment rows (all rows, including archived and deleted ones). Only the new columns
-- are written; names, other details and each row's "last updated" time are unchanged.
-- Safe to run again: only rows whose code is still empty are filled. Never fails on data.

DO $mig$
DECLARE
  previous_bypass text := current_setting('sync.bypass_trigger', true);
  t record;
  filled integer;
  unmatched integer;
BEGIN
  PERFORM set_config('sync.bypass_trigger', 'true', true);

  FOR t IN SELECT * FROM (VALUES
    ('crew_members_v2', 'present_rank', 'present_rank_id'),
    ('crew_members_v2', 'rank_applied_for', 'rank_applied_for_id'),
    ('recruitment_candidates_v2', 'present_rank', 'present_rank_id'),
    ('recruitment_candidates_v2', 'rank_applied_for', 'rank_applied_for_id'),
    ('crew_sea_service', 'rank', 'rank_id'),
    ('cand_sea_service', 'rank', 'rank_id'),
    ('crew_terminations', 'rank_id_snapshot', 'rank_snapshot_id'),
    ('crew_briefings', 'joining_rank', 'joining_rank_id'),
    ('crew_debriefings', 'rank_served', 'rank_served_id')
  ) AS x(tbl, name_col, code_col) LOOP
    BEGIN
      EXECUTE format('UPDATE %1$I SET %3$I = resolve_rank_code(%2$I) WHERE %3$I IS NULL AND btrim(coalesce(%2$I, '''')) <> ''''',
                     t.tbl, t.name_col, t.code_col);
      EXECUTE format('SELECT count(*) FILTER (WHERE %3$I IS NOT NULL), count(*) FILTER (WHERE %3$I IS NULL)
                      FROM %1$I WHERE btrim(coalesce(%2$I, '''')) <> ''''',
                     t.tbl, t.name_col, t.code_col) INTO filled, unmatched;
      RAISE NOTICE 'Rank codes: %.% has % rows with a code; % left as text (no single matching rank)',
        t.tbl, t.name_col, filled, unmatched;
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'Rank codes backfill skipped for %.%: %', t.tbl, t.name_col, SQLERRM;
    END;
  END LOOP;

  PERFORM set_config('sync.bypass_trigger', coalesce(previous_bypass, ''), true);
EXCEPTION WHEN others THEN
  PERFORM set_config('sync.bypass_trigger', coalesce(previous_bypass, ''), true);
  RAISE NOTICE 'Rank codes backfill skipped: %', SQLERRM;
END
$mig$;
