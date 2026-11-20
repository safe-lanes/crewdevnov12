-- Preserve browser-authored stamps verbatim; do not backfill historical identity.
-- ROLLBACK LIMITATION: once any verified stamp exists, rollback must REFUSE.
-- See rollback/0278_recruitment_verified_submissions.sql; never discard stamps.
DO $$
DECLARE
  tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY[
    'screening_b1_initial','screening_b2_references','screening_b3_security',
    'screening_b4_certificates','screening_b5_tests','screening_b6_interviews',
    'screening_b7_training','screening_b8_shortlisting'
  ] LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema=current_schema() AND table_name=tab AND column_name='legacy_submitted_by') THEN
      EXECUTE format('ALTER TABLE %I RENAME COLUMN submitted_by_uuid TO legacy_submitted_by',tab);
    END IF;
    EXECUTE format('ALTER TABLE %I
      ADD COLUMN IF NOT EXISTS submitted_by_uuid uuid,
      ADD COLUMN IF NOT EXISTS submitted_by_name text,
      ADD COLUMN IF NOT EXISTS submitted_by_designation text,
      ADD COLUMN IF NOT EXISTS submitted_at timestamptz',tab);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass(tab)
      AND conname=tab||'_submission_stamp_check') THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (
        (submitted_by_uuid IS NULL AND submitted_by_name IS NULL
          AND submitted_by_designation IS NULL AND submitted_at IS NULL)
        OR (submitted_by_uuid IS NOT NULL AND submitted_by_name IS NOT NULL
          AND btrim(submitted_by_name)<>'''' AND submitted_by_designation IS NOT NULL
          AND btrim(submitted_by_designation)<>'''' AND submitted_at IS NOT NULL))',
        tab,tab||'_submission_stamp_check');
    END IF;
  END LOOP;
END $$;
