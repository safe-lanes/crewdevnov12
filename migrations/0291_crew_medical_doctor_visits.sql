-- Created on crew_sahil for Crew Database Stage 2.
-- Held outside the watched directory until compatibility preflight passed.
-- Preflight: 61 roles, zero gains/losses; all four denied actions preserved.
-- Split existing Clinical authority without restoring any denied action.
-- Source CP grants and frozen audit history are never modified.
ALTER TABLE adm_crew_medical_overrides
  DROP CONSTRAINT IF EXISTS adm_crew_medical_overrides_resource_key_check;
ALTER TABLE adm_crew_medical_overrides
  ADD CONSTRAINT adm_crew_medical_overrides_resource_key_check CHECK
  (resource_key IN ('crew_database.medical.fitness',
    'crew_database.medical.clinical','crew_database.medical.doctor_visits'));

INSERT INTO adm_crew_medical_overrides
  (role_id,resource_key,action,decision,updated_by_uuid,created_at,updated_at)
SELECT role_id,'crew_database.medical.doctor_visits',action,decision,
  updated_by_uuid,created_at,updated_at
FROM adm_crew_medical_overrides
WHERE resource_key='crew_database.medical.clinical'
ON CONFLICT (role_id,resource_key,action) DO NOTHING;
