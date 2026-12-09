-- Drift check findings (correction guide Step 9; Technical keeps them in sync_field_log_failures, kind 'drift').
--
-- One OPEN row per (table, row, field). A new observation of the same disagreement updates it; a later scan
-- that finds the field in agreement closes it (resolved = true). Written only by
-- server/v2/sync/syncDrift.ts, on the ship and on the office. Never sent to the other side: it describes
-- this machine's own database. Safe to run twice.

CREATE TABLE IF NOT EXISTS sync_drift_findings (
  id             bigserial PRIMARY KEY,
  table_name     text NOT NULL,
  row_uuid       text NOT NULL,
  field_name     text NOT NULL,
  expected       text,                              -- what the newest change log says the field was set to
  actual         text,                              -- what the row holds
  logged_at      timestamptz,                       -- when that change was logged
  row_updated_at timestamptz,                       -- the row's updated_at when it was found
  vessel_id      text,
  first_seen_at  timestamptz NOT NULL DEFAULT now(),
  last_seen_at   timestamptz NOT NULL DEFAULT now(),
  resolved       boolean NOT NULL DEFAULT false,
  resolved_at    timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sync_drift_open
  ON sync_drift_findings (table_name, row_uuid, field_name) WHERE resolved = false;

CREATE INDEX IF NOT EXISTS idx_sync_drift_open_seen
  ON sync_drift_findings (first_seen_at DESC) WHERE resolved = false;
