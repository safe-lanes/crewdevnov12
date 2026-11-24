-- Run before the 0282 rollback. Never erase configured denials to make rollback fit.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM adm_recruitment_section_overrides WHERE resource_key='recruitment.part_a') THEN
    RAISE EXCEPTION 'Rollback refused: Part A denials exist. Review them explicitly before rollback.';
  END IF;
END $$;
ALTER TABLE adm_recruitment_section_overrides
  DROP CONSTRAINT IF EXISTS recruitment_section_known_resource;
ALTER TABLE adm_recruitment_section_overrides
  ADD CONSTRAINT recruitment_section_known_resource CHECK (resource_key IN (
    'recruitment.part_b.b1','recruitment.part_b.b2','recruitment.part_b.b3',
    'recruitment.part_b.b4','recruitment.part_b.b5','recruitment.part_b.b6',
    'recruitment.part_b.b7','recruitment.part_b.b8'));
