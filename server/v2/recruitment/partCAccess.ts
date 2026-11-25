import type {Request,Response} from "express";
import {sql} from "drizzle-orm";
import {getDb} from "../db";
import {resolveRequestRole} from "../auth/roleResolutionService";
import {roleSectionPermissions} from "./sectionPermissions";
import {recruitmentTab} from "../../../shared/recruitment-screening-access.mjs";
import {type SectionAction,noSectionRights} from "../../../shared/recruitment-section-permissions";
import {RecruitmentWriteError,firstWriteRow,unavailable} from "./remainingWriteAccess";
import {withRemainingWriteDb} from "./remainingWriteDb";
export async function partCRights(tx:any,req:Request,candidate:any){
  const resolved=await resolveRequestRole(req,tx);
  if(!resolved.ok)unavailable();
  if(!resolved.ok)throw Error("Unreachable");
  const role=resolved.role;
  const office=[role.roleType,role.masterUserType].every(v=>["office","sail admin"].includes(v.trim().toLowerCase()));
  const state=await roleSectionPermissions(tx,role.roleId),tab=recruitmentTab(candidate.status);
  return {role,rights:[1,2,3].map(n=>Object.fromEntries((["view","create","edit","delete"] as SectionAction[]).map(action=>[
    action,office&&!!(tab?state.tabs[tab]:noSectionRights())?.[action]&&
    !state.denies.some(d=>d.resource===`recruitment.part_c.c${n}`&&d.action===action),
  ])))};
}
export async function requirePartC(tx:any,req:Request,candidate:any,section:number,actions:SectionAction[]){
  const access=await partCRights(tx,req,candidate);
  for(const action of actions)if(!access.rights[section-1]?.[action])
    throw new RecruitmentWriteError(403,`You need ${action[0].toUpperCase()+action.slice(1)} permission for C${section} on this candidate's current Recruitment tab.`);
  return access;
}
type Kind="approval"|"suitability"|"decision"|"vessel-type"|"fleet-group"|"assigned-group";
const parents={
  "vessel-type":{table:"cand_suitability",key:"suit_uuid",param:"suitUuid"},
  "fleet-group":{table:"cand_suitability",key:"suit_uuid",param:"suitUuid"},
  "assigned-group":{table:"cand_recruitment_decision",key:"decision_uuid",param:"decisionUuid"},
};
export function partCRead(kind:Kind,handler:(req:Request,res:Response)=>Promise<any>){
  return async(req:Request,res:Response)=>{
    if(!req.user)return res.status(401).json({message:"Sign in before viewing Recruitment."});
    try{
      const base=getDb();
      await base.transaction(async(tx:any)=>{
        let candidateUuid=req.params.recCanUuid;
        if(kind in parents){
          const p=parents[kind as keyof typeof parents];
          const parent=await firstWriteRow(tx,sql`SELECT rec_can_uuid FROM ${sql.identifier(p.table)}
            WHERE ${sql.identifier(p.key)}=${req.params[p.param]} AND NOT coalesce(is_deleted,false)`);
          if(!parent)unavailable();candidateUuid=parent.rec_can_uuid;
        }
        const candidate=await firstWriteRow(tx,sql`SELECT * FROM recruitment_candidates_v2
          WHERE rec_can_uuid=${candidateUuid} AND NOT coalesce(is_deleted,false) FOR SHARE`);
        if(!candidate)unavailable();
        await requirePartC(tx,req,candidate,kind==="approval"?1:["suitability","vessel-type","fleet-group"].includes(kind)?2:3,["view"]);
        res.setHeader("Cache-Control","no-store");
        await withRemainingWriteDb({base,tx,active:true,commit:[],rollback:[]},()=>handler(req,res));
      });
    }catch(error){
      if(!res.headersSent)return res.status(error instanceof RecruitmentWriteError?error.status:500)
        .json({message:error instanceof RecruitmentWriteError?error.message:"This Part C record could not be loaded. Retry."});
    }
  };
}
export async function partCAccess(req:Request,res:Response){
  if(!req.user)return res.status(401).json({message:"Sign in before viewing Recruitment."});
  try{
    const tx=getDb(),candidate=await firstWriteRow(tx,sql`SELECT * FROM recruitment_candidates_v2
      WHERE rec_can_uuid=${req.params.recCanUuid} AND NOT coalesce(is_deleted,false)`);
    if(!candidate)unavailable();
    const {rights,role}=await partCRights(tx,req,candidate);
    const actor=await firstWriteRow(tx,sql`SELECT user_uuid FROM master_users WHERE id=${role.masterUserId}`);
    const assigned=await firstWriteRow(tx,sql`SELECT 1 FROM cand_approvals
      WHERE rec_can_uuid=${req.params.recCanUuid} AND NOT coalesce(is_deleted,false) LIMIT 1`);
    res.setHeader("Cache-Control","no-store");
    return res.json({rights,actorUuid:actor?.user_uuid??null,canUseNoAssigneeFallback:!assigned&&rights[0].view&&
      ["sail admin","super admin"].includes(role.roleName.trim().toLowerCase())});
  }catch(error){return res.status(error instanceof RecruitmentWriteError?error.status:500).json({message:"Part C access could not be checked. Retry."});}
}
