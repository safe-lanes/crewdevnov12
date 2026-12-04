-- Created on crew_sahil for Crew Database Stage 2.
-- Held outside the watched directory until the Part B preflight passed.
-- Deny only; no source grant, existing denial, user or crew row is changed.
ALTER TABLE adm_crew_section_overrides
  DROP CONSTRAINT IF EXISTS adm_crew_section_overrides_resource_key_check;
ALTER TABLE adm_crew_section_overrides
  ADD CONSTRAINT adm_crew_section_overrides_resource_key_check
  CHECK (resource_key IN ('crew_database.briefing','crew_database.part_b'));
