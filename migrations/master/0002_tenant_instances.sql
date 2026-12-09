-- Master database: which company (domain) each ship belongs to, and the ship's key.
-- Applied against MASTER_DATABASE_URL only (the manager applies it at start-up, idempotent).
-- Never run it against a company database or a single-company database.
--
-- Why: a ship's request carries only X-Sync-Instance-Id and X-Sync-Api-Key. The office finds
-- the ship's company here, checks the key here, and only then opens that company's database
-- (fail closed: an unknown ship or a wrong key never touches any company database). The ship
-- never says which company it is; the office is the only authority. Same design as Technical.
--
-- sync_api_key holds the key ENCRYPTED (AES-256-GCM, SYNC_KEY_ENCRYPTION_SECRET, "enc:v1:..."),
-- the same as sync_ships.api_key in the company database. instance_id is the primary key, so a
-- ship id can belong to one company only.
CREATE TABLE IF NOT EXISTS tenant_instances (
  instance_id  TEXT PRIMARY KEY,
  vessel_id    TEXT,
  domain       TEXT NOT NULL,
  sync_api_key TEXT,
  created_at   TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tenant_instances_domain ON tenant_instances (domain);
