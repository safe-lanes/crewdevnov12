-- Rank ID conversion, Stage 4: fills the new code columns for existing Vessel Planning and
-- Rotation Planning rows (all rows, including archived and deleted ones). Only the new
-- columns are written; names, the existing rank_id columns, other details and each row's
-- "last updated" time are unchanged. Safe to run again: only rows whose code is still empty
-- are filled. Never fails on data.

DO $mig$
DECLARE
  previous_bypass text := current_setting('sync.bypass_trigger', true);
  t record;
  filled integer;
  unmatched integer;
BEGIN
  PERFORM set_config('sync.bypass_trigger', 'true', true);

  FOR t IN SELECT * FROM (VALUES
    ('vessel_planning_v2', 'rank', 'rank_code'),
    ('rotation_entries_v2', 'rank', 'rank_code'),
    ('rotation_draft_ranks_v2', 'rank_name', 'rank_code'),
    ('rotation_archive_v2', 'rank', 'rank_code')
  ) AS x(tbl, name_col, code_col) LOOP
    BEGIN
      EXECUTE format('UPDATE %1$I SET %3$I = resolve_rank_position_code(%2$I) WHERE %3$I IS NULL AND btrim(coalesce(%2$I, '''')) <> ''''',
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
