-- Rank ID conversion, Stage 1B: TEMPORARY rename step (removed in Stage 9).
-- While screens still read saved rank text, a label change must also update that text,
-- in the same transaction as the Rank Master change. Any new table that stores rank
-- text before Stage 9 must be added here (new migration, CREATE OR REPLACE).
-- This file only creates functions; it changes no data.

-- Parses text as JSON (key order and layout kept); NULL when it is not valid JSON
-- (that row is then left alone).
CREATE OR REPLACE FUNCTION rank_try_json(value text) RETURNS json
LANGUAGE plpgsql IMMUTABLE AS $fn$
BEGIN
  RETURN value::json;
EXCEPTION WHEN others THEN
  RETURN NULL;
END
$fn$;

-- One stored value: a value matching one of the rank's names becomes the new label;
-- a position name such as OldLabel_2 becomes NewLabel_2. Values equal to another
-- rank's current label are never touched.
CREATE OR REPLACE FUNCTION rank_text_renamed(value text, match_keys text[], new_label text, protected_keys text[])
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE
    WHEN rank_text_key(value) IS NULL THEN value
    WHEN rank_text_key(value) = ANY (protected_keys) THEN value
    WHEN rank_text_key(value) = ANY (match_keys) THEN new_label
    WHEN rank_text_key(value) ~ '_[0-9]+$'
     AND regexp_replace(rank_text_key(value), '_[0-9]+$', '') = ANY (match_keys)
      THEN new_label || substring(rank_text_key(value) FROM '_[0-9]+$')
    ELSE value
  END
$fn$;

-- Combined rank text used by vessel compliance rules, e.g. "Master + Chief Officer"
-- or "Master Joining Date - Chief Officer Joining Date": each rank part is renamed on
-- its own. Separators are "+", "," and " - " (a hyphen inside a name is kept).
CREATE OR REPLACE FUNCTION rank_pair_renamed(value text, match_keys text[], new_label text, protected_keys text[])
RETURNS text LANGUAGE plpgsql IMMUTABLE AS $fn$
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
    result := result || rank_text_renamed(m[1], match_keys, new_label, protected_keys) || coalesce(m[2], '');
    IF i <= coalesce(cardinality(seps), 0) THEN result := result || seps[i]; END IF;
  END LOOP;
  RETURN result;
END
$fn$;

-- JSON settings: string values under the given keys are renamed; with bare_strings,
-- the plain strings of a top-level list (e.g. ["AB","OS"]) are renamed too.
-- Uses json (not jsonb) so key order, duplicate keys and untouched values are kept.
CREATE OR REPLACE FUNCTION rank_json_renamed(doc json, keys text[], pair_keys text[], bare_strings boolean,
                                             match_keys text[], new_label text, protected_keys text[])
RETURNS json LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE
  result json;
BEGIN
  IF json_typeof(doc) = 'object' THEN
    SELECT coalesce(json_object_agg(e.key,
             CASE
               WHEN json_typeof(e.value) = 'string' AND e.key = ANY (keys)
                 THEN to_json(rank_text_renamed(e.value #>> '{}', match_keys, new_label, protected_keys))
               WHEN json_typeof(e.value) = 'string' AND e.key = ANY (pair_keys)
                 THEN to_json(rank_pair_renamed(e.value #>> '{}', match_keys, new_label, protected_keys))
               ELSE rank_json_renamed(e.value, keys, pair_keys, false, match_keys, new_label, protected_keys)
             END ORDER BY e.n), '{}'::json)
      INTO result
    FROM json_each(doc) WITH ORDINALITY AS e(key, value, n);
    RETURN result;
  ELSIF json_typeof(doc) = 'array' THEN
    SELECT coalesce(json_agg(
             CASE
               WHEN bare_strings AND json_typeof(e.item) = 'string'
                 THEN to_json(rank_text_renamed(e.item #>> '{}', match_keys, new_label, protected_keys))
               ELSE rank_json_renamed(e.item, keys, pair_keys, false, match_keys, new_label, protected_keys)
             END ORDER BY e.n), '[]'::json)
      INTO result
    FROM json_array_elements(doc) WITH ORDINALITY AS e(item, n);
    RETURN result;
  END IF;
  RETURN doc;
END
$fn$;

-- Updates one column. Normally one statement. If a row refuses the change because of a
-- database rule (for example an older row that breaks a newer NOT VALID rule), rows are
-- updated one at a time and the refused rows keep their text; they still resolve through
-- rename history. Any other error (lock, deadlock, timeout, bug) fails the whole rename.
-- Returns {updated, refused}.
CREATE OR REPLACE FUNCTION rank_rename_column(p_table text, p_set text, p_where text, p_match_keys text[],
                                              p_new_label text, p_protected_keys text[], p_keys text[],
                                              p_pair_keys text[], p_bare_strings boolean)
RETURNS integer[] LANGUAGE plpgsql AS $fn$
DECLARE
  updated integer := 0;
  refused integer := 0;
  n integer;
  row_id tid;
BEGIN
  BEGIN
    EXECUTE format('UPDATE %I SET %s WHERE %s', p_table, p_set, p_where)
      USING p_match_keys, p_new_label, p_protected_keys, p_keys, p_pair_keys, p_bare_strings;
    GET DIAGNOSTICS updated = ROW_COUNT;
  EXCEPTION WHEN integrity_constraint_violation OR raise_exception THEN
    updated := 0;
    FOR row_id IN EXECUTE format('SELECT ctid FROM %I WHERE %s FOR UPDATE', p_table, p_where)
      USING p_match_keys, p_new_label, p_protected_keys, p_keys, p_pair_keys, p_bare_strings
    LOOP
      BEGIN
        EXECUTE format('UPDATE %I SET %s WHERE ctid = $7', p_table, p_set)
          USING p_match_keys, p_new_label, p_protected_keys, p_keys, p_pair_keys, p_bare_strings, row_id;
        GET DIAGNOSTICS n = ROW_COUNT;
        updated := updated + n;
      EXCEPTION WHEN integrity_constraint_violation OR raise_exception THEN
        refused := refused + 1;
      END;
    END LOOP;
  END;
  RETURN ARRAY[updated, refused];
END
$fn$;

-- The rename step. Called by the server in the same transaction as the Rank Master update.
-- Returns, and records in rename history, the rows changed (and any refused) per column.
CREATE OR REPLACE FUNCTION apply_rank_rename(p_rank_id text, p_old_label text, p_new_label text, p_user_uuid text)
RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE
  t record;
  col_type text;
  result integer[];
  updated jsonb := '{}'::jsonb;
  refused jsonb := '{}'::jsonb;
  counts jsonb;
  protected_keys text[];
  match_keys text[];
  previous_bypass text;
BEGIN
  IF btrim(coalesce(p_rank_id, '')) = '' OR rank_text_key(p_old_label) IS NULL
     OR rank_text_key(p_new_label) IS NULL OR p_old_label = p_new_label THEN
    RETURN jsonb_build_object('updated', updated, 'refused', refused);
  END IF;

  -- One rename at a time per company database.
  PERFORM pg_advisory_xact_lock(hashtext('apply_rank_rename'));

  -- Other active ranks' current labels are never touched.
  SELECT coalesce(array_agg(rank_text_key(label)), '{}') INTO protected_keys
  FROM adm_available_ranks_v2
  WHERE NOT coalesce(is_deleted, false) AND rank_id IS DISTINCT FROM p_rank_id
    AND rank_text_key(label) IS NOT NULL;

  -- Text that means this rank: the label being replaced, plus this rank's earlier labels
  -- (rows saved later from a screen that still showed an earlier label). An earlier label
  -- also used by another rank is ambiguous and left alone.
  SELECT coalesce(array_agg(DISTINCT s.k), '{}') INTO match_keys
  FROM (
    SELECT rank_text_key(p_old_label) AS k
    UNION
    SELECT rank_text_key(h.old_label) FROM adm_rank_rename_history_v2 h
    WHERE h.rank_id = p_rank_id
      AND NOT EXISTS (SELECT 1 FROM adm_rank_rename_history_v2 o
                      WHERE o.rank_id <> p_rank_id AND rank_text_key(o.old_label) = rank_text_key(h.old_label))
  ) s
  WHERE s.k IS NOT NULL AND NOT (s.k = ANY (protected_keys));

  -- A rename is a display change, not an edit of each record: keep each row's
  -- "last updated" time (uses the existing set_updated_at bypass; this transaction only).
  previous_bypass := current_setting('sync.bypass_trigger', true);
  PERFORM set_config('sync.bypass_trigger', 'true', true);

  -- Plain rank text columns.
  FOR t IN SELECT * FROM (VALUES
    ('adm_company_ranks_v2', 'rank'), ('adm_company_ranks_v2', 'role'),
    ('adm_vessel_org_chart_v2', 'rank'),
    ('crew_members_v2', 'present_rank'), ('crew_members_v2', 'rank_applied_for'),
    ('recruitment_candidates_v2', 'present_rank'), ('recruitment_candidates_v2', 'rank_applied_for'),
    ('crew_sea_service', 'rank'), ('cand_sea_service', 'rank'),
    ('crew_terminations', 'rank_id_snapshot'),
    ('crew_briefings', 'joining_rank'), ('crew_debriefings', 'rank_served'),
    ('vessel_planning_v2', 'rank'), ('rotation_entries_v2', 'rank'),
    ('rotation_draft_ranks_v2', 'rank_name'), ('rotation_archive_v2', 'rank'),
    ('rh_fixed_tasks_v2', 'rank'), ('rh_daily_records_v2', 'rank'),
    ('rh_crew_records_v2', 'rank'), ('rh_nc_reports_v2', 'rank'),
    ('da_personnel_tested_v2', 'rank'),
    ('appraisal_results_v2', 'seafarers_rank'),
    ('appr_appraiser_comments_v2', 'rank'), ('appr_seafarer_comments_v2', 'rank'),
    ('promotion_reviews_v2', 'promotion_to_rank'), ('promotion_reviews_v2', 'selected_position'),
    ('promo_execution_ledger_v2', 'from_rank'), ('promo_execution_ledger_v2', 'to_rank'),
    ('promo_checklist_progress_v2', 'verifier_rank'),
    ('frm_section_signatures', 'signer_rank'), ('frm_section_signatures', 'witness_rank'),
    ('training_needs_other_v2', 'rank'),
    ('acc_advances_v2', 'rank'), ('acc_allotments_v2', 'rank')
  ) AS x(tbl, col) LOOP
    SELECT data_type INTO col_type FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = t.tbl AND column_name = t.col;
    IF col_type IN ('text', 'character varying') THEN
      result := rank_rename_column(t.tbl,
        format('%1$I = rank_text_renamed(%1$I, $1, $2, $3)', t.col),
        format('%1$I IS NOT NULL AND rank_text_renamed(%1$I, $1, $2, $3) IS DISTINCT FROM %1$I', t.col),
        match_keys, p_new_label, protected_keys, '{}', '{}', false);
      IF result[1] > 0 THEN updated := updated || jsonb_build_object(t.tbl || '.' || t.col, result[1]); END IF;
      IF result[2] > 0 THEN refused := refused || jsonb_build_object(t.tbl || '.' || t.col, result[2]); END IF;
    END IF;
  END LOOP;

  -- Rank names inside saved JSON settings and details.
  FOR t IN SELECT * FROM (VALUES
    ('adm_rank_groups_v2', 'ranks', '{}'::text[], '{}'::text[], true),
    ('adm_promotion_hierarchies_v2', 'rank_path', '{}'::text[], '{}'::text[], true),
    ('adm_vessel_revisions_v2', 'revision_data', '{rank,role}'::text[], '{}'::text[], false),
    ('adm_vessel_drafts_v2', 'draft_data', '{rank,role}'::text[], '{}'::text[], false),
    ('rh_variable_tasks_v2', 'crew_involved_details', '{rank}'::text[], '{}'::text[], false),
    ('rh_vessel_records_v2', 'crew_with_activity_conflicts_details', '{rank}'::text[], '{}'::text[], false),
    ('oil_major_rules', 'rules', '{}'::text[], '{rankPair}'::text[], false)
  ) AS x(tbl, col, keys, pair_keys, bare_strings) LOOP
    SELECT data_type INTO col_type FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = t.tbl AND column_name = t.col;
    IF col_type IN ('text', 'jsonb', 'json') THEN
      result := rank_rename_column(t.tbl,
        format('%1$I = rank_json_renamed(rank_try_json(%1$I::text), $4, $5, $6, $1, $2, $3)::text::%2$s', t.col, col_type),
        format('rank_try_json(%1$I::text) IS NOT NULL AND rank_json_renamed(rank_try_json(%1$I::text), $4, $5, $6, $1, $2, $3)::jsonb IS DISTINCT FROM rank_try_json(%1$I::text)::jsonb', t.col),
        match_keys, p_new_label, protected_keys, t.keys, t.pair_keys, t.bare_strings);
      IF result[1] > 0 THEN updated := updated || jsonb_build_object(t.tbl || '.' || t.col, result[1]); END IF;
      IF result[2] > 0 THEN refused := refused || jsonb_build_object(t.tbl || '.' || t.col, result[2]); END IF;
    END IF;
  END LOOP;

  PERFORM set_config('sync.bypass_trigger', coalesce(previous_bypass, ''), true);

  counts := jsonb_build_object('updated', updated, 'refused', refused);
  INSERT INTO adm_rank_rename_history_v2 (rank_id, old_label, new_label, rows_updated, renamed_by_uuid)
  VALUES (p_rank_id, p_old_label, p_new_label, counts, p_user_uuid);

  RETURN counts;
END
$fn$;
