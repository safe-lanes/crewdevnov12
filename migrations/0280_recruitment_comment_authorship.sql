-- Preflight: all seven comment tables exist; existing rows need no conversion.
-- No backfill: user_uuid retains every legacy browser-supplied string verbatim.
-- Rollback must refuse once verified authors or editors exist; never erase stamps.
DO $$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY[
    'screening_b1_comments','screening_b2_comments','screening_b3_comments',
    'screening_b4_comments','screening_b5_comments','screening_b6_comments','screening_b8_comments'
  ] LOOP
    EXECUTE format('ALTER TABLE %I
      ADD COLUMN IF NOT EXISTS author_uuid uuid,
      ADD COLUMN IF NOT EXISTS author_name text,
      ADD COLUMN IF NOT EXISTS author_designation text,
      ADD COLUMN IF NOT EXISTS authored_at timestamptz,
      ADD COLUMN IF NOT EXISTS editor_uuid uuid,
      ADD COLUMN IF NOT EXISTS editor_name text,
      ADD COLUMN IF NOT EXISTS editor_designation text,
      ADD COLUMN IF NOT EXISTS edited_at timestamptz',tab);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass(tab) AND conname=tab||'_author_check') THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (
        (author_uuid IS NULL AND author_name IS NULL AND author_designation IS NULL AND authored_at IS NULL)
        OR (author_uuid IS NOT NULL AND nullif(btrim(author_name),'''') IS NOT NULL
          AND nullif(btrim(author_designation),'''') IS NOT NULL AND authored_at IS NOT NULL)),
        ADD CONSTRAINT %I CHECK (
        (editor_uuid IS NULL AND editor_name IS NULL AND editor_designation IS NULL AND edited_at IS NULL)
        OR (editor_uuid IS NOT NULL AND nullif(btrim(editor_name),'''') IS NOT NULL
          AND nullif(btrim(editor_designation),'''') IS NOT NULL AND edited_at IS NOT NULL))',
        tab,tab||'_author_check',tab||'_editor_check');
    END IF;
  END LOOP;
END $$;
