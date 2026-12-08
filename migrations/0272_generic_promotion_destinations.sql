-- Additive only. No legacy hierarchy/review/history is rewritten.
CREATE TABLE IF NOT EXISTS adm_promotion_destinations_v2 (
  destination_uuid text PRIMARY KEY,
  source_rank_uuid text NOT NULL,
  target_rank_uuid text NOT NULL,
  priority text NOT NULL CONSTRAINT promotion_destination_priority CHECK (priority IN ('primary', 'secondary')),
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now(),
  created_by_uuid text,
  updated_by_uuid text,
  is_deleted boolean DEFAULT false,
  is_sync boolean DEFAULT false,
  CONSTRAINT promotion_destination_distinct CHECK (source_rank_uuid <> target_rank_uuid)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_promotion_destination_slot
  ON adm_promotion_destinations_v2(source_rank_uuid, priority)
  WHERE COALESCE(is_deleted, false) = false;
CREATE UNIQUE INDEX IF NOT EXISTS uq_promotion_destination_target
  ON adm_promotion_destinations_v2(source_rank_uuid, target_rank_uuid)
  WHERE COALESCE(is_deleted, false) = false;
ALTER TABLE promotion_reviews_v2 ADD COLUMN IF NOT EXISTS source_rank text;
ALTER TABLE promotion_reviews_v2 ADD COLUMN IF NOT EXISTS source_rank_uuid text;
ALTER TABLE promotion_reviews_v2 ADD COLUMN IF NOT EXISTS target_rank_uuid text;
