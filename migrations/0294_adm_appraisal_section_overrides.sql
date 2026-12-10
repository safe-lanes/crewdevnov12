-- Appraisals Access Control (Layer a): deny-only section overrides for Parts A–G.
-- Absence of a row means inherit from "Appraisals All".
-- Copies ONLY existing stored AP section View denials (where the role holds
-- "Appraisals All" View = true and the legacy AP section row has View = false).
-- Does NOT modify adm_roleaccess_ac.

CREATE TABLE IF NOT EXISTS adm_appraisal_section_overrides (
  role_id text NOT NULL,
  resource_key text NOT NULL CHECK (resource_key IN (
    'appraisal.part_a',
    'appraisal.part_b',
    'appraisal.part_c',
    'appraisal.part_d',
    'appraisal.part_e',
    'appraisal.part_f',
    'appraisal.part_g'
  )),
  action text NOT NULL CHECK (action IN ('view', 'create', 'edit', 'delete')),
  decision text NOT NULL DEFAULT 'deny' CHECK (decision = 'deny'),
  updated_by_uuid text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, resource_key, action)
);

-- Copy existing stored AP section View denials into adm_appraisal_section_overrides
-- only when the role is active and has "Appraisals All" View = true.
INSERT INTO adm_appraisal_section_overrides (role_id, resource_key, action, decision, updated_by_uuid)
SELECT
  r.ruid AS role_id,
  mapping.resource_key,
  'view' AS action,
  'deny' AS decision,
  'migration:0294' AS updated_by_uuid
FROM adm_rolemaster_ac r
JOIN adm_menumaster_ac m_all
  ON lower(btrim(m_all.name)) = 'appraisals all'
  AND m_all.is_active = true
  AND COALESCE(m_all.is_deleted, false) = false
JOIN adm_roleaccess_ac ra_all
  ON ra_all.role_id = r.ruid
  AND ra_all.menu_id = m_all.muid
  AND COALESCE(ra_all.is_deleted, false) = false
  AND ra_all.canview = true
CROSS JOIN (VALUES
  ('ap seafarer info', 'appraisal.part_a'),
  ('ap start info', 'appraisal.part_b'),
  ('ap competence', 'appraisal.part_c'),
  ('ap behavioural', 'appraisal.part_d'),
  ('ap training needs', 'appraisal.part_e'),
  ('ap summary', 'appraisal.part_f'),
  ('ap office review', 'appraisal.part_g')
) AS mapping(legacy_name, resource_key)
JOIN adm_menumaster_ac m_sec
  ON lower(btrim(m_sec.name)) = mapping.legacy_name
  AND m_sec.is_active = true
  AND COALESCE(m_sec.is_deleted, false) = false
JOIN adm_roleaccess_ac ra_sec
  ON ra_sec.role_id = r.ruid
  AND ra_sec.menu_id = m_sec.muid
  AND COALESCE(ra_sec.is_deleted, false) = false
  AND ra_sec.canview = false
WHERE r.is_active = true
  AND COALESCE(r.is_deleted, false) = false
ON CONFLICT (role_id, resource_key, action) DO NOTHING;
