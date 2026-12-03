-- Explicit directional exceptions only. No hierarchy or historical review rewrite.
CREATE TABLE IF NOT EXISTS adm_promotion_additional_moves_v2 (
  move_uuid text PRIMARY KEY,
  source_rank_uuid text NOT NULL,
  target_rank_uuid text NOT NULL,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now(),
  created_by_uuid text,
  updated_by_uuid text,
  is_deleted boolean DEFAULT false,
  is_sync boolean DEFAULT false,
  CONSTRAINT promotion_additional_move_distinct CHECK (source_rank_uuid <> target_rank_uuid)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_promotion_additional_move
  ON adm_promotion_additional_moves_v2(source_rank_uuid, target_rank_uuid)
  WHERE COALESCE(is_deleted, false) = false;
