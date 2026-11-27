// Operator-run, database-only report: no application imports, migrations or writes.
import pg from "pg";
import {pathToFileURL} from "node:url";
import {recruitmentTab} from "../shared/recruitment-screening-access.mjs";
const norm=v=>String(v??"").trim().toLowerCase();
const uuid=v=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(v??""));
const office=v=>["office","sail admin"].includes(norm(v));
export function recruitmentReadImpact({roles,users,menus,grants,denials,candidates,approvals}){
  const activeMenus=menus.filter(m=>m.is_active&&!m.is_deleted);
  const moduleMenus=activeMenus.filter(m=>norm(m.name)==="recruitment");
  const roleAccess=roles.map(r=>{
    const moduleGrants=grants.filter(g=>g.role_id===r.ruid&&moduleMenus.some(m=>m.muid===g.menu_id)&&!g.is_deleted);
    const oldAllowed=r.is_active&&!r.is_deleted&&office(r.roletype)&&moduleGrants.length===1&&moduleGrants[0].canview===true;
    const partA=!denials.some(d=>d.role_id===r.ruid&&d.resource_key==="recruitment.part_a"&&d.action==="view");
    const c1=!denials.some(d=>d.role_id===r.ruid&&d.resource_key==="recruitment.part_c.c1"&&d.action==="view");
    return {roleId:r.ruid,role:r.assigned_role,category:r.roletype,moduleView:oldAllowed,
      statuses:[...new Set(candidates.filter(c=>!c.is_deleted).map(c=>c.status))].map(status=>{
        const tab=recruitmentTab(status);
        const tabMenus=activeMenus.filter(m=>m.name===tab&&moduleMenus.some(p=>p.muid===m.parent_menu&&p.name==="Recruitment"));
        const tabView=!!tab&&grants.some(g=>g.role_id===r.ruid&&!g.is_deleted&&g.canview&&tabMenus.some(m=>m.muid===g.menu_id));
        return {status,tab,candidates:candidates.filter(c=>!c.is_deleted&&c.status===status).length,
          tabView,candidateView:oldAllowed&&tabView,partAView:oldAllowed&&tabView&&partA,c1View:oldAllowed&&tabView&&c1,
          change:oldAllowed&&!tabView?"intended direct-request closure":
            oldAllowed&&tabView&&!partA?"explicit Part A denial":"unchanged",unexplainedGain:false};
      })};
  });
  const assignments=approvals.map(a=>{
    const candidate=candidates.find(c=>c.rec_can_uuid===a.rec_can_uuid);
    const active=!a.is_deleted&&!!candidate&&!candidate.is_deleted;
    const recordedDecision=!!(a.approval_result&&String(a.approval_result).trim());
    const legacy=!uuid(a.approver_uuid),matches=users.filter(u=>u.user_uuid===a.approver_uuid);
    const person=matches.length===1?matches[0]:null;
    const matchedRoles=person?roles.filter(r=>r.is_active&&!r.is_deleted&&norm(r.assigned_role)===norm(person.role)):[];
    const access=matchedRoles.length===1?roleAccess.find(r=>r.roleId===matchedRoles[0].ruid):null;
    const statusAccess=access?.statuses.find(s=>s.status===candidate?.status);
    const allowed=!legacy&&!!person&&office(person.user_type)&&!!statusAccess?.candidateView&&!!statusAccess?.c1View;
    return {id:a.id,candidateUuid:a.rec_can_uuid,candidateStatus:candidate?.status??null,
      active,recordedDecision,legacy,verifiedIdentity:!legacy&&!!person,
      role:person?.role??null,allowed:legacy?null:allowed,
      blocker:legacy?active&&!recordedDecision:active&&!allowed,
      reason:legacy?"Unverified legacy identity; reads follow the reader's own role, without exemption":
        !person?"UUID missing or ambiguous in user master":
        matchedRoles.length!==1?"Active role missing or ambiguous":
        !allowed?"No effective module/current-tab/C1 View or not Office":"Verified access retained"};
  });
  const legacy=assignments.filter(a=>a.legacy);
  const unmappedStatuses=[...new Set(candidates.filter(c=>!c.is_deleted&&!recruitmentTab(c.status)).map(c=>c.status))];
  return {readOnly:true,roleAccess,verifiedAssignments:assignments.filter(a=>!a.legacy),
    legacy:{count:legacy.length,active:legacy.filter(a=>a.active).length,rows:legacy,
      caveat:"Legacy identities are unverified. Their holders' read access is governed solely by their own role. Legacy rows never authorize decisions."},
    legacyNeedingVerifiedReplacement:legacy.filter(a=>a.blocker),
    blockers:assignments.filter(a=>a.blocker),unmappedStatuses,
    reviewRequired:assignments.some(a=>a.blocker)||unmappedStatuses.length>0,
    caveats:["Current development grants are not production clearance.",
      "Run on every production tenant and review intended losses and all blockers before release.",
      "Historical decisions and inconsistent legacy Review Pending labels are retained exactly as stored.",
      "Roles describe current grants, not historical access; no name matching is performed."]};
}
export async function recruitmentReadAccessReport(client){
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try{
    const rows=async(table,columns="*")=>(await client.query(`SELECT ${columns} FROM public.${table}`)).rows;
    return recruitmentReadImpact({
      roles:await rows("adm_rolemaster_ac"),users:await rows("master_users","id,user_uuid,role,user_type"),
      menus:await rows("adm_menumaster_ac"),grants:await rows("adm_roleaccess_ac"),
      denials:await rows("adm_recruitment_section_overrides","role_id,resource_key,action"),
      candidates:await rows("recruitment_candidates_v2","rec_can_uuid,status,is_deleted"),
      approvals:await rows("cand_approvals","id,rec_can_uuid,approver_uuid,is_deleted,approval_result")});
  }finally{await client.query("ROLLBACK");}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const client=new pg.Client({connectionString:process.env.DATABASE_URL,options:"-c default_transaction_read_only=on"});
  try{
    if(!process.env.DATABASE_URL)throw Error("Database connection required.");
    await client.connect();const report=await recruitmentReadAccessReport(client);
    console.log(JSON.stringify(report,null,2));process.exitCode=report.reviewRequired?2:0;
  }catch(error){console.error(`Read access report incomplete (${error.code??"connection/schema unavailable"}). No writes requested.`);process.exitCode=1;}
  finally{await client.end();}
}
