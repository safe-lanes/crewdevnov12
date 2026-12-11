-- G18: one LIVE Rest Hours daily record per (crew member, vessel, month, rank).
--
-- The old unique index rh_daily_records_v2_unique_idx (0083, 0138) was not
-- partial, so a soft-deleted row kept holding the key. When ship and office
-- had each made the same crew-month, the sync's "owner's row replaces"
-- (soft-delete the old holder, insert the incoming row) failed again on the
-- same index, on every cycle, and the ship's push stayed partial.
--
-- Same shape as 0301 for the other four Rest Hours tables: a partial unique
-- index on live rows. New rows also get a uuid derived from the key (see
-- rhUuid.ts rhDailyMonthRankUuid), so both sides make the same row. Existing
-- rows keep their uuids. The old index allowed no duplicates at all (deleted
-- ones included), so there is nothing to merge before the new one is built.

DROP INDEX IF EXISTS rh_daily_records_v2_unique_idx;

CREATE UNIQUE INDEX IF NOT EXISTS rh_daily_records_v2_natural_key_idx
  ON rh_daily_records_v2 (crew_member_id, vessel_id, month_year, rank)
  WHERE is_deleted = false;
