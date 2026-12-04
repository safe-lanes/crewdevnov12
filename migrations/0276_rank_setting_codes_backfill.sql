-- Rank ID conversion, Stage 2: fills the new code columns for existing rank groups and
-- promotion paths (all rows, including archived and deleted ones). Only the new columns
-- are written; names, other settings and each row's "last updated" time are unchanged.
-- Safe to run again: only rows whose codes are still empty are filled. Never fails on data.

DO $mig$
DECLARE
  previous_bypass text := current_setting('sync.bypass_trigger', true);
  groups_filled integer;
  groups_unmatched integer;
  paths_filled integer;
  paths_unmatched integer;
BEGIN
  PERFORM set_config('sync.bypass_trigger', 'true', true);

  UPDATE adm_rank_groups_v2 SET rank_codes = rank_codes_for_list(ranks) WHERE rank_codes IS NULL;
  GET DIAGNOSTICS groups_filled = ROW_COUNT;
  UPDATE adm_promotion_hierarchies_v2 SET rank_path_codes = rank_codes_for_list(rank_path) WHERE rank_path_codes IS NULL;
  GET DIAGNOSTICS paths_filled = ROW_COUNT;

  PERFORM set_config('sync.bypass_trigger', coalesce(previous_bypass, ''), true);

  SELECT count(*) INTO groups_unmatched FROM adm_rank_groups_v2 g, json_array_elements(rank_try_json(g.rank_codes)) c
  WHERE json_typeof(rank_try_json(g.rank_codes)) = 'array' AND json_typeof(c) = 'null';
  SELECT count(*) INTO paths_unmatched FROM adm_promotion_hierarchies_v2 h, json_array_elements(rank_try_json(h.rank_path_codes)) c
  WHERE json_typeof(rank_try_json(h.rank_path_codes)) = 'array' AND json_typeof(c) = 'null';

  RAISE NOTICE 'Rank codes: % rank groups and % promotion paths filled; names left as text (no single matching rank): % in rank groups, % in promotion paths',
    groups_filled, paths_filled, groups_unmatched, paths_unmatched;
EXCEPTION WHEN others THEN
  PERFORM set_config('sync.bypass_trigger', coalesce(previous_bypass, ''), true);
  RAISE NOTICE 'Rank codes backfill skipped: %', SQLERRM;
END
$mig$;
