-- Rank ID conversion, Stage 1A: the shared rank-matching rule.

-- Text comparison form used everywhere: trimmed, single spaces, lower case.
-- Never change this function: the unique-label index (0272) depends on it.
CREATE OR REPLACE FUNCTION rank_text_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE AS $fn$
  SELECT nullif(lower(regexp_replace(btrim(coalesce(value, '')), '\s+', ' ', 'g')), '')
$fn$;

-- Turns any stored rank value into a Rank Master code only when certain.
-- Steps run in order: exactly one match = that code; more than one = NULL
-- (never guess); none = try the next step.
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

  -- 6. Name last saved in Company Ranks (covers labels renamed before Company Ranks was re-saved).
  SELECT array_agg(DISTINCT r.rank_id) INTO hits
  FROM adm_company_ranks_v2 c
  JOIN adm_available_ranks_v2 r ON r.rank_id = c.rank_id AND NOT coalesce(r.is_deleted, false)
  WHERE NOT coalesce(c.is_deleted, false) AND rank_text_key(c.rank) = k;
  IF cardinality(hits) = 1 THEN RETURN hits[1]; END IF;

  RETURN NULL;
END
$fn$;
