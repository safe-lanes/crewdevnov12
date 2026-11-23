-- Rollback is intentionally refused if it would destroy verified authorship.
DO $$
DECLARE tab text; stamped boolean;
BEGIN
  FOREACH tab IN ARRAY ARRAY[
    'screening_b1_comments','screening_b2_comments','screening_b3_comments',
    'screening_b4_comments','screening_b5_comments','screening_b6_comments','screening_b8_comments'
  ] LOOP
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I WHERE author_uuid IS NOT NULL OR editor_uuid IS NOT NULL)',tab) INTO stamped;
    IF stamped THEN RAISE EXCEPTION 'Rollback refused: verified comment authors or editors exist.'; END IF;
  END LOOP;
  FOREACH tab IN ARRAY ARRAY[
    'screening_b1_comments','screening_b2_comments','screening_b3_comments',
    'screening_b4_comments','screening_b5_comments','screening_b6_comments','screening_b8_comments'
  ] LOOP
    EXECUTE format('ALTER TABLE %I DROP COLUMN author_uuid, DROP COLUMN author_name,
      DROP COLUMN author_designation, DROP COLUMN authored_at, DROP COLUMN editor_uuid,
      DROP COLUMN editor_name, DROP COLUMN editor_designation, DROP COLUMN edited_at',tab);
  END LOOP;
END $$;
