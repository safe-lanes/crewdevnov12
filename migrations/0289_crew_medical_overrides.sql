-- Created on crew_sahil for Crew Database Stage 2.
-- Staged outside the watched directory until the compatibility preflight passed.
-- No source grants or overrides are seeded. Absence means inherit.
CREATE TABLE IF NOT EXISTS adm_crew_medical_overrides (
  role_id text NOT NULL,
  resource_key text NOT NULL CHECK (resource_key IN (
    'crew_database.medical.fitness','crew_database.medical.clinical')),
  action text NOT NULL CHECK (action IN ('view','create','edit','delete')),
  decision text NOT NULL DEFAULT 'deny' CHECK (decision='deny'),
  updated_by_uuid text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id,resource_key,action)
);

-- Legacy aliases are assigned to the same groups as the normalized columns.
-- Unknown properties fail closed; never copy a whole legacy object by default.
CREATE OR REPLACE FUNCTION crew_medical_legacy_projection(
  stored text, fitness_allowed boolean, clinical_allowed boolean
) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  records jsonb;
  item jsonb;
  property text;
  filtered jsonb;
  result jsonb := '[]'::jsonb;
  fitness_keys text[] := ARRAY[
    'id','medUuid','med_uuid','crewUuid','crew_uuid','vesselUuid','vessel_uuid',
    'vesselName','vessel_name','vessel','vesselCode',
    'examinationDate','examination_date','date','dateOfMedical',
    'fitForDuty','fit_for_duty','fitnessForDuty','expiryDate','expiry_date','expiry',
    'sortOrder','sort_order','createdAt','created_at','updatedAt','updated_at',
    'createdByUuid','created_by_uuid','updatedByUuid','updated_by_uuid',
    'isDeleted','is_deleted','isSync','is_sync'];
  clinical_keys text[] := ARRAY[
    'attachmentRef','attachment_ref','attachments','bp','weight',
    'anyMedicationPrescribed','any_medication_prescribed','prescribedMedication',
    'clinicHospital','clinic_hospital'];
BEGIN
  IF stored IS NULL OR btrim(stored)='' THEN RETURN stored; END IF;
  records := stored::jsonb;
  IF jsonb_typeof(records) <> 'array' THEN
    RAISE EXCEPTION 'Unsupported legacy Medical shape';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(records) LOOP
    IF jsonb_typeof(item) <> 'object' THEN
      RAISE EXCEPTION 'Unsupported legacy Medical entry';
    END IF;
    filtered := '{}'::jsonb;
    FOR property IN SELECT jsonb_object_keys(item) LOOP
      IF NOT (property=ANY(fitness_keys) OR property=ANY(clinical_keys)) THEN
        RAISE EXCEPTION 'Unsupported legacy Medical property';
      END IF;
      IF (fitness_allowed AND property=ANY(fitness_keys))
        OR (clinical_allowed AND property=ANY(clinical_keys)) THEN
        filtered := filtered || jsonb_build_object(property,item->property);
      END IF;
    END LOOP;
    IF fitness_allowed OR clinical_allowed THEN
      result := result || jsonb_build_array(filtered);
    END IF;
  END LOOP;
  IF NOT fitness_allowed AND NOT clinical_allowed THEN RETURN NULL; END IF;
  RETURN result::text;
END $$;
