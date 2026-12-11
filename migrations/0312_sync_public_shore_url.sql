-- Ship provisioning: the office address as the vessels see it.
--
-- A provisioning file tells a new ship where the office is. That address is
-- not always the one office staff type in their browser (the vessel may reach
-- the office through a different host name or a VPN), so it is set on its own.
-- Empty means "not set yet": the office will not make a provisioning file until
-- someone sets it. Only the office reads it; on a ship it is just an unused row.
--
-- Safe to re-run.

INSERT INTO sync_settings (key, value) VALUES ('public_shore_url', '')
ON CONFLICT (key) DO NOTHING;
