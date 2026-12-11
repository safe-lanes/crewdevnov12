-- Conflict review (G17, decision of 8 Dec 2026): a conflict can be settled from the screen.
--
-- Until now sync_conflict_log was a read-only record. A person can now:
--   resolve  choose which of the two values the record should have (field conflicts only). The
--            chosen value is written to the record and logged as a new change, so it goes to the
--            other side and both sides end up with the same value;
--   dismiss  say "seen, nothing to do" (any conflict). A dismissed conflict can be opened again.
--
--   status               open (default) | resolved | dismissed
--   resolved_choice      local | incoming, only for a resolved field conflict
--   resolved_by_user_id  who settled it (the signed-in user), and their name at that time
--   resolved_at          when
--   resolution_note      an optional note from the person (or "closed together with ..." for an
--                        older conflict on the same field that the decision made moot)
--   local_changed_by     who made the receiver's own change / the sender's change (the user id the
--   incoming_changed_by  change was logged with), so the screen can say "changed by ..."
--
-- Conflicts that exist before this migration become 'open': nobody has reviewed them, the screen
-- was read-only. "Dismiss" clears them. Open conflicts are never pruned (syncPrune.ts).
--
-- Safe to run again. Nothing is deleted or rewritten.

ALTER TABLE sync_conflict_log ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open';
ALTER TABLE sync_conflict_log ADD COLUMN IF NOT EXISTS resolved_choice text;
ALTER TABLE sync_conflict_log ADD COLUMN IF NOT EXISTS resolved_by_user_id text;
ALTER TABLE sync_conflict_log ADD COLUMN IF NOT EXISTS resolved_by_name text;
ALTER TABLE sync_conflict_log ADD COLUMN IF NOT EXISTS resolved_at timestamptz;
ALTER TABLE sync_conflict_log ADD COLUMN IF NOT EXISTS resolution_note text;
ALTER TABLE sync_conflict_log ADD COLUMN IF NOT EXISTS local_changed_by text;
ALTER TABLE sync_conflict_log ADD COLUMN IF NOT EXISTS incoming_changed_by text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sync_conflict_log_status_check') THEN
    ALTER TABLE sync_conflict_log
      ADD CONSTRAINT sync_conflict_log_status_check CHECK (status IN ('open', 'resolved', 'dismissed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sync_conflict_log_choice_check') THEN
    ALTER TABLE sync_conflict_log
      ADD CONSTRAINT sync_conflict_log_choice_check CHECK (resolved_choice IS NULL OR resolved_choice IN ('local', 'incoming'));
  END IF;
END
$$;

-- The review page lists by status, newest first; the open count is read on every dashboard load.
CREATE INDEX IF NOT EXISTS idx_scl_status ON sync_conflict_log (status, created_at DESC);
