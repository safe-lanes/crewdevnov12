-- Common Login: Admin > Crew Login menu (admin sends crew temporary passwords).
-- Same pattern as KPIs (0270): child of Admin, last in sort order. No role grants
-- are created; grant access per role in Admin > Access Control.
INSERT INTO adm_menumaster_ac(muid,name,display_name,route,parent_menu,sort_order)
 SELECT gen_random_uuid()::text,'Crew Login','Crew Login','/admin/crew-login',muid,
   coalesce((SELECT max(sort_order) FROM adm_menumaster_ac WHERE parent_menu=a.muid),0)+1
 FROM adm_menumaster_ac a
 WHERE lower(btrim(name))='admin' AND NOT is_deleted
   AND NOT EXISTS (SELECT 1 FROM adm_menumaster_ac m WHERE lower(btrim(m.name))='crew login');
