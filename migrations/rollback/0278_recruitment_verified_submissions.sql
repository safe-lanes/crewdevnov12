-- Run explicitly in a transaction. NEVER discard or translate verified stamps.
-- Refuses the entire rollback if any table contains a verified stamp.
DO $$
DECLARE tab text; used boolean;
BEGIN
  FOREACH tab IN ARRAY ARRAY[
    'screening_b1_initial','screening_b2_references','screening_b3_security',
    'screening_b4_certificates','screening_b5_tests','screening_b6_interviews',
    'screening_b7_training','screening_b8_shortlisting'
  ] LOOP
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I WHERE submitted_by_uuid IS NOT NULL
      OR submitted_by_name IS NOT NULL OR submitted_by_designation IS NOT NULL
      OR submitted_at IS NOT NULL)',tab) INTO used;
    IF used THEN RAISE EXCEPTION 'Rollback refused: verified submissions exist in %',tab; END IF;
  END LOOP;
  FOREACH tab IN ARRAY ARRAY[
    'screening_b1_initial','screening_b2_references','screening_b3_security',
    'screening_b4_certificates','screening_b5_tests','screening_b6_interviews',
    'screening_b7_training','screening_b8_shortlisting'
  ] LOOP
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I,
      DROP COLUMN submitted_by_uuid, DROP COLUMN submitted_by_name,
      DROP COLUMN submitted_by_designation, DROP COLUMN submitted_at',tab,tab||'_submission_stamp_check');
    EXECUTE format('ALTER TABLE %I RENAME COLUMN legacy_submitted_by TO submitted_by_uuid',tab);
  END LOOP;
END $$;
