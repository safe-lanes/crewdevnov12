-- Promotions Access Control (Stage 2): deny-only overrides for Review sections (A1-A4, Part B, Part C)
-- and Promotion Checklist areas.
-- Route-based lookups ONLY (never matches adm_menumaster_ac.name):
--   /promotions                  -> module View (parent for Review section View & all Checklist actions)
--   /promotions/all              -> parent for Review section Create / Edit / Delete
--   /promotions/criteria-review  -> legacy View row -> copies View denial to A1, A2, A3, A4
--   /promotions/approval         -> legacy View row -> copies View denial to Part B
--   /promotions/execution        -> legacy View row -> copies View denial to Part C
-- Does NOT modify adm_roleaccess_ac.

CREATE TABLE IF NOT EXISTS adm_promotion_section_overrides (
  role_id text NOT NULL,
  resource_key text NOT NULL CHECK (resource_key IN (
    'promotion.part_a1',
    'promotion.part_a2',
    'promotion.part_a3',
    'promotion.part_a4',
    'promotion.part_b',
    'promotion.part_c',
    'promotion.checklist',
    'promotion.checklist_completed',
    'promotion.checklist_comments',
    'promotion.checklist_verify'
  )),
  action text NOT NULL CHECK (action IN ('view', 'create', 'edit', 'delete')),
  decision text NOT NULL DEFAULT 'deny' CHECK (decision = 'deny'),
  updated_by_uuid text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, resource_key, action)
);

-- Copy existing stored View denials from the three legacy Promotions routes into
-- adm_promotion_section_overrides for active roles that have /promotions View = true.
INSERT INTO adm_promotion_section_overrides (role_id, resource_key, action, decision, updated_by_uuid)
SELECT
  r.ruid AS role_id,
  mapping.resource_key,
  'view' AS action,
  'deny' AS decision,
  'migration:0297' AS updated_by_uuid
FROM adm_rolemaster_ac r
JOIN adm_menumaster_ac m_mod
  ON lower(btrim(COALESCE(m_mod.route, ''))) = '/promotions'
  AND m_mod.is_active = true
  AND COALESCE(m_mod.is_deleted, false) = false
JOIN adm_roleaccess_ac ra_mod
  ON ra_mod.role_id = r.ruid
  AND ra_mod.menu_id = m_mod.muid
  AND COALESCE(ra_mod.is_deleted, false) = false
  AND ra_mod.canview = true
CROSS JOIN (VALUES
  ('/promotions/criteria-review', 'promotion.part_a1'),
  ('/promotions/criteria-review', 'promotion.part_a2'),
  ('/promotions/criteria-review', 'promotion.part_a3'),
  ('/promotions/criteria-review', 'promotion.part_a4'),
  ('/promotions/approval',        'promotion.part_b'),
  ('/promotions/execution',       'promotion.part_c')
) AS mapping(legacy_route, resource_key)
JOIN adm_menumaster_ac m_leg
  ON lower(btrim(COALESCE(m_leg.route, ''))) = mapping.legacy_route
  AND m_leg.is_active = true
  AND COALESCE(m_leg.is_deleted, false) = false
JOIN adm_roleaccess_ac ra_leg
  ON ra_leg.role_id = r.ruid
  AND ra_leg.menu_id = m_leg.muid
  AND COALESCE(ra_leg.is_deleted, false) = false
  AND ra_leg.canview = false
WHERE r.is_active = true
  AND COALESCE(r.is_deleted, false) = false
ON CONFLICT (role_id, resource_key, action) DO NOTHING;
