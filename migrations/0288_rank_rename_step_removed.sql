-- Rank ID conversion, Stage 9: the temporary rename step is removed. Renaming a rank now
-- changes only its Rank Master label and records the earlier label in rename history; saved
-- rank text is no longer rewritten. Every screen reads names live through the saved codes.
-- This file only adds and replaces functions and removes the rename-step functions; it
-- changes no data.

-- Saved rank text as the rename step would have left it: an earlier label of exactly one rank
-- (from rename history; a position number such as _2 is kept) reads as that rank's current
-- label. Other text, including any active rank's current label, is returned unchanged.
CREATE OR REPLACE FUNCTION rank_text_current(value text) RETURNS text
LANGUAGE plpgsql STABLE AS $fn$
DECLARE
  k text := rank_text_key(value);
  suffix text := '';
  hits text[];
  label text;
BEGIN
  IF k IS NULL OR NOT EXISTS (SELECT 1 FROM adm_rank_rename_history_v2) THEN RETURN value; END IF;
  IF EXISTS (SELECT 1 FROM adm_available_ranks_v2 r
             WHERE NOT coalesce(r.is_deleted, false) AND rank_text_key(r.label) = k) THEN
    RETURN value;
  END IF;
  SELECT array_agg(DISTINCT h.rank_id) INTO hits FROM adm_rank_rename_history_v2 h
  WHERE rank_text_key(h.old_label) = k;
  IF hits IS NULL AND k ~ '_[0-9]+$' THEN
    suffix := substring(k FROM '_[0-9]+$');
    SELECT array_agg(DISTINCT h.rank_id) INTO hits FROM adm_rank_rename_history_v2 h
    WHERE rank_text_key(h.old_label) = regexp_replace(k, '_[0-9]+$', '');
  END IF;
  IF cardinality(hits) IS DISTINCT FROM 1 THEN RETURN value; END IF;
  SELECT coalesce(nullif(btrim(r.label), ''), r.name) INTO label FROM adm_available_ranks_v2 r
  WHERE r.rank_id = hits[1] AND NOT coalesce(r.is_deleted, false) LIMIT 1;
  IF label IS NULL OR rank_text_key(label) = regexp_replace(k, '_[0-9]+$', '') THEN RETURN value; END IF;
  RETURN label || suffix;
END
$fn$;

-- A rule rank pair ("Master + Chief Officer", "C/E - 2/E joining date") with each rank read
-- through rank_text_current; separators and "joining date" wording are kept.
CREATE OR REPLACE FUNCTION rank_pair_current(value text) RETURNS text
LANGUAGE plpgsql STABLE AS $fn$
DECLARE
  parts text[];
  seps text[];
  m text[];
  result text := '';
BEGIN
  IF value IS NULL THEN RETURN NULL; END IF;
  parts := regexp_split_to_array(value, '\s*[+,]\s*|\s+-\s+');
  SELECT array_agg(s.match[1] ORDER BY s.n) INTO seps
  FROM regexp_matches(value, '(\s*[+,]\s*|\s+-\s+)', 'g') WITH ORDINALITY AS s(match, n);
  FOR i IN 1 .. cardinality(parts) LOOP
    m := regexp_match(parts[i], '^(.*?)(\s*joining\s*date\s*)?$', 'i');
    result := result || coalesce(rank_text_current(m[1]), '') || coalesce(m[2], '');
    IF i <= coalesce(cardinality(seps), 0) THEN result := result || seps[i]; END IF;
  END LOOP;
  RETURN result;
END
$fn$;

-- Every "rankPair" value inside saved JSON read through rank_pair_current (key order kept).
CREATE OR REPLACE FUNCTION rank_json_pairs_current(doc json) RETURNS json
LANGUAGE plpgsql STABLE AS $fn$
DECLARE
  result json;
BEGIN
  IF json_typeof(doc) = 'object' THEN
    SELECT coalesce(json_object_agg(e.key,
             CASE WHEN e.key = 'rankPair' AND json_typeof(e.value) = 'string'
                    THEN to_json(rank_pair_current(e.value #>> '{}'))
                  ELSE rank_json_pairs_current(e.value) END ORDER BY e.n), '{}'::json)
      INTO result
    FROM json_each(doc) WITH ORDINALITY AS e(key, value, n);
    RETURN result;
  ELSIF json_typeof(doc) = 'array' THEN
    SELECT coalesce(json_agg(rank_json_pairs_current(e.item) ORDER BY e.n), '[]'::json)
      INTO result
    FROM json_array_elements(doc) WITH ORDINALITY AS e(item, n);
    RETURN result;
  END IF;
  RETURN doc;
END
$fn$;

-- Oil major rules (saved JSON text) with rank pairs read through rank_pair_current; returned
-- exactly as saved when nothing changes or the text is not JSON.
CREATE OR REPLACE FUNCTION rank_rules_current(rules text) RETURNS text
LANGUAGE plpgsql STABLE AS $fn$
DECLARE
  doc json := rank_try_json(rules);
  mapped json;
BEGIN
  IF doc IS NULL OR NOT EXISTS (SELECT 1 FROM adm_rank_rename_history_v2) THEN RETURN rules; END IF;
  mapped := rank_json_pairs_current(doc);
  IF mapped::jsonb = doc::jsonb THEN RETURN rules; END IF;
  RETURN mapped::text;
END
$fn$;

-- Vessel organisation entries (revisions and drafts) as shown now. Unchanged from migration
-- 0275 for entries whose rankId is a Rank Master code; an entry without one (older entries
-- saved with "S<number>" ids) now has its rank and role read through rank_text_current.
CREATE OR REPLACE FUNCTION rank_live_entries(stored text) RETURNS text
LANGUAGE plpgsql STABLE AS $fn$
DECLARE
  doc json := rank_try_json(stored);
  changed boolean;
BEGIN
  IF doc IS NULL OR json_typeof(doc) <> 'array' THEN RETURN stored; END IF;
  SELECT coalesce(bool_or(CASE WHEN l.label IS NOT NULL THEN
           (json_typeof(e.item -> 'rank') = 'string' AND e.item ->> 'rank' IS DISTINCT FROM l.label)
           OR (json_typeof(e.item -> 'role') = 'string'
               AND rank_live_position(e.item ->> 'role', e.item ->> 'rank', l.label) IS DISTINCT FROM e.item ->> 'role')
         ELSE
           (json_typeof(e.item -> 'rank') = 'string' AND rank_text_current(e.item ->> 'rank') IS DISTINCT FROM e.item ->> 'rank')
           OR (json_typeof(e.item -> 'role') = 'string' AND rank_text_current(e.item ->> 'role') IS DISTINCT FROM e.item ->> 'role')
         END), false)
    INTO changed
  FROM json_array_elements(doc) AS e(item)
  LEFT JOIN LATERAL (SELECT coalesce(nullif(btrim(r.label), ''), r.name) AS label FROM adm_available_ranks_v2 r
                     WHERE json_typeof(e.item) = 'object' AND json_typeof(e.item -> 'rankId') = 'string'
                       AND r.rank_id = e.item ->> 'rankId' LIMIT 1) l ON true
  WHERE json_typeof(e.item) = 'object';
  IF NOT changed THEN RETURN stored; END IF;
  RETURN (
    SELECT coalesce(json_agg(CASE WHEN json_typeof(e.item) <> 'object' THEN e.item ELSE (
             SELECT json_object_agg(f.key,
                      CASE WHEN f.key = 'rank' AND json_typeof(f.value) = 'string'
                             THEN to_json(coalesce(l.label, rank_text_current(f.value #>> '{}')))
                           WHEN f.key = 'role' AND json_typeof(f.value) = 'string'
                             THEN to_json(CASE WHEN l.label IS NULL THEN rank_text_current(f.value #>> '{}')
                                               ELSE rank_live_position(f.value #>> '{}', e.item ->> 'rank', l.label) END)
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

-- Matching rule: unchanged from migration 0273 except new step 5b.
CREATE OR REPLACE FUNCTION resolve_rank_code(value text) RETURNS text
LANGUAGE plpgsql STABLE AS $fn$
DECLARE
  v text := btrim(coalesce(value, ''));
  k text := rank_text_key(value);
  hits text[];
BEGIN
  IF v = '' THEN RETURN NULL; END IF;

  -- 1. Permanent identity: rank code or Rank Master record id (deleted ranks included).
  SELECT array_agg(DISTINCT r.rank_id) INTO hits
  FROM adm_available_ranks_v2 r
  WHERE btrim(coalesce(r.rank_id, '')) <> '' AND (r.rank_id = v OR r.ar_uuid = v);
  IF cardinality(hits) = 1 THEN RETURN hits[1]; END IF;
  IF cardinality(hits) > 1 THEN RETURN NULL; END IF;

  -- 2. Company Ranks row reference, including position rows such as 21_role_2_...
  SELECT array_agg(DISTINCT r.rank_id) INTO hits
  FROM adm_company_ranks_v2 c
  JOIN adm_available_ranks_v2 r ON r.rank_id = c.rank_id
  WHERE c.id = v OR c.cr_uuid = v;
  IF cardinality(hits) = 1 THEN RETURN hits[1]; END IF;
  IF cardinality(hits) > 1 THEN RETURN NULL; END IF;

  -- 3. Current label (active ranks).
  SELECT array_agg(DISTINCT r.rank_id) INTO hits
  FROM adm_available_ranks_v2 r
  WHERE NOT coalesce(r.is_deleted, false) AND btrim(coalesce(r.rank_id, '')) <> ''
    AND rank_text_key(r.label) = k;
  IF cardinality(hits) = 1 THEN RETURN hits[1]; END IF;
  IF cardinality(hits) > 1 THEN RETURN NULL; END IF;

  -- 4. Official name (active ranks).
  SELECT array_agg(DISTINCT r.rank_id) INTO hits
  FROM adm_available_ranks_v2 r
  WHERE NOT coalesce(r.is_deleted, false) AND btrim(coalesce(r.rank_id, '')) <> ''
    AND rank_text_key(r.name) = k;
  IF cardinality(hits) = 1 THEN RETURN hits[1]; END IF;
  IF cardinality(hits) > 1 THEN RETURN NULL; END IF;

  -- 5. Company Ranks position name, e.g. AB_1 (active rows).
  SELECT array_agg(DISTINCT r.rank_id) INTO hits
  FROM adm_company_ranks_v2 c
  JOIN adm_available_ranks_v2 r ON r.rank_id = c.rank_id AND NOT coalesce(r.is_deleted, false)
  WHERE NOT coalesce(c.is_deleted, false) AND c.is_role_row AND rank_text_key(c.role) = k;
  IF cardinality(hits) = 1 THEN RETURN hits[1]; END IF;
  IF cardinality(hits) > 1 THEN RETURN NULL; END IF;

  -- 5b. Company Ranks position name as it reads now: a rank renamed after its positions were
  --     saved (position AB_1 saved, rank now labelled Able Seaman, value Able Seaman_1).
  SELECT array_agg(DISTINCT r.rank_id) INTO hits
  FROM adm_available_ranks_v2 r
  JOIN adm_rank_rename_history_v2 h ON h.rank_id = r.rank_id
  JOIN adm_company_ranks_v2 c ON c.rank_id = r.rank_id AND NOT coalesce(c.is_deleted, false) AND c.is_role_row
  WHERE k ~ '_[0-9]+$' AND NOT coalesce(r.is_deleted, false)
    AND rank_text_key(coalesce(nullif(btrim(r.label), ''), r.name)) = regexp_replace(k, '_[0-9]+$', '')
    AND rank_text_key(c.role) = rank_text_key(h.old_label) || substring(k FROM '_[0-9]+$');
  IF cardinality(hits) = 1 THEN RETURN hits[1]; END IF;
  IF cardinality(hits) > 1 THEN RETURN NULL; END IF;

  -- 6. Name last saved in Company Ranks (covers labels renamed before Company Ranks was re-saved).
  SELECT array_agg(DISTINCT r.rank_id) INTO hits
  FROM adm_company_ranks_v2 c
  JOIN adm_available_ranks_v2 r ON r.rank_id = c.rank_id AND NOT coalesce(r.is_deleted, false)
  WHERE NOT coalesce(c.is_deleted, false) AND rank_text_key(c.rank) = k;
  IF cardinality(hits) = 1 THEN RETURN hits[1]; END IF;
  IF cardinality(hits) > 1 THEN RETURN NULL; END IF;

  -- 7. Earlier label from rename history, also as a position name (OldLabel_1).
  SELECT array_agg(DISTINCT h.rank_id) INTO hits
  FROM adm_rank_rename_history_v2 h
  WHERE rank_text_key(h.old_label) IN (k, regexp_replace(k, '_[0-9]+$', ''));
  IF cardinality(hits) = 1 THEN RETURN hits[1]; END IF;

  RETURN NULL;
END
$fn$;

-- The rename step and its helpers are no longer used.
DROP FUNCTION IF EXISTS apply_rank_rename(text, text, text, text);
DROP FUNCTION IF EXISTS rank_rename_column(text, text, text, text[], text, text[], text[], text[], boolean);
DROP FUNCTION IF EXISTS rank_json_renamed(json, text[], text[], boolean, text[], text, text[]);
DROP FUNCTION IF EXISTS rank_pair_renamed(text, text[], text, text[]);
DROP FUNCTION IF EXISTS rank_text_renamed(text, text[], text, text[]);
