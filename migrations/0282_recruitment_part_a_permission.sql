-- One deny-only Part A resource; no grants, overrides or candidate rows seeded.
-- Rollback must refuse while a Part A denial exists; never delete that denial.
ALTER TABLE adm_recruitment_section_overrides
  DROP CONSTRAINT IF EXISTS adm_recruitment_section_overrides_resource_key_check;
ALTER TABLE adm_recruitment_section_overrides
  ADD CONSTRAINT adm_recruitment_section_overrides_resource_key_check CHECK (resource_key IN (
    'recruitment.part_a',
    'recruitment.part_b.b1','recruitment.part_b.b2','recruitment.part_b.b3',
    'recruitment.part_b.b4','recruitment.part_b.b5','recruitment.part_b.b6',
    'recruitment.part_b.b7','recruitment.part_b.b8'));
