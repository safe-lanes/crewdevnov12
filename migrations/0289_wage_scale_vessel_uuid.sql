-- Wage Scales: new scales apply to exactly one scope — an individual vessel
-- (vessel_uuid), a SAIL Additional Group (vessel_group_uuid), or fleet-wide
-- (both NULL). Vessel Type is no longer selectable; existing rows keep their
-- vessel_type_uuid unchanged for legacy display. This file changes no data.
ALTER TABLE acc_wage_scales_v2 ADD COLUMN IF NOT EXISTS vessel_uuid TEXT;

CREATE INDEX IF NOT EXISTS idx_acc_wage_scales_v2_vessel_scope
  ON acc_wage_scales_v2 (vessel_uuid, vessel_group_uuid);
