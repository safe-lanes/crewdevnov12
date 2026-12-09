-- Rank ID conversion, Stage 1A: protect Rank Master.
-- Written so it never fails because of existing data.

CREATE OR REPLACE FUNCTION adm_available_ranks_v2_protect() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF btrim(coalesce(NEW.rank_id, '')) = '' THEN
      RAISE EXCEPTION 'RANK_CODE_REQUIRED: Every rank needs a rank code.' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF btrim(coalesce(OLD.rank_id, '')) <> '' AND NEW.rank_id IS DISTINCT FROM OLD.rank_id THEN
    RAISE EXCEPTION 'RANK_CODE_LOCKED: A rank''s code cannot be changed.' USING ERRCODE = 'check_violation';
  END IF;
  IF (TG_OP = 'INSERT' OR NEW.label IS DISTINCT FROM OLD.label) AND rank_text_key(NEW.label) IS NULL THEN
    RAISE EXCEPTION 'RANK_LABEL_REQUIRED: Rank label is required.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$fn$;

DROP TRIGGER IF EXISTS trg_adm_available_ranks_v2_protect ON adm_available_ranks_v2;
CREATE TRIGGER trg_adm_available_ranks_v2_protect
  BEFORE INSERT OR UPDATE ON adm_available_ranks_v2
  FOR EACH ROW EXECUTE FUNCTION adm_available_ranks_v2_protect();

-- Codes unique across all ranks, deleted ones included (codes are never reused).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'uq_adm_available_ranks_v2_rank_id') THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM adm_available_ranks_v2 WHERE btrim(coalesce(rank_id, '')) <> ''
             GROUP BY rank_id HAVING count(*) > 1) THEN
    RAISE NOTICE 'Rank Master: duplicate rank codes exist; database unique-code rule skipped.';
  ELSE
    CREATE UNIQUE INDEX uq_adm_available_ranks_v2_rank_id ON adm_available_ranks_v2 (rank_id);
  END IF;
END $$;

-- Labels unique among active ranks, ignoring capitals and extra spaces.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'uq_adm_available_ranks_v2_label') THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM adm_available_ranks_v2
             WHERE NOT coalesce(is_deleted, false) AND rank_text_key(label) IS NOT NULL
             GROUP BY rank_text_key(label) HAVING count(*) > 1) THEN
    RAISE NOTICE 'Rank Master: duplicate labels exist; database unique-label rule skipped.';
  ELSE
    CREATE UNIQUE INDEX uq_adm_available_ranks_v2_label ON adm_available_ranks_v2 (rank_text_key(label))
      WHERE NOT coalesce(is_deleted, false) AND rank_text_key(label) IS NOT NULL;
  END IF;
END $$;
