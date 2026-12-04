-- Rank ID conversion, Stage 4: Rank Master codes for Vessel Planning and Rotation Planning.
-- Adds one code column next to each saved rank name, kept up to date by a trigger. The
-- existing rank_id columns of vessel_planning_v2 and rotation_entries_v2 are not touched.
-- Old text columns stay and are still written on save. This file changes no data (the
-- backfill is in the next file).

ALTER TABLE vessel_planning_v2 ADD COLUMN IF NOT EXISTS rank_code text;
ALTER TABLE rotation_entries_v2 ADD COLUMN IF NOT EXISTS rank_code text;
ALTER TABLE rotation_draft_ranks_v2 ADD COLUMN IF NOT EXISTS rank_code text;
ALTER TABLE rotation_archive_v2 ADD COLUMN IF NOT EXISTS rank_code text;

-- Code for a saved position name: the shared matching rule (resolve_rank_code) on the
-- whole name first (this covers Company Ranks positions such as AB_1); if that finds no
-- single rank and the name ends in a position number (3rd Officer_1), the same rule on the
-- name without the number. Never guesses: no single match = no code.
CREATE OR REPLACE FUNCTION resolve_rank_position_code(value text) RETURNS text
LANGUAGE plpgsql STABLE AS $fn$
DECLARE
  code text := resolve_rank_code(value);
BEGIN
  IF code IS NULL AND btrim(coalesce(value, '')) ~ '_[0-9]+$' THEN
    code := resolve_rank_code(regexp_replace(btrim(value), '_[0-9]+$', ''));
  END IF;
  RETURN code;
END
$fn$;

-- Every save (from any screen, module, script, import or the temporary rename step) keeps
-- each code in step with its name. Trigger arguments are pairs: name column, code column.
-- Codes supplied by a caller are ignored; they are always worked out here. An unchanged
-- name keeps its code. Never blocks a save: if working out a code fails, the code is left
-- empty and screens use the saved name.
CREATE OR REPLACE FUNCTION rank_position_codes_sync() RETURNS trigger
LANGUAGE plpgsql AS $fn$
DECLARE
  new_doc jsonb := to_jsonb(NEW);
  old_doc jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END;
  patch jsonb := '{}'::jsonb;
  name_col text;
  code_col text;
  code text;
  i integer := 0;
BEGIN
  WHILE i + 1 < TG_NARGS LOOP
    name_col := TG_ARGV[i];
    code_col := TG_ARGV[i + 1];
    IF TG_OP = 'INSERT' OR (new_doc ->> name_col) IS DISTINCT FROM (old_doc ->> name_col)
       OR (old_doc ->> code_col) IS NULL THEN
      BEGIN
        code := resolve_rank_position_code(new_doc ->> name_col);
      EXCEPTION WHEN others THEN
        code := NULL;
      END;
    ELSE
      code := old_doc ->> code_col;
    END IF;
    patch := patch || jsonb_build_object(code_col, code);
    i := i + 2;
  END LOOP;
  NEW := jsonb_populate_record(NEW, patch);
  RETURN NEW;
END
$fn$;

DROP TRIGGER IF EXISTS trg_vessel_planning_v2_rank_codes ON vessel_planning_v2;
CREATE TRIGGER trg_vessel_planning_v2_rank_codes
  BEFORE INSERT OR UPDATE ON vessel_planning_v2
  FOR EACH ROW EXECUTE FUNCTION rank_position_codes_sync('rank', 'rank_code');

DROP TRIGGER IF EXISTS trg_rotation_entries_v2_rank_codes ON rotation_entries_v2;
CREATE TRIGGER trg_rotation_entries_v2_rank_codes
  BEFORE INSERT OR UPDATE ON rotation_entries_v2
  FOR EACH ROW EXECUTE FUNCTION rank_position_codes_sync('rank', 'rank_code');

DROP TRIGGER IF EXISTS trg_rotation_draft_ranks_v2_rank_codes ON rotation_draft_ranks_v2;
CREATE TRIGGER trg_rotation_draft_ranks_v2_rank_codes
  BEFORE INSERT OR UPDATE ON rotation_draft_ranks_v2
  FOR EACH ROW EXECUTE FUNCTION rank_position_codes_sync('rank_name', 'rank_code');

DROP TRIGGER IF EXISTS trg_rotation_archive_v2_rank_codes ON rotation_archive_v2;
CREATE TRIGGER trg_rotation_archive_v2_rank_codes
  BEFORE INSERT OR UPDATE ON rotation_archive_v2
  FOR EACH ROW EXECUTE FUNCTION rank_position_codes_sync('rank', 'rank_code');
