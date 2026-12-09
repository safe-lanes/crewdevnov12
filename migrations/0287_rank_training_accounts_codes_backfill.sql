-- Rank ID conversion, Stage 7: fills the new code columns for existing Training Needs (Others),
-- Advances and Allotments rows (all rows, including deleted ones). Only the code columns are
-- written; names, amounts, other details and each row's "last updated" time are unchanged.
-- Safe to run again: only rows whose code is still empty are filled. Never fails on data.
-- If the database refuses an update for some rows (an older database rule), rows are filled one
-- at a time and refused rows are left without a code (shown exactly as saved); they get their
-- code the next time they are saved.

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
    ('training_needs_other_v2', 'rank', 'rank_id', 'resolve_rank_code'),
    ('acc_advances_v2', 'rank', 'rank_code', 'resolve_rank_code'),
    ('acc_allotments_v2', 'rank', 'rank_code', 'resolve_rank_code')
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
