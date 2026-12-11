-- SYN-14: its own permission for sync (Sync Now, history and problems).
--
-- The sync routes first used the 'Admin' menu. That does not work for ships: the
-- Vessel Admin and Vessel User roles have Admin switched off, and switching it on
-- would also open the whole Admin module to ships. So sync gets its own menu, as
-- Technical's sync does (its 'admin-sync-dashboard' is separate from 'admin').
--
-- Grants, following Technical and the pattern of 0187:
--   office roles   copy each role's grant on the top-level 'Admin' menu, so whoever
--                  could administer before can use sync, with the same view, create,
--                  edit and delete rights; a role with no Admin access gets none.
--   Vessel Admin   view and edit (press Sync now, read history); no create or delete.
--   Vessel User    nothing by default. An administrator can grant it in Access Control.
--   other ship roles  nothing.
--
-- The menu sits under 'Admin' in the permission tree so it is easy to find in Access
-- Control. Registering a ship and rotating its key stay office-only in the routes,
-- whatever a ship role is granted.
--
-- Idempotent and safe to re-run.

-- 1. The menu.
INSERT INTO adm_menumaster_ac (muid, name, display_name, route, parent_menu, is_active, sort_order)
SELECT gen_random_uuid(), 'Sync', 'Sync', '/sync', p.muid, true,
       COALESCE((SELECT max(sort_order) FROM adm_menumaster_ac WHERE parent_menu = p.muid), 0) + 1
FROM (
  SELECT muid FROM adm_menumaster_ac WHERE name = 'Admin' ORDER BY parent_menu IS NULL DESC LIMIT 1
) p
ON CONFLICT (name) DO NOTHING;

-- 2. Office roles: the same grant they have on 'Admin'. Ship roles are excluded here.
INSERT INTO adm_roleaccess_ac (rauid, role_id, menu_id, canview, cancreate, canedit, candelete)
SELECT gen_random_uuid(), src.role_id, m.muid, src.canview, src.cancreate, src.canedit, src.candelete
FROM adm_roleaccess_ac src
JOIN adm_menumaster_ac am ON am.muid = src.menu_id AND am.name = 'Admin'
JOIN adm_rolemaster_ac r ON r.ruid = src.role_id AND COALESCE(r.roletype, 'Office') <> 'Ship'
CROSS JOIN adm_menumaster_ac m
WHERE m.name = 'Sync'
AND NOT EXISTS (
  SELECT 1 FROM adm_roleaccess_ac ra WHERE ra.role_id = src.role_id AND ra.menu_id = m.muid
);

-- 3. Vessel Admin: view and edit, no create or delete.
INSERT INTO adm_roleaccess_ac (rauid, role_id, menu_id, canview, cancreate, canedit, candelete)
SELECT gen_random_uuid(), r.ruid, m.muid, true, false, true, false
FROM adm_rolemaster_ac r
CROSS JOIN adm_menumaster_ac m
WHERE m.name = 'Sync'
  AND r.assigned_role = 'Vessel Admin'
  AND COALESCE(r.roletype, 'Ship') = 'Ship'
  AND r.is_deleted = false
AND NOT EXISTS (
  SELECT 1 FROM adm_roleaccess_ac ra WHERE ra.role_id = r.ruid AND ra.menu_id = m.muid
);
