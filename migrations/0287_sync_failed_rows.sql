-- SYN-11: rows a ship could not apply.
--
-- A row the office sends can fail on the ship for a reason that will not go away
-- by asking again (a planning row that points at a crew assignment this ship does
-- not have yet, for example). If one such row held its table's checkpoint, every
-- cycle would re-send the same rows from the same place, and rows beyond the first
-- chunk would never arrive.
--
-- So a failing row is recorded here and the checkpoint moves past it. The ship then
-- asks the office for exactly these rows, by uuid, at the start of every cycle,
-- until they apply (and the row is removed), so nothing is dropped and nothing
-- blocks. The list is shown in the sync status.
--
-- Safe to re-run.

CREATE TABLE IF NOT EXISTS sync_failed_rows (
  table_name      text NOT NULL,
  row_uuid        text NOT NULL,
  error           text,
  attempts        integer NOT NULL DEFAULT 1,
  first_failed_at timestamptz NOT NULL DEFAULT now(),
  last_attempt_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (table_name, row_uuid)
);
