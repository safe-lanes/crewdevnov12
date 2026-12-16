-- Crew portal submissions: changes sent from the crew mobile app wait here until the office
-- approves them. Nothing reaches the crew tables before that.
-- "previous_values" keeps what the record held when the crew member sent the change, so the
-- office sees old -> new and is warned if the record was changed in the meantime.
-- "domain" is not used yet (one database per tenant); it is there because the crew portal
-- branch (Crewing_App_New) has the same table and indexes that column.
-- Rollback: DROP TABLE IF EXISTS app_crew_pending_changes;

CREATE TABLE IF NOT EXISTS app_crew_pending_changes (
  id SERIAL PRIMARY KEY,
  pending_uuid TEXT NOT NULL UNIQUE,
  operation_uuid TEXT NOT NULL,
  domain VARCHAR(255) NOT NULL DEFAULT '',
  crew_uuid TEXT NOT NULL,
  section TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('create', 'update', 'delete')),
  target_uuid TEXT,
  target_label TEXT,
  payload TEXT NOT NULL DEFAULT '{}',
  previous_values TEXT NOT NULL DEFAULT '{}',
  staged_attachments TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by_uuid TEXT,
  reviewed_by_name TEXT,
  reviewed_at TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  created_by_uuid TEXT,
  updated_by_uuid TEXT,
  is_deleted BOOLEAN DEFAULT false,
  is_sync BOOLEAN DEFAULT false
);

-- Sending the same submission twice (poor connection) saves it once.
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_crew_pending_changes_operation
  ON app_crew_pending_changes (crew_uuid, operation_uuid);
-- One open change per record: the crew member withdraws it before sending another.
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_crew_pending_changes_open
  ON app_crew_pending_changes (crew_uuid, section, COALESCE(target_uuid, ''))
  WHERE status = 'pending' AND action <> 'create';
CREATE INDEX IF NOT EXISTS idx_app_crew_pending_changes_status
  ON app_crew_pending_changes (status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_crew_pending_changes_crew
  ON app_crew_pending_changes (crew_uuid, submitted_at DESC);
