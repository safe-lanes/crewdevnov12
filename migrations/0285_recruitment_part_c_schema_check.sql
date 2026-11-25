-- Keep the second, Drizzle-named constraint aligned with 0284. Both names can
-- exist on upgraded tenants. 0284 is recorded and must not be edited.
ALTER TABLE adm_recruitment_section_overrides DROP CONSTRAINT IF EXISTS recruitment_section_known_resource;
ALTER TABLE adm_recruitment_section_overrides ADD CONSTRAINT recruitment_section_known_resource CHECK(resource_key IN (
  'recruitment.part_a','recruitment.part_b.b1','recruitment.part_b.b2','recruitment.part_b.b3',
  'recruitment.part_b.b4','recruitment.part_b.b5','recruitment.part_b.b6','recruitment.part_b.b7','recruitment.part_b.b8',
  'recruitment.part_c.c1','recruitment.part_c.c2','recruitment.part_c.c3'));
-- Rollback uses the same no-Part-C-data guard as 0284; do not remove denials.
