-- Some tenants have the Drizzle-named CHECK as well as the SQL migration CHECK.
-- 0282 is already recorded and immutable. Keep both names in sync.
ALTER TABLE adm_recruitment_section_overrides
  DROP CONSTRAINT IF EXISTS recruitment_section_known_resource;
ALTER TABLE adm_recruitment_section_overrides
  ADD CONSTRAINT recruitment_section_known_resource CHECK (resource_key IN (
    'recruitment.part_a',
    'recruitment.part_b.b1','recruitment.part_b.b2','recruitment.part_b.b3',
    'recruitment.part_b.b4','recruitment.part_b.b5','recruitment.part_b.b6',
    'recruitment.part_b.b7','recruitment.part_b.b8'));
