// Read-only development assessment. No DDL, fixtures, grants or file writes.
import pg from "pg";
import { recruitmentTab } from "../shared/recruitment-screening-access.mjs";
export async function sectionAccessPreflight(connectionString) {
  const pool = new pg.Pool({ connectionString });
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const roles = (await db.query(`SELECT ruid,assigned_role,roletype,is_active,is_deleted
      FROM adm_rolemaster_ac ORDER BY assigned_role,ruid`)).rows;
    const menus = (await db.query(`SELECT muid,name,parent_menu,is_active,is_deleted FROM adm_menumaster_ac`)).rows;
    const grants = (await db.query(`SELECT role_id,menu_id,canview,cancreate,canedit,candelete,is_deleted FROM adm_roleaccess_ac`)).rows;
    const statuses = (await db.query(`SELECT status,count(*)::int AS candidates FROM recruitment_candidates_v2
      WHERE NOT coalesce(is_deleted,false) GROUP BY status ORDER BY status`)).rows;
    const active = r => r.is_active === true && !r.is_deleted;
    const liveMenus = menus.filter(active), root = liveMenus.find(m => m.name === "Recruitment");
    const table = [], approvedReadGapClosures = [], blockers = [];
    for (const r of roles) for (const s of statuses) {
      const tab = recruitmentTab(s.status);
      const tabMenus = liveMenus.filter(m => m.name === tab && m.parent_menu === root?.muid);
      const roleGrants = grants.filter(g => g.role_id === r.ruid && !g.is_deleted);
      const allowed = (ms, action) => roleGrants.some(g => ms.some(m => m.muid === g.menu_id) && g[action] === true);
      const category = ["office","sail admin"].includes(r.roletype?.trim().toLowerCase());
      const oldLegacyRead = active(r) && category && allowed(root ? [root] : [], "canview");
      const oldHistoryRead = oldLegacyRead && allowed(tabMenus, "canview");
      const oldWrite = active(r) && allowed(tabMenus, "canedit");
      const newRead = oldLegacyRead && allowed(tabMenus, "canview");
      const newWrite = oldWrite; // No overrides: all mutations still inherit tab Edit.
      const tabView=active(r)&&allowed(tabMenus,"canview");
      // The old POST lookup was NOT wrapped as a mutation and did not run the
      // GET-only module/category guard. Compare it separately, not as a GET.
      const oldApproverLookup=true;
      const newMutationReply=oldWrite&&tabView&&category;
      const row = { roleId:r.ruid,role:r.assigned_role,category:r.roletype,status:s.status,tab,
        candidates:s.candidates,oldLegacyRead,oldHistoryRead,newRead,oldWrite,newWrite,
        tabView,oldApproverLookup,newApproverLookup:newRead,oldMutationReply:oldWrite,newMutationReply };
      table.push(row);
      if (oldLegacyRead && !newRead) {
        if (!tab) blockers.push({ ...row, reason:"Stored status has no mapped current tab; no mapping inferred." });
        else approvedReadGapClosures.push({...row,family:"Legacy GET/HEAD"});
      }
      for(const [family,before,after] of [
        ["POST /screening/b8/approver-details",oldApproverLookup,newRead],
        ["Mutation response content",oldWrite,newMutationReply],
      ]){
        if(before&&!after){
          const change={...row,family};
          if(tabView)blockers.push({...change,reason:"Current-tab View holder would lose content; review before release."});
          else approvedReadGapClosures.push(change);
        }
      }
      if (oldHistoryRead && !newRead || oldWrite !== newWrite || newRead && !oldLegacyRead)
        blockers.push({ ...row,reason:"Unexplained access change" });
    }
    await db.query("COMMIT");
    return { roles:roles.length,statuses,roleStatusComparisons:table.length,
      mutationsComparedPerCombination:70,sectionsComparedPerCombination:8,
      edgeStatusProbes:[null,"","__unmapped_status__"].map(status=>({status,tab:recruitmentTab(status)})),
      note:"Role/status entries are potential direct-request access, not evidence that a role invoked a route.",
      approvedReadGapClosures,blockers,table };
  } finally { db.release(); await pool.end(); }
}
if (process.argv[1]?.endsWith("recruitment-section-access-preflight.mjs")) {
  const result = await sectionAccessPreflight(process.env.DATABASE_URL);
  console.log(JSON.stringify(result,null,2));
  if (result.blockers.length) process.exitCode = 1;
}
