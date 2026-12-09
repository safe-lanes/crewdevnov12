-- Rank ID conversion, Stage 2: rank groups and promotion paths now store Rank Master
-- codes and every screen and server check reads their names live from Rank Master
-- (migration 0275). The temporary rename step therefore no longer rewrites their saved
-- names. Everything else in the rename step is unchanged from migration 0274.
-- This file only replaces a function; it changes no data.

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
