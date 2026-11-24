// Pure read-only report extension. The caller owns a READ ONLY transaction.
import { recruitmentTab } from "../../shared/recruitment-screening-access.mjs";

export const recruitmentProfileFamilies = [
  ["documents","cand_documents","doc_uuid","cand_documents_attachments"],
  ["visas","cand_visas","visa_uuid","cand_visas_attachments"],
  ["education","cand_education","edu_uuid","cand_education_attachments"],
  ["licenses","cand_licenses","lic_uuid","cand_licenses_attachments"],
  ["training","cand_training_courses","train_uuid","cand_training_attachments"],
  ["sea-service","cand_sea_service","sea_uuid","cand_sea_service_attachments"],
  ["additional-info","cand_additional_info","info_uuid","cand_additional_info_attachments"],
];
const roots = [
  "recruitment_candidates_v2","cand_vessel_types_applied","cand_personal_details",
  "cand_addresses","cand_family_info","cand_children","cand_next_of_kin",
  ...recruitmentProfileFamilies.map(f=>f[1]),"cand_approvals","cand_suitability",
  "cand_recruitment_decision","rec_candidate_screening",
];
const children = [
  ...recruitmentProfileFamilies.map(f=>[f[3],f[1],f[2]]),
  ["cand_suitability_vessel_types","cand_suitability","suit_uuid"],
  ["cand_suitability_fleet_groups","cand_suitability","suit_uuid"],
  ["cand_assigned_groups","cand_recruitment_decision","decision_uuid"],
];
export function matchingPartAImpact(grants, denies=[]) {
  const grouped = new Map();
  for (const g of grants) {
    const key=JSON.stringify([g.ruid,g.tab]);
    if(!grouped.has(key))grouped.set(key,{...g,view:false,create:false,edit:false,delete:false});
    for(const action of ["view","create","edit","delete"])grouped.get(key)[action] ||= g[action]===true;
  }
  return [...grouped.values()].map(g=>({
    roleId:g.ruid,role:g.assigned_role,category:g.roletype,tab:g.tab,
    roleActive:g.is_active===true&&!g.is_deleted,
    actions:Object.fromEntries(["view","create","edit","delete"].map(action=>[action,{
      // Legacy non-Part-B writes had no action gate. New rights cannot widen them.
      before:action==="view"?g.view:true,
      after:g[action]&&!denies.some(d=>d.role_id===g.ruid&&d.resource_key==="recruitment.part_a"&&d.action===action),
    }])),
  }));
}
export async function remainingRecruitmentAccessReport(client, metadata, users, roles, grants, denies) {
  const rows=async query=>(await client.query(query)).rows;
  const cols=table=>metadata.filter(m=>m.table_name===table).map(m=>m.column_name);
  const required=[...roots,...children.map(c=>c[0])];
  for(const table of required)
    if(!cols(table).includes("is_deleted")||!cols(table).includes("created_by_uuid"))
      throw Error(`Incomplete remaining-write report: public.${table} audit/ownership schema missing.`);
  const normalize=v=>String(v??"").trim().toLowerCase();
  const resolve=pointer=>{
    const found=users.filter(u=>String(u.user_uuid)===String(pointer)||String(u.id)===String(pointer));
    const user=found.length===1?found[0]:null;
    const matched=user?roles.filter(r=>r.is_active&&!r.is_deleted&&normalize(r.assigned_role)===normalize(user.role)):[];
    return {user,role:matched.length===1?matched[0]:null};
  };
  const can=(role,tab,action)=>!!role&&grants.some(g=>g.ruid===role.ruid&&g.tab===tab&&g[action]);
  const writerImpact=[], creatorImporters=[], auditGaps=[];
  for(const table of required) {
    const child=children.find(c=>c[0]===table);
    const fields=["created_by_uuid","updated_by_uuid","uploaded_by_uuid","checked_by_uuid","remark_by_uuid"].filter(f=>cols(table).includes(f));
    const records=await rows(`SELECT t.*,c.status AS candidate_status,c.is_deleted AS candidate_deleted
      FROM public."${table}" t ${child?`LEFT JOIN public."${child[1]}" p ON p."${child[2]}"=t."${child[2]}"`:""}
      LEFT JOIN public.recruitment_candidates_v2 c ON c.rec_can_uuid=${child?"p":"t"}.rec_can_uuid`);
    for(const record of records) {
      if(!fields.some(f=>record[f]))auditGaps.push({table,id:record.id,reason:"No stored writer pointer"});
      for(const field of fields) {
        if(!record[field])continue;
        const {user,role}=resolve(record[field]),tab=recruitmentTab(record.candidate_status);
        writerImpact.push({table,id:record.id,field,pointer:record[field],userId:user?.id??null,
          userUuid:user?.user_uuid??null,currentRole:role?.assigned_role??user?.role??null,
          category:role?.roletype??user?.user_type??null,tab,status:record.candidate_status,
          candidateDeleted:record.candidate_deleted,provenance:"legacy/unverified pointer; not authenticated historical evidence",
          rights:Object.fromEntries(["view","create","edit","delete"].map(a=>[a,can(role,tab,a)]))});
        if(table==="recruitment_candidates_v2"&&field==="created_by_uuid") {
          const category=normalize(role?.roletype??user?.user_type);
          creatorImporters.push({candidateUuid:record.rec_can_uuid,userId:user?.id??null,userUuid:user?.user_uuid??null,
            pointer:record[field],role:role?.assigned_role??user?.role??null,category,
            createInProgress:can(role,"In Progress","create"),
            flags:[...(!user||!role?["Identity or current role unresolved"]:[]),
              ...(["external","ship"].includes(category)?["External/Ship creator — operator must confirm direct CV submission"]:[]),
              ...(!can(role,"In Progress","create")?["No In Progress Create"]:[])],
            provenance:"legacy/unverified creator pointer; creation versus import not distinguishable"});
        }
      }
    }
  }
  const c1=await rows(`SELECT a.id,a.approver_uuid,
    EXISTS(SELECT 1 FROM public.master_users u WHERE u.user_uuid::text=a.approver_uuid) AS resolved
    FROM public.cand_approvals a`);
  const c1Values={blank:0,resolvedUuid:0,unresolvedUuid:0,legacyText:0};
  for(const r of c1) {
    if(!String(r.approver_uuid??"").trim())c1Values.blank++;
    else if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(r.approver_uuid))
      c1Values[r.resolved?"resolvedUuid":"unresolvedUuid"]++;
    else c1Values.legacyText++;
  }
  const partA=matchingPartAImpact(grants,denies);
  const losses=partA.flatMap(r=>Object.entries(r.actions).filter(([,v])=>v.before&&!v.after).map(([action])=>({...r,actions:undefined,action})));
  const gains=partA.flatMap(r=>Object.entries(r.actions).filter(([,v])=>!v.before&&v.after).map(([action])=>({...r,actions:undefined,action})));
  return {partA,partALosses:losses,partAGains:gains,writerImpact,creatorImporters,auditGaps,c1Values,
    c1ValueCaveat:"Non-UUID legacy text includes display names; never resolved into authority by name.",
    creatorCaveat:"No durable import-versus-manual marker or exhaustive historical caller log exists. Null/deleted/forged pointers cannot identify every creator.",
    reviewRequired:gains.length>0||losses.length>0||creatorImporters.some(c=>c.flags.length)||auditGaps.length>0};
}
