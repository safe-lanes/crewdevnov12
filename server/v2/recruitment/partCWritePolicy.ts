import type {Request,Response} from "express";
import {sql} from "drizzle-orm";
import {remainingWrite,firstWriteRow,writeIdentifier as ident,unavailable,type WritePolicy,type WriteContext} from "./remainingWriteAccess";
import {partAWritePolicy,changedBusinessFields} from "./partAWritePolicy";
import type {SectionAction} from "../../../shared/recruitment-section-permissions";
import {unchangedWrite} from "./unchangedWrite";
import {requirePartC} from "./partCAccess";

type Kind="approval"|"suitability"|"decision"|"vessel-type"|"fleet-group"|"assigned-group";
const configs={
  approval:{table:"cand_approvals"},
  suitability:{table:"cand_suitability",upsert:true},
  decision:{table:"cand_recruitment_decision",upsert:true},
  "vessel-type":{table:"cand_suitability_vessel_types",parent:{table:"cand_suitability",key:"suit_uuid",param:"suitUuid"}},
  "fleet-group":{table:"cand_suitability_fleet_groups",parent:{table:"cand_suitability",key:"suit_uuid",param:"suitUuid"}},
  "assigned-group":{table:"cand_assigned_groups",parent:{table:"cand_recruitment_decision",key:"decision_uuid",param:"decisionUuid"}},
};
const decisionFields=["approvalDate","status","approvalResult","comments"];
export function partCWritePolicy(kind:Kind):WritePolicy{
  return async(tx,req)=>{
    const config=configs[kind];
    const target=await partAWritePolicy({...config,...(req.params.id?{key:"id",param:"id"}:{})},false)(tx,req);
    return {...target,check:async(context)=>{
      const section=kind==="approval"?1:["suitability","vessel-type","fleet-group"].includes(kind)?2:3;
      const inheritedRequire=context.require;
      context={...context,require:async(actions)=>{
        await inheritedRequire(actions);
        await requirePartC(context.tx,context.req,context.candidate,section,actions);
      }};
      const actions:SectionAction[]=[];
      // Reuse exact parent/liveness/ownership checks, not Part A narrowing.
      // Do not treat the helper's no-op response as this policy's authorization:
      // C1 decisions and C2/C3 relation differences are classified below.
      await target.check({...context,require:async required=>{actions.push(...required);}});
      const before=kind==="approval"&&req.method==="POST"?null:req.params.id?await firstWriteRow(tx,sql`SELECT * FROM ${ident(config.table)} WHERE id=${Number(req.params.id)}`):
        !("parent" in config)?await firstWriteRow(tx,sql`SELECT * FROM ${ident(config.table)}
          WHERE rec_can_uuid=${context.candidate.rec_can_uuid} AND NOT coalesce(is_deleted,false)`):null;
      const body=req.body??{};
      if(kind==="approval"){
        if(req.method==="DELETE"){await context.require(["delete"]);return;}
        const deciding=decisionFields.some(key=>Object.prototype.hasOwnProperty.call(body,key)&&
          JSON.stringify(body[key]??null)!==JSON.stringify(before?.[key.replace(/[A-Z]/g,c=>`_${c.toLowerCase()}`)]??null));
        if(deciding)requireOfficeDecision(context);
        const managing=!before||["approverUuid","sortOrder"].some(key=>Object.prototype.hasOwnProperty.call(body,key)&&
          JSON.stringify(body[key]??null)!==JSON.stringify(before[key.replace(/[A-Z]/g,c=>`_${c.toLowerCase()}`)]??null));
        if(managing)await context.require([before?"edit":"create"]);
        if(!deciding&&!managing)await unchangedWrite(context,before);
        // A decision-only update deliberately has no tab Edit requirement.
        return;
      }
      if(kind==="suitability"||kind==="decision"){
        const actual:SectionAction[]=[];
        if(!before)actual.push("create");
        else if(changedBusinessFields(before,body))actual.push("edit");
        const relations=kind==="suitability"?[
          ["vesselTypes","cand_suitability_vessel_types","suit_uuid","vessel_type_uuid","vesselTypeUuid"],
          ["fleetGroups","cand_suitability_fleet_groups","suit_uuid","fleet_group_uuid","fleetGroupUuid"],
        ]:[["assignedGroups","cand_assigned_groups","decision_uuid","group_uuid","groupUuid"]];
        for(const [field,table,parentKey,valueKey,inputKey] of relations){
          if(!Array.isArray(body[field]))continue;
          const existing=before?(await tx.execute(sql`SELECT * FROM ${ident(table)}
            WHERE ${ident(parentKey)}=${before[parentKey]} AND NOT coalesce(is_deleted,false)`)).rows:[];
          const incoming:string[]=[];
          const positions:number[]=[];
          for(const [index,item] of body[field].entries()){
            let value=item[inputKey];
            if(!value)continue;
            if(field==="vesselTypes"){
              const resolved=await firstWriteRow(tx,sql`SELECT vt_uuid AS value FROM master_vessel_types WHERE vt_uuid=${value} OR vessel_type=${value} LIMIT 1`);
              value=resolved?.value??value;
            }else if(field==="fleetGroups"){
              const resolved=await firstWriteRow(tx,sql`SELECT fg_uuid AS value FROM master_fleet_groups WHERE fg_uuid=${value} OR name=${value} LIMIT 1`);
              value=resolved?.value??value;
            }
            incoming.push(value);
            positions.push(index);
          }
          if(incoming.some(v=>!existing.some((r:any)=>r[valueKey]===v)))actual.push("create");
          if(existing.some((r:any)=>!incoming.includes(r[valueKey])))actual.push("delete");
          if(incoming.some((v,i)=>existing.some((r:any)=>r[valueKey]===v&&r.sort_order!==positions[i])))actual.push("edit");
        }
        if(!actual.length){await unchangedWrite(context,before);return;}
        await context.require(actual);
      }else await context.require(actions);
    }};
  };
}
function requireOfficeDecision(context:WriteContext){
  const normalize=(v:string)=>v.trim().toLowerCase();
  if(!["office","sail admin"].includes(normalize(context.role.roleType))||
    !["office","sail admin"].includes(normalize(context.role.masterUserType)))unavailable();
  // No picked-approver/name matching. The engine and its accepted named-admin
  // no-assignee fallback are untouched; this is the legacy C1 Office boundary.
}
export const partCWrite=(kind:Kind,handler:(req:Request,res:Response)=>Promise<any>)=>remainingWrite(partCWritePolicy(kind),handler);
