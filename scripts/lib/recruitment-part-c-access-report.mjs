import {recruitmentTab} from "../../shared/recruitment-screening-access.mjs";
const norm=value=>String(value??"").trim().toLowerCase();
const uuid=value=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(value??""));
export function partCImpact({users,roles,grants,denials,approvals,nominations}) {
  const eligible=(user,tab)=>{
    if(!user||!uuid(user.user_uuid))return {allowed:false,reason:"User UUID missing or unresolved"};
    const matched=roles.filter(r=>r.is_active&&!r.is_deleted&&norm(r.assigned_role)===norm(user.role));
    if(matched.length!==1)return {allowed:false,reason:"Active role missing or ambiguous"};
    const role=matched[0];
    if(!["office","sail admin"].includes(norm(user.user_type))||!["office","sail admin"].includes(norm(role.roletype)))
      return {allowed:false,reason:"Not an Office user"};
    if(!tab)return {allowed:false,reason:"Candidate status unmapped"};
    if(!grants.some(g=>g.ruid===role.ruid&&g.tab===tab&&g.view)||
      denials.some(d=>d.role_id===role.ruid&&d.resource_key==="recruitment.part_c.c1"&&d.action==="view"))
      return {allowed:false,reason:"No effective C1 View on current tab"};
    return {allowed:true,reason:null};
  };
  const identities=approvals.map(a=>{
    const matches=users.filter(u=>u.user_uuid===a.approver_uuid);
    const kind=!a.approver_uuid?"blank":!uuid(a.approver_uuid)?"legacy text":matches.length!==1?"unresolved UUID":"resolved UUID";
    return {id:a.id,candidateUuid:a.rec_can_uuid,deleted:!!a.is_deleted||!!a.candidate_deleted,
      status:a.candidate_status,kind,hasDecision:!!(a.approval_result||a.comments||a.approval_date||a.status==="Review Completed"),
      ...((kind==="resolved UUID")?eligible(matches[0],recruitmentTab(a.candidate_status)):{allowed:false,reason:"Identity not verified; no name matching"})};
  });
  const assignmentLosses=identities.filter(a=>!a.deleted&&a.kind==="resolved UUID"&&!a.allowed);
  const nominees=nominations.flatMap(n=>(n.selected_approver_uuids??[]).map(id=>{
    const matches=users.filter(u=>u.user_uuid===id);
    return {b8Id:n.id,candidateUuid:n.rec_can_uuid,userUuid:id,
      ...eligible(matches.length===1?matches[0]:null,recruitmentTab(n.candidate_status))};
  }));
  const nominationAssignmentDifferences=nominations.map(n=>{
    const selected=new Set(n.selected_approver_uuids??[]);
    const current=approvals.filter(a=>a.rec_can_uuid===n.rec_can_uuid&&!a.is_deleted&&!a.candidate_deleted);
    const assigned=new Set(current.filter(a=>uuid(a.approver_uuid)).map(a=>a.approver_uuid));
    return {b8Id:n.id,candidateUuid:n.rec_can_uuid,
      nominatedNotAssigned:[...selected].filter(id=>!assigned.has(id)),
      assignedNotNominated:[...assigned].filter(id=>!selected.has(id)),
      retainedLegacyRows:current.filter(a=>!uuid(a.approver_uuid)).map(a=>a.id)};
  }).filter(n=>n.nominatedNotAssigned.length||n.assignedNotNominated.length||n.retainedLegacyRows.length);
  const roleActions=grants.map(g=>({role:g.assigned_role,roleId:g.ruid,category:g.roletype,tab:g.tab,
    active:g.is_active&&!g.is_deleted,sections:[1,2,3].map(n=>({section:`C${n}`,
      actions:Object.fromEntries(["view","create","edit","delete"].map(action=>[action,{
        inherited:!!g[action],effective:!!g[action]&&!denials.some(d=>d.role_id===g.ruid&&d.resource_key===`recruitment.part_c.c${n}`&&d.action===action)
      }]))}))}));
  return {identities,assignmentLosses,nominees,nominationAssignmentDifferences,roleActions,
    reviewRequired:assignmentLosses.length>0||nominees.some(n=>!n.allowed)||nominationAssignmentDifferences.length>0,
    caveats:["No name matching. Current roles are not proof of historical grants.",
      "Legacy text is retained, never authority; pending records need explicit verified reassignment.",
      "B8 UUID selections are nominations, not an alternate live decision-authority list.",
      "C1 decisions have no defined automatic candidate-status consequence today; C3/manual transitions remain separately authorized."]};
}
