-- Additive metadata only: no hierarchy, destination or review backfill.
ALTER TABLE adm_promotion_hierarchies_v2
  ADD COLUMN IF NOT EXISTS rank_priorities jsonb;
