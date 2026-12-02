-- Created on crew_sahil for Crew Database Stage 2.
-- Staged outside the watched directory until the compatibility preflight passed.
-- Verification only: do not recreate or silently widen incompatible storage.
DO $$
BEGIN
  IF to_regclass('adm_crew_medical_overrides') IS NULL THEN
    RAISE EXCEPTION 'Medical deny-only override storage is missing; apply 0289 first';
  END IF;
  IF to_regprocedure('crew_medical_legacy_projection(text,boolean,boolean)') IS NULL THEN
    RAISE EXCEPTION 'Strict legacy Medical projection is missing; apply 0289 first';
  END IF;
  IF EXISTS (SELECT 1 FROM adm_crew_medical_overrides
    WHERE decision <> 'deny' OR action NOT IN ('view','create','edit','delete')
      OR resource_key NOT IN ('crew_database.medical.fitness','crew_database.medical.clinical')) THEN
    RAISE EXCEPTION 'Unsupported Medical override; no grant is permitted';
  END IF;
END $$;
