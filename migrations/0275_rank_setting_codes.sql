-- Rank ID conversion, Stage 2: Rank Master codes for rank groups and promotion paths.
-- Adds one code column next to each saved list of rank names, plus database helpers.
-- Old text columns stay and are still written on save. This file changes no data
-- (the backfill is in the next file).

ALTER TABLE adm_rank_groups_v2 ADD COLUMN IF NOT EXISTS rank_codes text;
ALTER TABLE adm_promotion_hierarchies_v2 ADD COLUMN IF NOT EXISTS rank_path_codes text;

-- Codes for a saved JSON list of rank names: same length and order, null where a name
-- has no single matching rank (never guessed). NULL when the list is not a JSON array.
-- Never raises: on any error the codes stay empty and screens use the saved text.
CREATE OR REPLACE FUNCTION rank_codes_for_list(stored text) RETURNS text
LANGUAGE plpgsql STABLE AS $fn$
DECLARE
  doc json := rank_try_json(stored);
BEGIN
  IF doc IS NULL OR json_typeof(doc) <> 'array' THEN RETURN NULL; END IF;
  RETURN (
    SELECT coalesce(json_agg(CASE WHEN json_typeof(e.item) = 'string'
                                  THEN to_json(resolve_rank_code(e.item #>> '{}'))
                                  ELSE 'null'::json END ORDER BY e.n), '[]'::json)::text
    FROM json_array_elements(doc) WITH ORDINALITY AS e(item, n));
EXCEPTION WHEN others THEN
  RETURN NULL;
END
$fn$;

-- Current Rank Master labels for a saved list, using its codes. Names without a code are
-- shown exactly as saved. Returns the saved text unchanged when no name differs.
CREATE OR REPLACE FUNCTION rank_live_list(stored text, codes text) RETURNS text
LANGUAGE plpgsql STABLE AS $fn$
DECLARE
  doc json := rank_try_json(stored);
  code_doc json := rank_try_json(codes);
  live json;
  changed boolean;
BEGIN
  IF doc IS NULL OR json_typeof(doc) <> 'array' OR code_doc IS NULL OR json_typeof(code_doc) <> 'array' THEN
    RETURN stored;
  END IF;
  SELECT coalesce(json_agg(CASE WHEN json_typeof(e.item) = 'string' AND r.rank_id IS NOT NULL
                                THEN to_json(coalesce(nullif(btrim(r.label), ''), r.name))
                                ELSE e.item END ORDER BY e.n), '[]'::json),
         coalesce(bool_or(json_typeof(e.item) = 'string' AND r.rank_id IS NOT NULL
                          AND coalesce(nullif(btrim(r.label), ''), r.name) IS DISTINCT FROM e.item #>> '{}'), false)
    INTO live, changed
  FROM json_array_elements(doc) WITH ORDINALITY AS e(item, n)
  LEFT JOIN adm_available_ranks_v2 r ON r.rank_id = (code_doc ->> (e.n - 1)::int);
  RETURN CASE WHEN changed THEN live::text ELSE stored END;
EXCEPTION WHEN others THEN
  RETURN stored;
END
$fn$;

-- Every save (from any screen, script or import) keeps the codes in step with the names.
-- Codes supplied by a caller are ignored; they are always worked out here.
CREATE OR REPLACE FUNCTION rank_setting_codes_sync() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_TABLE_NAME = 'adm_rank_groups_v2' THEN
    IF TG_OP = 'INSERT' OR NEW.ranks IS DISTINCT FROM OLD.ranks OR OLD.rank_codes IS NULL THEN
      NEW.rank_codes := rank_codes_for_list(NEW.ranks);
    ELSE
      NEW.rank_codes := OLD.rank_codes;
    END IF;
  ELSE
    IF TG_OP = 'INSERT' OR NEW.rank_path IS DISTINCT FROM OLD.rank_path OR OLD.rank_path_codes IS NULL THEN
      NEW.rank_path_codes := rank_codes_for_list(NEW.rank_path);
    ELSE
      NEW.rank_path_codes := OLD.rank_path_codes;
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;

DROP TRIGGER IF EXISTS trg_adm_rank_groups_v2_rank_codes ON adm_rank_groups_v2;
CREATE TRIGGER trg_adm_rank_groups_v2_rank_codes
  BEFORE INSERT OR UPDATE ON adm_rank_groups_v2
  FOR EACH ROW EXECUTE FUNCTION rank_setting_codes_sync();

DROP TRIGGER IF EXISTS trg_adm_promotion_hierarchies_v2_rank_codes ON adm_promotion_hierarchies_v2;
CREATE TRIGGER trg_adm_promotion_hierarchies_v2_rank_codes
  BEFORE INSERT OR UPDATE ON adm_promotion_hierarchies_v2
  FOR EACH ROW EXECUTE FUNCTION rank_setting_codes_sync();

-- Current label for one stored rank / position name: a position name (Label_2) whose
-- prefix is the saved rank name becomes CurrentLabel_2. Anything else is kept as saved.
CREATE OR REPLACE FUNCTION rank_live_position(stored_role text, stored_rank text, live_label text) RETURNS text
LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE
    WHEN stored_role IS NULL OR live_label IS NULL OR stored_rank IS NULL THEN stored_role
    WHEN stored_role ~ '_[0-9]+$'
         AND lower(btrim(regexp_replace(stored_role, '_[0-9]+$', ''))) = lower(btrim(stored_rank))
      THEN live_label || substring(stored_role from '_[0-9]+$')
    ELSE stored_role
  END
$fn$;

-- Vessel revision / draft details: each entry's rank and position names from its rankId.
-- Entries whose rankId is not a Rank Master code (older S-codes, typed text) keep their
-- saved names. Returns the saved text unchanged when no name differs (checked first,
-- so the usual case does not rebuild the document).
CREATE OR REPLACE FUNCTION rank_live_entries(stored text) RETURNS text
LANGUAGE plpgsql STABLE AS $fn$
DECLARE
  doc json := rank_try_json(stored);
  changed boolean;
BEGIN
  IF doc IS NULL OR json_typeof(doc) <> 'array' THEN RETURN stored; END IF;
  SELECT coalesce(bool_or(
           (json_typeof(e.item -> 'rank') = 'string' AND e.item ->> 'rank' IS DISTINCT FROM l.label)
           OR (json_typeof(e.item -> 'role') = 'string'
               AND rank_live_position(e.item ->> 'role', e.item ->> 'rank', l.label) IS DISTINCT FROM e.item ->> 'role')), false)
    INTO changed
  FROM json_array_elements(doc) AS e(item)
  JOIN LATERAL (SELECT coalesce(nullif(btrim(r.label), ''), r.name) AS label FROM adm_available_ranks_v2 r
                WHERE json_typeof(e.item) = 'object' AND json_typeof(e.item -> 'rankId') = 'string'
                  AND r.rank_id = e.item ->> 'rankId' LIMIT 1) l ON true;
  IF NOT changed THEN RETURN stored; END IF;
  RETURN (
    SELECT coalesce(json_agg(CASE WHEN l.label IS NULL THEN e.item ELSE (
             SELECT json_object_agg(f.key,
                      CASE WHEN f.key = 'rank' AND json_typeof(f.value) = 'string' THEN to_json(l.label)
                           WHEN f.key = 'role' AND json_typeof(f.value) = 'string'
                             THEN to_json(rank_live_position(f.value #>> '{}', e.item ->> 'rank', l.label))
                           ELSE f.value END ORDER BY f.n)
             FROM json_each(e.item) WITH ORDINALITY AS f(key, value, n)) END ORDER BY e.n), '[]'::json)::text
    FROM json_array_elements(doc) WITH ORDINALITY AS e(item, n)
    LEFT JOIN LATERAL (SELECT coalesce(nullif(btrim(r.label), ''), r.name) AS label FROM adm_available_ranks_v2 r
                       WHERE json_typeof(e.item) = 'object' AND json_typeof(e.item -> 'rankId') = 'string'
                         AND r.rank_id = e.item ->> 'rankId' LIMIT 1) l ON true);
EXCEPTION WHEN others THEN
  RETURN stored;
END
$fn$;
