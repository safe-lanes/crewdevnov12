-- Offline review item 6: drop the hand-made sync_log_changes() trigger.
--
-- Sync records changes in the application code only (server/v2/sync/changeCapture.ts), as Technical
-- does (Technical rejected database triggers for this). No migration ever created sync_log_changes():
-- it exists only on a database where someone made it by hand (the development database has it on
-- crew_sea_service). The sync code no longer knows about it, so a table it covers would be logged
-- twice: once by the trigger and once by the code.
--
-- This removes every trigger that runs sync_log_changes(), then the function. A database built from
-- the migrations has neither, so there it does nothing. Safe to run again.
--
-- Rows the trigger already wrote to sync_field_log stay: they are ordinary field logs.

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname AS table_name, tg.tgname AS trigger_name, n.nspname AS schema_name
    FROM pg_trigger tg
    JOIN pg_proc p ON p.oid = tg.tgfoid
    JOIN pg_class c ON c.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT tg.tgisinternal AND p.proname = 'sync_log_changes'
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I.%I', t.trigger_name, t.schema_name, t.table_name);
    RAISE NOTICE 'Dropped hand-made trigger % on %', t.trigger_name, t.table_name;
  END LOOP;
END $$;

DROP FUNCTION IF EXISTS sync_log_changes();
