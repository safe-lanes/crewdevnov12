-- Created on crew_sahil for Crew Database Stage 2.
-- Held outside the watched migration directory until read-only preflight passed.
-- Deny only: no initial grants or denials; existing CP source grants are untouched.
CREATE TABLE IF NOT EXISTS adm_crew_section_overrides (
  id serial PRIMARY KEY,
  override_uuid text NOT NULL UNIQUE DEFAULT gen_random_uuid()::text,
  role_id text NOT NULL REFERENCES adm_rolemaster_ac(ruid) ON DELETE CASCADE,
  resource_key text NOT NULL CHECK (resource_key='crew_database.briefing'),
  action text NOT NULL CHECK (action IN ('view','create','edit','delete')),
  decision text NOT NULL DEFAULT 'deny' CHECK (decision='deny'),
  sort_order integer DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by_uuid text,
  updated_by_uuid text NOT NULL,
  is_deleted boolean NOT NULL DEFAULT false,
  is_sync boolean NOT NULL DEFAULT false,
  UNIQUE (role_id,resource_key,action)
);
