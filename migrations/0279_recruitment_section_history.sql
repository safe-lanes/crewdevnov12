-- ROLLBACK LIMITATION: once submission history exists, rollback MUST REFUSE.
-- Never discard history/files or rewrite unfinished/current sections to allow
-- rollback. A retention/purge procedure is not part of this migration.
-- Legacy stamps and original section content are never reconstructed or edited.
DO $$
DECLARE t text; bad boolean;
BEGIN
  FOREACH t IN ARRAY ARRAY['screening_b1_initial','screening_b2_references',
    'screening_b3_security','screening_b4_certificates','screening_b5_tests',
    'screening_b6_interviews','screening_b7_training','screening_b8_shortlisting'] LOOP
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I WHERE
      (submitted_by_uuid IS NOT NULL OR submitted_by_name IS NOT NULL OR
       submitted_by_designation IS NOT NULL OR submitted_at IS NOT NULL)
      AND NOT(submitted_by_uuid IS NOT NULL AND submitted_by_name IS NOT NULL
       AND btrim(submitted_by_name)<>'''' AND submitted_by_designation IS NOT NULL
       AND btrim(submitted_by_designation)<>'''' AND submitted_at IS NOT NULL))', t) INTO bad;
    IF bad THEN RAISE EXCEPTION 'Recruitment history preflight: partial verified stamp in %',t; END IF;
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I WHERE NOT is_deleted
      GROUP BY rec_can_uuid HAVING count(*)>1)',t) INTO bad;
    IF bad THEN RAISE EXCEPTION 'Recruitment history preflight: duplicate active section in %',t; END IF;
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I p LEFT JOIN recruitment_candidates_v2 c
      ON c.rec_can_uuid=p.rec_can_uuid WHERE c.rec_can_uuid IS NULL)',t) INTO bad;
    IF bad THEN RAISE EXCEPTION 'Recruitment history preflight: orphan section in %',t; END IF;
  END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS recruitment_screening_section_state (
  section_number smallint NOT NULL CHECK(section_number BETWEEN 1 AND 8),
  parent_uuid text NOT NULL,
  candidate_uuid text NOT NULL REFERENCES recruitment_candidates_v2(rec_can_uuid) ON DELETE CASCADE,
  content_revision bigint NOT NULL DEFAULT 0 CHECK(content_revision>=0),
  latest_submission_uuid uuid,
  submitted_revision bigint,
  PRIMARY KEY(section_number,parent_uuid),
  CHECK((latest_submission_uuid IS NULL AND submitted_revision IS NULL)
    OR (latest_submission_uuid IS NOT NULL AND submitted_revision IS NOT NULL
      AND submitted_revision>=0 AND submitted_revision<=content_revision))
);
CREATE INDEX IF NOT EXISTS recruitment_screening_state_candidate
  ON recruitment_screening_section_state(candidate_uuid,section_number);

CREATE TABLE IF NOT EXISTS recruitment_screening_submissions (
  submission_uuid uuid PRIMARY KEY,
  candidate_uuid text NOT NULL REFERENCES recruitment_candidates_v2(rec_can_uuid) ON DELETE RESTRICT,
  section_number smallint NOT NULL CHECK(section_number BETWEEN 1 AND 8),
  parent_uuid text NOT NULL,
  sequence integer NOT NULL CHECK(sequence>0),
  content_revision bigint NOT NULL CHECK(content_revision>=0),
  submitted_by_uuid uuid NOT NULL,
  submitted_by_name text NOT NULL CHECK(btrim(submitted_by_name)<>''),
  submitted_by_designation text NOT NULL CHECK(btrim(submitted_by_designation)<>''),
  submitted_at timestamptz NOT NULL,
  origin text NOT NULL CHECK(origin IN('SUBMISSION','VERIFIED_STAMP')),
  snapshot jsonb,
  snapshot_sha256 text,
  UNIQUE(section_number,parent_uuid,sequence),
  UNIQUE(submission_uuid,section_number,parent_uuid),
  FOREIGN KEY(section_number,parent_uuid)
    REFERENCES recruitment_screening_section_state(section_number,parent_uuid) ON DELETE RESTRICT,
  CHECK((origin='VERIFIED_STAMP' AND snapshot IS NULL AND snapshot_sha256 IS NULL)
    OR (origin='SUBMISSION' AND snapshot IS NOT NULL AND jsonb_typeof(snapshot)='object'
      AND snapshot->>'schemaVersion' IS NOT NULL AND snapshot->>'schemaVersion'='1'
      AND snapshot->>'section' IS NOT NULL AND snapshot->>'section'=section_number::text
      AND snapshot_sha256 IS NOT NULL AND snapshot_sha256 ~ '^[0-9a-f]{64}$'))
);
CREATE UNIQUE INDEX IF NOT EXISTS recruitment_screening_one_migrated_stamp
  ON recruitment_screening_submissions(section_number,parent_uuid) WHERE origin='VERIFIED_STAMP';
CREATE INDEX IF NOT EXISTS recruitment_screening_history_candidate
  ON recruitment_screening_submissions(candidate_uuid,section_number,sequence DESC);
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint
    WHERE conrelid='recruitment_screening_section_state'::regclass
      AND conname='recruitment_screening_latest_submission') THEN
    ALTER TABLE recruitment_screening_section_state
      ADD CONSTRAINT recruitment_screening_latest_submission
      FOREIGN KEY(latest_submission_uuid,section_number,parent_uuid)
      REFERENCES recruitment_screening_submissions(submission_uuid,section_number,parent_uuid)
      ON DELETE RESTRICT;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS recruitment_screening_submission_files (
  submission_uuid uuid NOT NULL REFERENCES recruitment_screening_submissions(submission_uuid) ON DELETE RESTRICT,
  att_uuid text NOT NULL,
  file_name text NOT NULL,
  file_type text NOT NULL,
  file_bytes bytea NOT NULL,
  file_sha256 text NOT NULL CHECK(file_sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY(submission_uuid,att_uuid)
);

CREATE OR REPLACE FUNCTION recruitment_screening_refuse_rewrite() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  RAISE EXCEPTION 'Recruitment submission history and retained files are append-only';
END $$;

CREATE OR REPLACE FUNCTION recruitment_screening_validate_submission() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE parents text[] := ARRAY['screening_b1_initial','screening_b2_references',
  'screening_b3_security','screening_b4_certificates','screening_b5_tests',
  'screening_b6_interviews','screening_b7_training','screening_b8_shortlisting'];
  p record; s record; next_sequence integer; existing boolean;
BEGIN
  IF NEW.section_number NOT BETWEEN 1 AND 8 THEN RAISE EXCEPTION 'Invalid screening section'; END IF;
  SELECT * INTO s FROM recruitment_screening_section_state
    WHERE section_number=NEW.section_number AND parent_uuid=NEW.parent_uuid FOR UPDATE;
  IF NOT FOUND OR s.candidate_uuid<>NEW.candidate_uuid
    OR s.content_revision<>NEW.content_revision THEN
    RAISE EXCEPTION 'Submission does not match its section revision';
  END IF;
  EXECUTE format('SELECT rec_can_uuid,submitted_by_uuid,submitted_by_name,
    submitted_by_designation,submitted_at FROM %I WHERE %I=$1',
    parents[NEW.section_number],'b'||NEW.section_number||'_uuid') INTO p USING NEW.parent_uuid;
  IF p.rec_can_uuid IS DISTINCT FROM NEW.candidate_uuid THEN
    RAISE EXCEPTION 'Submission does not match its candidate';
  END IF;
  SELECT coalesce(max(sequence),0)+1 INTO next_sequence
    FROM recruitment_screening_submissions
    WHERE section_number=NEW.section_number AND parent_uuid=NEW.parent_uuid;
  IF NEW.sequence<>next_sequence THEN RAISE EXCEPTION 'Submission sequence is not the next entry'; END IF;
  IF NEW.origin='VERIFIED_STAMP' THEN
    IF NEW.sequence<>1 OR NEW.content_revision<>0
      OR NEW.submitted_by_uuid IS DISTINCT FROM p.submitted_by_uuid
      OR NEW.submitted_by_name IS DISTINCT FROM p.submitted_by_name
      OR NEW.submitted_by_designation IS DISTINCT FROM p.submitted_by_designation
      OR NEW.submitted_at IS DISTINCT FROM p.submitted_at THEN
      RAISE EXCEPTION 'Migrated submission must copy its existing verified stamp exactly';
    END IF;
  ELSE
    NEW.snapshot_sha256 := encode(sha256(convert_to(NEW.snapshot::text,'UTF8')),'hex');
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION recruitment_screening_validate_file() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE s jsonb;
BEGIN
  SELECT snapshot INTO s FROM recruitment_screening_submissions WHERE submission_uuid=NEW.submission_uuid;
  IF s IS NULL THEN RAISE EXCEPTION 'A metadata-only submission cannot contain retained files'; END IF;
  NEW.file_sha256 := encode(sha256(NEW.file_bytes),'hex');
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(s->'attachments','[]'::jsonb)) a
    WHERE a->>'attUuid'=NEW.att_uuid AND a->>'sha256'=NEW.file_sha256
      AND a->>'fileName'=NEW.file_name AND a->>'fileType'=NEW.file_type) THEN
    RAISE EXCEPTION 'Retained file does not match its frozen submission';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS recruitment_screening_validate_submission ON recruitment_screening_submissions;
CREATE TRIGGER recruitment_screening_validate_submission BEFORE INSERT ON recruitment_screening_submissions
  FOR EACH ROW EXECUTE FUNCTION recruitment_screening_validate_submission();
DROP TRIGGER IF EXISTS recruitment_screening_validate_file ON recruitment_screening_submission_files;
CREATE TRIGGER recruitment_screening_validate_file BEFORE INSERT ON recruitment_screening_submission_files
  FOR EACH ROW EXECUTE FUNCTION recruitment_screening_validate_file();
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['recruitment_screening_submissions','recruitment_screening_submission_files'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS recruitment_screening_immutable_rows ON %I',t);
    EXECUTE format('CREATE TRIGGER recruitment_screening_immutable_rows BEFORE UPDATE OR DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION recruitment_screening_refuse_rewrite()',t);
    EXECUTE format('DROP TRIGGER IF EXISTS recruitment_screening_immutable_truncate ON %I',t);
    EXECUTE format('CREATE TRIGGER recruitment_screening_immutable_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION recruitment_screening_refuse_rewrite()',t);
  END LOOP;
END $$;

-- Baseline precedes revision triggers. Idempotency never resets later revisions.
DO $$
DECLARE t text; n integer; parents text[] := ARRAY['screening_b1_initial','screening_b2_references',
  'screening_b3_security','screening_b4_certificates','screening_b5_tests',
  'screening_b6_interviews','screening_b7_training','screening_b8_shortlisting'];
BEGIN
  FOR n IN 1..8 LOOP
    t:=parents[n];
    EXECUTE format('INSERT INTO recruitment_screening_section_state(section_number,parent_uuid,candidate_uuid)
      SELECT $1,%I,rec_can_uuid FROM %I ON CONFLICT DO NOTHING','b'||n||'_uuid',t) USING n;
    EXECUTE format('INSERT INTO recruitment_screening_submissions(submission_uuid,candidate_uuid,
      section_number,parent_uuid,sequence,content_revision,submitted_by_uuid,submitted_by_name,
      submitted_by_designation,submitted_at,origin)
      SELECT gen_random_uuid(),p.rec_can_uuid,$1,p.%I,1,0,p.submitted_by_uuid,p.submitted_by_name,
        p.submitted_by_designation,p.submitted_at,''VERIFIED_STAMP'' FROM %I p
      WHERE p.submitted_by_uuid IS NOT NULL AND NOT EXISTS(
        SELECT 1 FROM recruitment_screening_submissions h WHERE h.section_number=$1 AND h.parent_uuid=p.%I)',
      'b'||n||'_uuid',t,'b'||n||'_uuid') USING n;
  END LOOP;
  UPDATE recruitment_screening_section_state s SET latest_submission_uuid=h.submission_uuid,submitted_revision=0
    FROM recruitment_screening_submissions h WHERE s.section_number=h.section_number
      AND s.parent_uuid=h.parent_uuid AND h.origin='VERIFIED_STAMP' AND s.latest_submission_uuid IS NULL;
END $$;

CREATE OR REPLACE FUNCTION recruitment_screening_track_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE n integer:=TG_ARGV[0]::integer; ptable text:=TG_ARGV[1]; pkey text:='b'||n||'_uuid';
  item jsonb; parent text; candidate text; keys text[]; audit text[] := ARRAY[
    'created_at','updated_at','created_by_uuid','updated_by_uuid','is_sync',
    'submitted_by_uuid','submitted_by_name','submitted_by_designation','submitted_at',
    'legacy_submitted_by','submitted_date'];
BEGIN
  IF TG_OP='UPDATE' AND (to_jsonb(NEW)-audit) IS NOT DISTINCT FROM (to_jsonb(OLD)-audit)
    THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME=ptable AND TG_OP='DELETE' THEN
    -- Restrictive history FK refuses deletion of a parent with retained submissions.
    DELETE FROM recruitment_screening_section_state WHERE section_number=n AND parent_uuid=to_jsonb(OLD)->>pkey;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' THEN keys:=ARRAY[to_jsonb(OLD)->>pkey,to_jsonb(NEW)->>pkey];
  ELSIF TG_OP='DELETE' THEN keys:=ARRAY[to_jsonb(OLD)->>pkey];
  ELSE keys:=ARRAY[to_jsonb(NEW)->>pkey]; END IF;
  FOR parent IN SELECT DISTINCT x FROM unnest(keys) x WHERE x IS NOT NULL LOOP
    EXECUTE format('SELECT rec_can_uuid FROM %I WHERE %I=$1',ptable,pkey) INTO candidate USING parent;
    IF candidate IS NOT NULL THEN
      INSERT INTO recruitment_screening_section_state(section_number,parent_uuid,candidate_uuid,content_revision)
        VALUES(n,parent,candidate,1) ON CONFLICT(section_number,parent_uuid)
        DO UPDATE SET content_revision=recruitment_screening_section_state.content_revision+1;
    END IF;
  END LOOP;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;

CREATE OR REPLACE FUNCTION recruitment_screening_track_truncate() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE n integer:=TG_ARGV[0]::integer; populated boolean;
BEGIN
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I)',TG_TABLE_NAME) INTO populated;
  IF TG_TABLE_NAME=TG_ARGV[1] THEN
    DELETE FROM recruitment_screening_section_state WHERE section_number=n;
  ELSIF populated THEN
    UPDATE recruitment_screening_section_state SET content_revision=content_revision+1 WHERE section_number=n;
  END IF;
  RETURN NULL;
END $$;

DO $$
DECLARE n integer; t text; key text; bad boolean;
  parents text[]:=ARRAY['screening_b1_initial','screening_b2_references',
    'screening_b3_security','screening_b4_certificates','screening_b5_tests',
    'screening_b6_interviews','screening_b7_training','screening_b8_shortlisting'];
BEGIN
  FOR n IN 1..8 LOOP
    key:='b'||n||'_uuid';
    FOR t IN SELECT table_name FROM information_schema.columns
      WHERE table_schema=current_schema() AND column_name=key
        AND table_name LIKE ('screening_b'||n||'_%') LOOP
      IF t<>parents[n] THEN
        EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I c LEFT JOIN %I p ON p.%I=c.%I
          WHERE p.%I IS NULL)',t,parents[n],key,key,key) INTO bad;
        IF bad THEN RAISE EXCEPTION 'Recruitment history preflight: orphan child in %',t; END IF;
      END IF;
      EXECUTE format('DROP TRIGGER IF EXISTS recruitment_screening_track_revision ON %I',t);
      EXECUTE format('CREATE TRIGGER recruitment_screening_track_revision AFTER INSERT OR UPDATE OR DELETE ON %I
        FOR EACH ROW EXECUTE FUNCTION recruitment_screening_track_revision(%L,%L)',t,n,parents[n]);
      EXECUTE format('DROP TRIGGER IF EXISTS recruitment_screening_track_truncate ON %I',t);
      EXECUTE format('CREATE TRIGGER recruitment_screening_track_truncate BEFORE TRUNCATE ON %I
        FOR EACH STATEMENT EXECUTE FUNCTION recruitment_screening_track_truncate(%L,%L)',t,n,parents[n]);
    END LOOP;
  END LOOP;
END $$;
