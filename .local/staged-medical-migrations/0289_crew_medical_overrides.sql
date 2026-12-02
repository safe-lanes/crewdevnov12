-- Created on crew_sahil for Crew Database Stage 2.
-- Staged outside the watched migration directory pending compatibility preflight.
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
