-- Refuse rather than erase active narrowing or silently widen access.
DO $$
BEGIN
  IF to_regclass('adm_recruitment_section_overrides') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM adm_recruitment_section_overrides) THEN
      RAISE EXCEPTION 'Rollback refused: restore inherited section permissions through Access Control before removing this table.';
    END IF;
    DROP TABLE adm_recruitment_section_overrides;
  END IF;
END $$;
