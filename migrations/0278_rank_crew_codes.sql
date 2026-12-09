-- Rank ID conversion, Stage 3: Rank Master codes for Crew Pool and Recruitment.
-- Adds one code column next to each saved rank name, kept up to date by a trigger, and a
-- helper that shows the current Rank Master label for a saved name. Old text columns stay
-- and are still written on save. This file changes no data (the backfill is in the next file).

ALTER TABLE crew_members_v2 ADD COLUMN IF NOT EXISTS present_rank_id text;
ALTER TABLE crew_members_v2 ADD COLUMN IF NOT EXISTS rank_applied_for_id text;
ALTER TABLE recruitment_candidates_v2 ADD COLUMN IF NOT EXISTS present_rank_id text;
ALTER TABLE recruitment_candidates_v2 ADD COLUMN IF NOT EXISTS rank_applied_for_id text;
ALTER TABLE crew_sea_service ADD COLUMN IF NOT EXISTS rank_id text;
ALTER TABLE cand_sea_service ADD COLUMN IF NOT EXISTS rank_id text;
ALTER TABLE crew_terminations ADD COLUMN IF NOT EXISTS rank_snapshot_id text;
ALTER TABLE crew_briefings ADD COLUMN IF NOT EXISTS joining_rank_id text;
ALTER TABLE crew_debriefings ADD COLUMN IF NOT EXISTS rank_served_id text;

-- Every save (from any screen, module, script, import or the temporary rename step) keeps
-- each code in step with its name. Trigger arguments are pairs: name column, code column.
-- Codes supplied by a caller are ignored; they are always worked out here with the shared
-- matching rule (resolve_rank_code). A name with no single matching rank gets no code
-- (never guessed). An unchanged name keeps its code. Never blocks a save: if working out
-- a code fails, that code is left empty and screens use the saved name.
CREATE OR REPLACE FUNCTION rank_text_codes_sync() RETURNS trigger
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
        code := resolve_rank_code(new_doc ->> name_col);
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

DROP TRIGGER IF EXISTS trg_crew_members_v2_rank_codes ON crew_members_v2;
CREATE TRIGGER trg_crew_members_v2_rank_codes
  BEFORE INSERT OR UPDATE ON crew_members_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('present_rank', 'present_rank_id', 'rank_applied_for', 'rank_applied_for_id');

DROP TRIGGER IF EXISTS trg_recruitment_candidates_v2_rank_codes ON recruitment_candidates_v2;
CREATE TRIGGER trg_recruitment_candidates_v2_rank_codes
  BEFORE INSERT OR UPDATE ON recruitment_candidates_v2
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('present_rank', 'present_rank_id', 'rank_applied_for', 'rank_applied_for_id');

DROP TRIGGER IF EXISTS trg_crew_sea_service_rank_codes ON crew_sea_service;
CREATE TRIGGER trg_crew_sea_service_rank_codes
  BEFORE INSERT OR UPDATE ON crew_sea_service
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank', 'rank_id');

DROP TRIGGER IF EXISTS trg_cand_sea_service_rank_codes ON cand_sea_service;
CREATE TRIGGER trg_cand_sea_service_rank_codes
  BEFORE INSERT OR UPDATE ON cand_sea_service
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank', 'rank_id');

DROP TRIGGER IF EXISTS trg_crew_terminations_rank_codes ON crew_terminations;
CREATE TRIGGER trg_crew_terminations_rank_codes
  BEFORE INSERT OR UPDATE ON crew_terminations
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank_id_snapshot', 'rank_snapshot_id');

DROP TRIGGER IF EXISTS trg_crew_briefings_rank_codes ON crew_briefings;
CREATE TRIGGER trg_crew_briefings_rank_codes
  BEFORE INSERT OR UPDATE ON crew_briefings
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('joining_rank', 'joining_rank_id');

DROP TRIGGER IF EXISTS trg_crew_debriefings_rank_codes ON crew_debriefings;
CREATE TRIGGER trg_crew_debriefings_rank_codes
  BEFORE INSERT OR UPDATE ON crew_debriefings
  FOR EACH ROW EXECUTE FUNCTION rank_text_codes_sync('rank_served', 'rank_served_id');

-- Name to show for a saved rank name and its code: the current Rank Master label, keeping
-- a position number (AB_2 -> CurrentLabel_2). Without a code (or an unknown code) the
-- saved name is shown exactly as saved.
CREATE OR REPLACE FUNCTION rank_live_text(stored text, code text) RETURNS text
LANGUAGE sql STABLE AS $fn$
  SELECT CASE
    WHEN live.label IS NULL THEN stored
    WHEN stored ~ '_[0-9]+$' THEN live.label || substring(stored FROM '_[0-9]+$')
    ELSE live.label
  END
  FROM (SELECT (SELECT coalesce(nullif(btrim(r.label), ''), r.name)
                FROM adm_available_ranks_v2 r
                WHERE code IS NOT NULL AND r.rank_id = code
                LIMIT 1) AS label) live
$fn$;
