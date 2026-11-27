import {randomUUID} from "node:crypto";
import {sql} from "drizzle-orm";
import type {Request,Response} from "express";
import {remainingWrite,firstWriteRow,RecruitmentWriteError,unavailable,type WriteContext} from "./remainingWriteAccess";
import {requirePartC,partCRights} from "./partCAccess";
import {getRecruitmentWriteDb} from "./remainingWriteDb";
import {camelRecord} from "./unchangedWrite";
import {resolveRequestRole} from "../auth/roleResolutionService";
import {candidateSectionPermissions} from "./sectionPermissions";

const uuid=(s:unknown)=>typeof s==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
const fail=(message:string,status=400):never=>{throw new RecruitmentWriteError(status,message);};
const decisionKeys=["approvalResult","status","comments"] as const;
const snapshot=(r:any)=>({approvalDate:r?.approval_date??null,status:r?.status??null,
  approvalResult:r?.approval_result??null,comments:r?.comments??null});
const row=async(tx:any,id:string|number)=>firstWriteRow(tx,sql`SELECT * FROM cand_approvals
  WHERE id=${Number(id)} AND NOT coalesce(is_deleted,false) FOR UPDATE`);
async function actor(context:WriteContext){
  const u=await firstWriteRow(context.tx,sql`SELECT u.*,(SELECT count(*) FROM master_users d WHERE d.user_uuid=u.user_uuid) AS uuid_count
    FROM master_users u WHERE id=${context.role.masterUserId}`);
  if(!u||!uuid(u.user_uuid)||Number(u.uuid_count)!==1)fail("Your sign-in identity could not be verified. Ask your administrator to check your user record.",403);
  return {uuid:u.user_uuid,name:u.fullname?.trim()||"Name not recorded",
    designation:u.designation?.trim()||"Designation not recorded"};
}
async function eligible(context:WriteContext,id:string){
  if(!uuid(id))fail("Choose an approver using their verified user identity, not a name.");
  const users=(await context.tx.execute(sql`SELECT * FROM master_users WHERE user_uuid=${id}`)).rows;
  if(users.length!==1)fail("This approver's user identity is unavailable.");
  const u=users[0];
  // This checks a persisted nominee, never substitutes them for the deciding actor.
  const candidateRequest={...context.req,user:{...context.req.user,id:u.id,userType:u.user_type}} as Request;
  const access=await partCRights(context.tx,candidateRequest,context.candidate);
  if(!access.rights[0].view)fail("Choose an Office approver with C1 View on this candidate's current tab.",403);
  return {uuid:id,name:u.fullname?.trim()||"Name not recorded",designation:u.designation?.trim()||"Designation not recorded"};
}
function input(body:any,allowed:string[]){
  if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!allowed.includes(k)))
    fail("This approval request contains unsupported fields. Identity and dates are recorded by the server.");
}
async function assignments(context:WriteContext){
  return (await context.tx.execute(sql`SELECT * FROM cand_approvals
    WHERE rec_can_uuid=${context.candidate.rec_can_uuid} AND NOT coalesce(is_deleted,false)
    ORDER BY sort_order,id FOR UPDATE`)).rows;
}
async function createAssignment(context:WriteContext,id:string,replaces?:string,reason?:string){
  const nominee=await eligible(context,id),by=await actor(context);
  const current=await assignments(context);
  if(replaces){
    const legacy=current.find((r:any)=>r.approval_uuid===replaces);
    if(!legacy||legacy.assigned_at||legacy.approval_result||legacy.status==="Review Completed")
      fail("Only a pending legacy approval can be explicitly replaced.");
    if(!reason?.trim())fail("Enter a reason for replacing the legacy approval.");
    if(current.some((r:any)=>r.replaces_approval_uuid===replaces))fail("This legacy approval already has a verified replacement.");
  }
  // Only the validated legacy source may be excluded. Another active
  // assignment (including a verified replacement) still conflicts.
  if(current.some((r:any)=>r.approver_uuid===id&&r.approval_uuid!==replaces))
    fail("This user is already assigned to this candidate.");
  return firstWriteRow(context.tx,sql`INSERT INTO cand_approvals
    (approval_uuid,rec_can_uuid,approver_uuid,assigned_name,assigned_designation,assigned_at,assigned_by_uuid,
     sort_order,created_by_uuid,updated_by_uuid,replaces_approval_uuid,replacement_reason)
    VALUES(${randomUUID()},${context.candidate.rec_can_uuid},${nominee.uuid},${nominee.name},${nominee.designation},
      now(),${by.uuid}::uuid,${current.length},${by.uuid},${by.uuid},${replaces??null},${reason?.trim()??null}) RETURNING *`);
}
async function ownDecision(context:WriteContext,current:any,body:any){
  input(body,[...decisionKeys]);
  await requirePartC(context.tx,context.req,context.candidate,1,["view"]);
  const by=await actor(context);
  if(!current?.assigned_at||!uuid(current.approver_uuid))fail("This legacy approval has no verified assigned identity. Ask an authorized user to create a verified pending replacement.",403);
  if(current.approver_uuid!==by.uuid)fail("You may record or change only your own assigned decision.",403);
  if(!Object.keys(body).length)fail("Choose a decision or explicitly clear it.");
  if("approvalResult" in body&&![null,"","Yes","Yes, Conditional","No"].includes(body.approvalResult))fail("Choose a supported approval decision.");
  if("status" in body&&![null,"","Review Pending","Review Completed"].includes(body.status))fail("Choose a supported review status.");
  if("comments" in body&&body.comments!==null&&(typeof body.comments!=="string"||body.comments.length>500))fail("Decision comments must be at most 500 characters.");
  const next={...snapshot(current)};
  for(const key of decisionKeys)if(Object.hasOwn(body,key))next[key]=body[key]||null;
  if(["Yes, Conditional","No"].includes(next.approvalResult??"")&&!next.comments?.trim())
    fail(next.approvalResult==="Yes, Conditional"?"Please state the condition":"Please state the reason.");
  // Review state is a consequence of a verified decision, never a second choice.
  // Legacy rows have already been refused above and are not rewritten.
  next.status=next.approvalResult?"Review Completed":"Review Pending";
  const at=new Date();
  next.approvalDate=at.toISOString().slice(0,10);
  const saved=await firstWriteRow(context.tx,sql`UPDATE cand_approvals SET approval_date=${next.approvalDate},
    approval_result=${next.approvalResult},status=${next.status},comments=${next.comments},
    decision_by_uuid=${by.uuid}::uuid,decision_by_name=${by.name},decision_by_designation=${by.designation},
    decided_at=${at},decision_sequence=decision_sequence+1,updated_by_uuid=${by.uuid},updated_at=${at}
    WHERE id=${current.id} AND rec_can_uuid=${context.candidate.rec_can_uuid} RETURNING *`);
  await context.tx.execute(sql`INSERT INTO recruitment_c1_decision_history
    (submission_uuid,approval_uuid,candidate_uuid,sequence_number,actor_uuid,actor_name,actor_designation,
      submitted_at,previous_decision,new_decision)
    VALUES(${randomUUID()}::uuid,${saved.approval_uuid},${saved.rec_can_uuid},${saved.decision_sequence},
      ${by.uuid}::uuid,${by.name},${by.designation},${at},${JSON.stringify(snapshot(current))}::jsonb,${JSON.stringify(snapshot(saved))}::jsonb)`);
  return saved;
}
type Operation="create"|"update"|"delete"|"decision"|"fallback"|"reconcile";
export function c1Write(operation:Operation){
  return remainingWrite(async(tx,req)=>{
    let candidate=req.params.recCanUuid;
    if(req.params.id){
      if(!/^[1-9]\d*$/.test(req.params.id))unavailable();
      const initial=await firstWriteRow(tx,sql`SELECT rec_can_uuid FROM cand_approvals WHERE id=${Number(req.params.id)} AND NOT coalesce(is_deleted,false)`);
      if(!initial)unavailable();candidate=initial.rec_can_uuid;
    }
    return {candidate,check:async()=>{}};
  },async(req,res)=>{
    const c=res.locals.recruitmentWriteContext as WriteContext,body=req.body??{};
    const current=req.params.id?await row(c.tx,req.params.id):null;
    if(req.params.id&&(!current||current.rec_can_uuid!==c.candidate.rec_can_uuid))unavailable();
    if(operation==="decision"||(operation==="update"&&decisionKeys.some(k=>Object.hasOwn(body,k))))
      return res.json(camelRecord(await ownDecision(c,current,body)));
    if(operation==="fallback"){
      input(body,[...decisionKeys]);
      await requirePartC(c.tx,req,c.candidate,1,["view"]);
      if(!["sail admin","super admin"].includes(c.role.roleName.trim().toLowerCase())||(await assignments(c)).length)
        fail("The administrator fallback is available only when no approver is assigned.",403);
      const by=await actor(c),created=await createAssignment(c,by.uuid);
      return res.json(camelRecord(await ownDecision(c,created,body)));
    }
    if(operation==="reconcile"){
      input(body,["confirm"]);
      if(body.confirm!==true)fail("Confirm the explicit B8 nomination reconciliation.");
      await requirePartC(c.tx,req,c.candidate,1,["view"]);
      const bRights=await candidateSectionPermissions(c.tx,req,c.candidate.rec_can_uuid,c.candidate.status,false);
      const b8=await firstWriteRow(c.tx,sql`SELECT selected_approver_uuids FROM screening_b8_shortlisting
        WHERE rec_can_uuid=${c.candidate.rec_can_uuid} AND NOT coalesce(is_deleted,false) FOR UPDATE`);
      if(!b8||!bRights[7].view)fail("B8 View is required to reconcile nominations.",403);
      const selected:string[]=b8.selected_approver_uuids??[],existing=await assignments(c);
      if(new Set(selected).size!==selected.length)fail("B8 contains duplicate nominations. Correct B8 before reconciling.");
      const add=selected.filter(id=>!existing.some((r:any)=>r.approver_uuid===id&&r.assigned_at));
      const remove=existing.filter((r:any)=>r.assigned_at&&!selected.includes(r.approver_uuid)&&!r.decision_sequence);
      const reorder=existing.filter((r:any)=>r.assigned_at&&!r.decision_sequence&&selected.includes(r.approver_uuid)&&r.sort_order!==selected.indexOf(r.approver_uuid));
      for(const [action,needed] of [["create",add.length],["delete",remove.length],["edit",reorder.length]] as const){
        if(!needed)continue;
        if(!bRights[7][action])fail(`B8 ${action} is required for this nomination reconciliation.`,403);
        await requirePartC(c.tx,req,c.candidate,1,[action]);
      }
      // Validate every nominee before any addition/removal.
      for(const id of selected)await eligible(c,id);
      const by=await actor(c);
      for(const r of remove)await c.tx.execute(sql`UPDATE cand_approvals SET is_deleted=true,updated_at=now(),updated_by_uuid=${by.uuid} WHERE id=${r.id}`);
      for(const id of add)await createAssignment(c,id);
      await c.tx.execute(sql`UPDATE cand_approvals SET sort_order=array_position(${sql.param(selected)}::text[],approver_uuid)-1,
        updated_at=now(),updated_by_uuid=${by.uuid} WHERE rec_can_uuid=${c.candidate.rec_can_uuid} AND assigned_at IS NOT NULL
        AND decision_sequence=0 AND NOT coalesce(is_deleted,false) AND approver_uuid=ANY(${sql.param(selected)}::text[])
        AND sort_order IS DISTINCT FROM array_position(${sql.param(selected)}::text[],approver_uuid)-1`);
      return res.json({added:add.length,removed:remove.length,
        retainedDecisions:existing.filter((r:any)=>r.decision_sequence&&!selected.includes(r.approver_uuid)).length});
    }
    if(operation==="create"){
      input(body,["approverUuid","replacesApprovalUuid","replacementReason"]);
      await requirePartC(c.tx,req,c.candidate,1,["create"]);
      if(body.replacesApprovalUuid)await requirePartC(c.tx,req,c.candidate,1,["edit"]);
      return res.status(201).json(camelRecord(await createAssignment(c,body.approverUuid,body.replacesApprovalUuid,body.replacementReason)));
    }
    if(!current?.assigned_at)fail("Legacy approvals are retained read-only. Use explicit verified reassignment for a pending approval.",403);
    if(current.decision_sequence)fail("An administrator cannot remove or reassign a recorded decision.",403);
    if(operation==="delete"){
      await requirePartC(c.tx,req,c.candidate,1,["delete"]);
      const by=await actor(c);
      await c.tx.execute(sql`UPDATE cand_approvals SET is_deleted=true,updated_at=now(),updated_by_uuid=${by.uuid} WHERE id=${current.id}`);
      return res.json({success:true});
    }
    input(body,["approverUuid"]);
    if(body.approverUuid===current.approver_uuid){
      await requirePartC(c.tx,req,c.candidate,1,["view"]);
      return res.json(camelRecord(current));
    }
    await requirePartC(c.tx,req,c.candidate,1,["edit"]);
    const nominee=await eligible(c,body.approverUuid),by=await actor(c);
    const duplicates=(await assignments(c)).some((r:any)=>r.id!==current.id&&r.approver_uuid===nominee.uuid);
    if(duplicates)fail("This user is already assigned to this candidate.");
    const saved=await firstWriteRow(c.tx,sql`UPDATE cand_approvals SET approver_uuid=${nominee.uuid},
      assigned_name=${nominee.name},assigned_designation=${nominee.designation},assigned_at=now(),
      assigned_by_uuid=${by.uuid}::uuid,updated_by_uuid=${by.uuid},updated_at=now() WHERE id=${current.id} RETURNING *`);
    return res.json(camelRecord(saved));
  });
}
export async function c1NominationPreview(req:Request,res:Response){
  const tx=getRecruitmentWriteDb(),candidate=await firstWriteRow(tx,sql`SELECT * FROM recruitment_candidates_v2 WHERE rec_can_uuid=${req.params.recCanUuid}`);
  const b=await candidateSectionPermissions(tx,req,candidate.rec_can_uuid,candidate.status,false);
  if(!b[7].view)return res.status(403).json({message:"B8 View is required to inspect nominations."});
  const saved=await firstWriteRow(tx,sql`SELECT selected_approver_uuids FROM screening_b8_shortlisting
    WHERE rec_can_uuid=${candidate.rec_can_uuid} AND NOT coalesce(is_deleted,false)`);
  const selected:string[]=saved?.selected_approver_uuids??[];
  const rows=(await tx.execute(sql`SELECT * FROM cand_approvals WHERE rec_can_uuid=${candidate.rec_can_uuid}
    AND NOT coalesce(is_deleted,false) ORDER BY sort_order,id`)).rows;
  const users=(await tx.execute(sql`SELECT user_uuid,fullname,designation FROM master_users WHERE user_uuid=ANY(${sql.param(selected)}::text[])`)).rows;
  res.json({
    additions:selected.filter(id=>!rows.some((r:any)=>r.assigned_at&&r.approver_uuid===id))
      .map(id=>({uuid:id,name:users.find((u:any)=>u.user_uuid===id)?.fullname||"Name not recorded"})),
    removals:rows.filter((r:any)=>r.assigned_at&&!r.decision_sequence&&!selected.includes(r.approver_uuid)).map(camelRecord),
    retainedDecisions:rows.filter((r:any)=>r.decision_sequence&&!selected.includes(r.approver_uuid)).map(camelRecord),
    legacyRows:rows.filter((r:any)=>!r.assigned_at).map(camelRecord),
  });
}
export async function c1History(req:Request,res:Response){
  const tx=getRecruitmentWriteDb();
  const entry=await firstWriteRow(tx,sql`SELECT approval_uuid FROM cand_approvals
    WHERE id=${Number(req.params.id)} AND rec_can_uuid=${req.params.recCanUuid}`);
  if(!entry)return res.status(404).json({message:"This approval history is unavailable."});
  const rows=(await tx.execute(sql`SELECT * FROM recruitment_c1_decision_history
    WHERE approval_uuid=${entry.approval_uuid} AND candidate_uuid=${req.params.recCanUuid} ORDER BY sequence_number DESC`)).rows;
  return res.json(rows.map(camelRecord));
}
export async function c1EligibleUsers(req:Request,res:Response){
  const tx=getRecruitmentWriteDb();
  const candidate=await firstWriteRow(tx,sql`SELECT * FROM recruitment_candidates_v2 WHERE rec_can_uuid=${req.params.recCanUuid}`);
  const resolved=await resolveRequestRole(req,tx);
  if(!resolved.ok)return res.status(403).json({message:"Access unavailable."});
  const context={tx,req,candidate,role:resolved.role} as WriteContext;
  const users=(await tx.execute(sql`SELECT user_uuid FROM master_users ORDER BY fullname,id`)).rows,eligibleUsers=[];
  for(const u of users){
    try{eligibleUsers.push(await eligible(context,u.user_uuid));}
    catch(error){if(!(error instanceof RecruitmentWriteError))throw error;}
  }
  return res.json(eligibleUsers);
}
