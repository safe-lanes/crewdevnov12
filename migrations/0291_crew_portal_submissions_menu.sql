-- Crew Pool > Portal Submissions: the office review page for changes sent from the crew app.
-- Office roles that may edit Crew Database today get access, because approving a submission
-- writes to the same records. Ship roles get none. Manning Agent gets none either: the page
-- lists every crew member, not only the agent's own.
-- Change access per role in Admin > Access Control.
-- Rollback:
--   DELETE FROM adm_roleaccess_ac WHERE menu_id IN
--     (SELECT muid FROM adm_menumaster_ac WHERE name = 'Crew Portal Submissions');
--   DELETE FROM adm_menumaster_ac WHERE name = 'Crew Portal Submissions';

INSERT INTO adm_menumaster_ac (muid, name, display_name, route, parent_menu, is_active, sort_order)
SELECT gen_random_uuid()::text, 'Crew Portal Submissions', 'Crew Portal Submissions',
       '/crew-pool/portal-submissions', parent.muid, true,
       COALESCE((SELECT MAX(sort_order) FROM adm_menumaster_ac WHERE parent_menu = parent.muid), 0) + 1
FROM adm_menumaster_ac parent
WHERE parent.name = 'Crew Pool' AND parent.parent_menu IS NULL AND NOT parent.is_deleted
ON CONFLICT (name) DO NOTHING;

INSERT INTO adm_roleaccess_ac (rauid, role_id, menu_id, canview, cancreate, canedit, candelete)
SELECT gen_random_uuid()::text, source.role_id, target.muid, true, false, true, false
FROM adm_roleaccess_ac source
JOIN adm_menumaster_ac crew_database ON crew_database.muid = source.menu_id AND crew_database.name = 'Crew Database'
JOIN adm_rolemaster_ac role ON role.ruid = source.role_id
JOIN adm_menumaster_ac target ON target.name = 'Crew Portal Submissions'
WHERE NOT source.is_deleted AND source.canview AND source.canedit
  AND COALESCE(role.roletype, '') = 'Office'
  AND role.assigned_role <> 'Manning Agent'
  AND NOT EXISTS (
    SELECT 1 FROM adm_roleaccess_ac existing
    WHERE existing.role_id = source.role_id AND existing.menu_id = target.muid
  );
