BEGIN;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM adm_recruitment_section_overrides WHERE resource_key LIKE 'recruitment.part_c.%') THEN
    RAISE EXCEPTION 'Rollback refused: Part C denials must not be discarded';
  END IF;
END $$;
ALTER TABLE adm_recruitment_section_overrides DROP CONSTRAINT IF EXISTS recruitment_section_known_resource;
ALTER TABLE adm_recruitment_section_overrides ADD CONSTRAINT recruitment_section_known_resource CHECK(resource_key IN (
  'recruitment.part_a','recruitment.part_b.b1','recruitment.part_b.b2','recruitment.part_b.b3',
  'recruitment.part_b.b4','recruitment.part_b.b5','recruitment.part_b.b6','recruitment.part_b.b7','recruitment.part_b.b8'));
COMMIT;
