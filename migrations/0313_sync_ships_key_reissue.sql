-- SYN-prov: a ship's key can be handed out again (Technical's flow).
--
-- Until now the office kept only a SHA-256 hash of a ship's key, so a provisioning
-- file could be made only by someone holding the key, and a lost key meant a new key.
-- Following the Technical project, the first download for a vessel now makes the ship
-- and its key, and a later download for the same vessel carries the SAME key again.
-- That needs the key itself, so it is stored here.
--
--   api_key        the clear key; NULL for a ship registered before this migration
--                  (its key is known only as a hash; the next download makes a new key)
--   api_key_hash   unchanged; the protocol still checks the hash of the key a ship sends
--
-- The column is never returned by any API list. It is read only to build a file.
--
-- Safe to re-run.

ALTER TABLE sync_ships ADD COLUMN IF NOT EXISTS api_key text;
