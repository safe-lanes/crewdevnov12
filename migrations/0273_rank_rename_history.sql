-- Rank ID conversion, Stage 1B: rename history.
-- Every label change is recorded so values saved under an earlier label still resolve to their rank.

CREATE TABLE IF NOT EXISTS adm_rank_rename_history_v2 (
  id serial PRIMARY KEY,
  rrh_uuid text NOT NULL DEFAULT gen_random_uuid()::text,
  rank_id text NOT NULL,
  old_label text NOT NULL,
  new_label text NOT NULL,
  rows_updated jsonb NOT NULL DEFAULT '{}'::jsonb,
  renamed_by_uuid text,
  renamed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_adm_rank_rename_history_v2_old_label
  ON adm_rank_rename_history_v2 (rank_text_key(old_label));
CREATE INDEX IF NOT EXISTS ix_adm_rank_rename_history_v2_rank_id
  ON adm_rank_rename_history_v2 (rank_id);

-- Matching rule: same six steps as 0271, plus step 7 (earlier labels from rename history).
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
  IF cardinality(hits) > 1 THEN RETURN NULL; END IF;

  -- 7. Earlier label from rename history, also as a position name (OldLabel_1).
  SELECT array_agg(DISTINCT h.rank_id) INTO hits
  FROM adm_rank_rename_history_v2 h
  WHERE rank_text_key(h.old_label) IN (k, regexp_replace(k, '_[0-9]+$', ''));
  IF cardinality(hits) = 1 THEN RETURN hits[1]; END IF;

  RETURN NULL;
END
$fn$;
