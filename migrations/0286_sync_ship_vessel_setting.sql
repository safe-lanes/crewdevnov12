-- SYN-09: which vessel this ship is.
--
-- The ship engine reads only its own vessel's rows when it pushes, so it has to
-- know which vessel that is. The office binds the same ship to the same vessel in
-- sync_ships, so a wrong value here cannot send data to the wrong place; it only
-- makes the ship send nothing (or be refused). Empty means "not configured": the
-- engine will not run.
--
-- Safe to re-run.

INSERT INTO sync_settings (key, value) VALUES ('vessel_uuid', '')
ON CONFLICT (key) DO NOTHING;
