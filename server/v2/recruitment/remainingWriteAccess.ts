import type {Request,Response} from "express";
import {sql} from "drizzle-orm";
import {getDb} from "../db";
import {resolveRequestRole} from "../auth/roleResolutionService";
import {recruitmentTab} from "../../../shared/recruitment-screening-access.mjs";
import {roleSectionPermissions} from "./sectionPermissions";
import {withRemainingWriteDb} from "./remainingWriteDb";
import type {SectionAction,SectionRights} from "../../../shared/recruitment-section-permissions";

export class RecruitmentWriteError extends Error{
  constructor(public status:number,message:string,public responseBody?:unknown){super(message);}
}
export const unavailable=()=>{throw new RecruitmentWriteError(403,
  "This Recruitment record is unavailable or you do not have permission to change it. Ask your administrator to check your access.");};
export const firstWriteRow=async(tx:any,query:any)=>(await tx.execute(query)).rows[0];
export const writeIdentifier=(name:string)=>sql.identifier(name);
export type WriteContext={tx:any;req:Request;candidate:any;role:any;rights:SectionRights;
  require:(actions:SectionAction[],partA?:boolean)=>Promise<void>;unchangedResponse?:unknown};
type Handler=(req:Request,res:Response)=>Promise<any>;
export type WritePolicy=(tx:any,req:Request)=>Promise<{candidate?:string;check:(context:WriteContext)=>Promise<void>}>;

export async function requireRecruitmentTab(tx:any,req:Request,tab:string,actions:SectionAction[],partA=false){
  const resolved=await resolveRequestRole(req,tx);
  if(!resolved.ok)unavailable();
  if(!resolved.ok)throw Error("Unreachable");
  const state=await roleSectionPermissions(tx,resolved.role.roleId);
  const rights=state.tabs[tab];
  for(const action of new Set(actions)){
    if(!rights?.[action]||(partA&&state.denies.some(d=>d.resource==="recruitment.part_a"&&d.action===action)))
      throw new RecruitmentWriteError(403,`You need ${action[0].toUpperCase()+action.slice(1)} permission for ${partA?"Part A on ":""}Recruitment — ${tab}. Ask your administrator to check your access.`);
  }
  return {role:resolved.role,rights,state};
}
/** Authorization, every repository effect and deferred file effects have one lifetime. */
export function remainingWrite(policy:WritePolicy,handler:Handler):Handler{
  return async(req,res)=>{
    if(!req.user)return res.status(401).json({message:"Sign in before changing Recruitment."});
    const json=res.json,send=res.send;
    let response:any,responded=false;
    const commit:Array<()=>Promise<void>>=[],rollback:Array<()=>Promise<void>>=[];
    try{
      const base=getDb();
      await base.transaction(async(tx:any)=>{
        const target=await policy(tx,req);
        const candidate=target.candidate?await firstWriteRow(tx,sql`SELECT * FROM recruitment_candidates_v2
          WHERE rec_can_uuid=${target.candidate} AND NOT coalesce(is_deleted,false) FOR UPDATE`):null;
        if(target.candidate&&!candidate)unavailable();
        const tab=candidate?recruitmentTab(candidate.status):"In Progress";
        if(!tab)throw new RecruitmentWriteError(403,"This candidate's status has no Recruitment tab. Ask your administrator to review it.");
        const {role,rights}=await requireRecruitmentTab(tx,req,tab,[]);
        const context:WriteContext={tx,req,candidate,role,rights,
          require:async(actions,partA=false)=>{await requireRecruitmentTab(tx,req,tab,actions,partA);}};
        await target.check(context);
        if(context.unchangedResponse!==undefined){response=context.unchangedResponse;responded=true;return;}
        res.locals.recruitmentWriteContext=context;
        // Never accept ownership relocation or caller-created audit facts.
        await withRemainingWriteDb({base,tx,active:true,commit,rollback},async()=>{
          res.json=((value:any)=>{response=value;responded=true;return res;}) as Response["json"];
          res.send=((value:any)=>{response=value;responded=true;return res;}) as Response["send"];
          await handler(req,res);
          if(!responded||res.statusCode>=400)throw new RecruitmentWriteError(
            res.statusCode>=400?res.statusCode:500,"Recruitment could not be saved. Reload and try again.",responded?response:undefined);
        });
      });
      for(const work of commit)try{await work();}catch{console.error("[Recruitment] Committed file cleanup needs attention.");}
      res.json=json;res.send=send;
      return res.json(response);
    }catch(error){
      for(const work of rollback.reverse())try{await work();}catch{console.error("[Recruitment] Upload rollback needs attention.");}
      res.json=json;res.send=send;
      if(error instanceof RecruitmentWriteError)return res.status(error.status).json(error.responseBody??{message:error.message});
      console.error("[Recruitment] Authorized write failed",error);
      return res.status(500).json({message:"Recruitment could not be saved. Reload and try again, or contact your administrator."});
    }
  };
}
export async function partAAccess(req:Request,res:Response){
  if(!req.user)return res.status(401).json({message:"Sign in before checking access."});
  try{
    const tx=getDb();
    const candidate=await firstWriteRow(tx,sql`SELECT status FROM recruitment_candidates_v2
      WHERE rec_can_uuid=${req.params.recCanUuid} AND NOT coalesce(is_deleted,false)`);
    const tab=candidate&&recruitmentTab(candidate.status);
    if(!tab)unavailable();
    const {rights,state,role}=await requireRecruitmentTab(tx,req,tab,[]);
    const office=["office","sail admin"].includes(role.roleType.trim().toLowerCase())&&
      ["office","sail admin"].includes(role.masterUserType.trim().toLowerCase());
    return res.json(Object.fromEntries((["view","create","edit","delete"] as SectionAction[]).map(action=>[action,
      rights[action]&&(action!=="view"||office)&&!state.denies.some(d=>d.resource==="recruitment.part_a"&&d.action===action)])));
  }catch(error){return res.status(error instanceof RecruitmentWriteError?error.status:500)
    .json({message:"Part A access could not be checked. Reload or ask your administrator to check your access."});}
}
