-- Rank ID conversion, Stage 6: fills the new code columns for existing Appraisal, Promotion
-- and signed-section rows (all rows, including deleted ones). Only the new columns are
-- written; names, other details and each row's "last updated" time are unchanged.
-- Safe to run again: only rows whose code is still empty are filled. Never fails on data.
-- Some older rows break a newer NOT VALID database rule (for example a submitted appraisal or
-- promotion saved before form versions were pinned), so the database refuses any update to
-- them. When that happens rows are filled one at a time and refused rows are left without a
-- code (shown exactly as saved); they get their code the next time they are saved.

DO $mig$
DECLARE
  previous_bypass text := current_setting('sync.bypass_trigger', true);
  t record;
  filled integer;
  unmatched integer;
  refused integer;
  row_id tid;
BEGIN
  PERFORM set_config('sync.bypass_trigger', 'true', true);

  FOR t IN SELECT * FROM (VALUES
    ('appraisal_results_v2', 'seafarers_rank', 'seafarers_rank_code', 'resolve_rank_code'),
    ('appr_appraiser_comments_v2', 'rank', 'rank_code', 'resolve_rank_code'),
    ('appr_seafarer_comments_v2', 'rank', 'rank_code', 'resolve_rank_code'),
    ('promotion_reviews_v2', 'promotion_to_rank', 'promotion_to_rank_code', 'resolve_rank_code'),
    ('promotion_reviews_v2', 'selected_position', 'selected_position_code', 'resolve_rank_position_code'),
    ('promo_execution_ledger_v2', 'from_rank', 'from_rank_code', 'resolve_rank_code'),
    ('promo_execution_ledger_v2', 'to_rank', 'to_rank_code', 'resolve_rank_code'),
    ('promo_checklist_progress_v2', 'verifier_rank', 'verifier_rank_code', 'resolve_rank_code'),
    ('frm_section_signatures', 'signer_rank', 'signer_rank_code', 'resolve_rank_code'),
    ('frm_section_signatures', 'witness_rank', 'witness_rank_code', 'resolve_rank_code')
  ) AS x(tbl, name_col, code_col, resolver) LOOP
    BEGIN
      refused := 0;
      BEGIN
        EXECUTE format('UPDATE %1$I SET %3$I = %4$I(%2$I) WHERE %3$I IS NULL AND btrim(coalesce(%2$I, '''')) <> ''''',
                       t.tbl, t.name_col, t.code_col, t.resolver);
      EXCEPTION WHEN integrity_constraint_violation OR raise_exception THEN
        FOR row_id IN EXECUTE format('SELECT ctid FROM %1$I WHERE %3$I IS NULL AND btrim(coalesce(%2$I, '''')) <> '''' FOR UPDATE',
                                     t.tbl, t.name_col, t.code_col)
        LOOP
          BEGIN
            EXECUTE format('UPDATE %1$I SET %3$I = %4$I(%2$I) WHERE ctid = $1', t.tbl, t.name_col, t.code_col, t.resolver)
              USING row_id;
          EXCEPTION WHEN integrity_constraint_violation OR raise_exception THEN
            refused := refused + 1;
          END;
        END LOOP;
      END;
      EXECUTE format('SELECT count(*) FILTER (WHERE %3$I IS NOT NULL), count(*) FILTER (WHERE %3$I IS NULL)
                      FROM %1$I WHERE btrim(coalesce(%2$I, '''')) <> ''''',
                     t.tbl, t.name_col, t.code_col) INTO filled, unmatched;
      RAISE NOTICE 'Rank codes: %.% has % rows with a code; % left as text (% refused by an older database rule, the rest have no single matching rank)',
        t.tbl, t.name_col, filled, unmatched, refused;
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
