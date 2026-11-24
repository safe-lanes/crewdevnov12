import {sql} from "drizzle-orm";
import {remainingWrite,firstWriteRow,writeIdentifier as ident,unavailable,type WritePolicy} from "./remainingWriteAccess";
import type {Request,Response} from "express";
import type {SectionAction} from "../../../shared/recruitment-section-permissions";
import {unchangedWrite} from "./unchangedWrite";
import {candidateService} from "./services/candidateService";

type Target={table:string;key?:string;param?:string;parent?:{table:string;key:string;param?:string};
  upsert?:boolean;list?:"children"|"vessel-types"};
const rows=async(tx:any,q:any)=>(await tx.execute(q)).rows;
const snake=(s:string)=>s.replace(/[A-Z]/g,c=>`_${c.toLowerCase()}`);
const ownedKeys=["recCanUuid","rec_can_uuid","candidateUuid","candidateId","id","isDeleted","is_deleted",
  "createdByUuid","createdAt","updatedAt","updatedByUuid","isSync"];
export function checkWriteOwnership(body:any,expected:Record<string,unknown>){
  if(!body||typeof body!=="object")return;
  for(const key of ownedKeys){
    if(!(key in body))continue;
    if(!(key in expected)||String(body[key])!==String(expected[key]))unavailable();
    delete body[key];
  }
  for(const [key,value] of Object.entries(expected)){
    if(!(key in body))continue;
    if(String(body[key])!==String(value))unavailable();
    delete body[key];
  }
}
export function changedBusinessFields(before:any,after:any){
  return Object.entries(after??{}).some(([key,value])=>!["auditUserUuid","submitSection"].includes(key)&&
    snake(key) in before&&JSON.stringify(before[snake(key)]===""?null:before[snake(key)]??null)!==JSON.stringify(value===""?null:value??null));
}
export function partAWritePolicy(target:Target,handleUnchanged=true):WritePolicy{
  return async(tx,req)=>{
    const value=target.param?req.params[target.param]:undefined;
    if(target.key==="id"&&!/^[1-9]\d*$/.test(value??""))unavailable();
    let initial:any,parent:any;
    if(target.param){
      initial=await firstWriteRow(tx,sql`SELECT * FROM ${ident(target.table)}
        WHERE ${ident(target.key??"id")}=${target.key==="id"?Number(value):value} AND NOT coalesce(is_deleted,false)`);
      if(!initial)unavailable();
    }
    if(target.parent){
      const parentValue=target.parent.param?req.params[target.parent.param]:initial?.[target.parent.key];
      parent=await firstWriteRow(tx,sql`SELECT * FROM ${ident(target.parent.table)}
        WHERE ${ident(target.parent.key)}=${parentValue} AND NOT coalesce(is_deleted,false)`);
      if(!parent)unavailable();
    }
    const candidate=parent?.rec_can_uuid??initial?.rec_can_uuid??req.params.recCanUuid;
    if(req.params.recCanUuid&&req.params.recCanUuid!==candidate)unavailable();
    return {candidate,check:async(context)=>{
      // Repeat the path lookup under the candidate lock, then lock its exact child.
      if(parent){
        const locked=await firstWriteRow(tx,sql`SELECT * FROM ${ident(target.parent!.table)}
          WHERE ${ident(target.parent!.key)}=${parent[target.parent!.key]}
            AND rec_can_uuid=${candidate} AND NOT coalesce(is_deleted,false) FOR UPDATE`);
        if(!locked)unavailable();
      }
      if(initial){
        const locked=await firstWriteRow(tx,sql`SELECT * FROM ${ident(target.table)}
          WHERE ${ident(target.key??"id")}=${initial[target.key??"id"]}
            AND ${ident(target.parent?target.parent.key:"rec_can_uuid")}=${target.parent?parent[target.parent.key]:candidate}
            AND NOT coalesce(is_deleted,false) FOR UPDATE`);
        if(!locked)unavailable();
        initial=locked;
      }
      if(!initial&&target.upsert)initial=await firstWriteRow(tx,sql`SELECT * FROM ${ident(target.table)}
        WHERE rec_can_uuid=${candidate} AND NOT coalesce(is_deleted,false) FOR UPDATE`);
      const body=req.body;
      if(!Array.isArray(body)){
        const expected:any={recCanUuid:candidate,rec_can_uuid:candidate,candidateUuid:candidate};
        if(initial)expected.id=initial.id;
        for(const [column,v] of Object.entries(initial??{})){
          if(column.endsWith("_uuid")&&(column==="rec_can_uuid"||column===target.key||
            !["created_by_uuid","updated_by_uuid","uploaded_by_uuid"].includes(column)&&
            ["approval_uuid","suit_uuid","decision_uuid","cpd_uuid","addr_uuid","fam_uuid","nok_uuid","doc_uuid","visa_uuid","edu_uuid","lic_uuid","train_uuid","sea_uuid","info_uuid","att_uuid","child_uuid","cvta_uuid"].includes(column))){
            expected[column]=v;expected[column.replace(/_([a-z])/g,(_m,c)=>c.toUpperCase())]=v;
          }
        }
        if(target.parent){
          expected[target.parent.key]=parent[target.parent.key];
          expected[target.parent.key.replace(/_([a-z])/g,(_m,c)=>c.toUpperCase())]=parent[target.parent.key];
        }
        checkWriteOwnership(body,expected);
        // These legacy upsert services seed a fresh UUID before spreading data.
        // Pin the checked existing parent identity so an authorized update cannot
        // detach children or invalidate a subsequent child-ID authorization.
        const rootKey:Record<string,string>={cand_personal_details:"cpdUuid",cand_addresses:"addrUuid",
          cand_family_info:"famUuid",cand_next_of_kin:"nokUuid",cand_suitability:"suitUuid",cand_recruitment_decision:"decisionUuid"};
        const key=rootKey[target.table];
        if(target.upsert&&initial&&key)body[key]=initial[snake(key)];
      }
      let actions:SectionAction[],unchanged:any=initial;
      const aliasesResolved=await candidateService.normalizeWriteAliases(body,target.table,tx);
      if(target.list){
        const existing=await rows(tx,sql`SELECT * FROM ${ident(target.table)} WHERE rec_can_uuid=${candidate}
          AND NOT coalesce(is_deleted,false) ORDER BY ${ident(target.list==="children"?"sort_order":"id")} FOR UPDATE`);
        if(!Array.isArray(body)){await context.require(["edit"],true);return;}
        actions=[];
        unchanged=existing;
        if(target.list==="children"){
          const kept=new Set();
          for(const [index,child] of body.entries()){
            if(!child.firstName?.trim())continue;
            const old=existing.find((r:any)=>r.child_uuid===child.childUuid);
            if(child.childUuid&&!old)unavailable();
            checkWriteOwnership(child,{recCanUuid:candidate,rec_can_uuid:candidate,...(old?{id:old.id,child_uuid:old.child_uuid}:{})});
            if(old){kept.add(old.child_uuid);if(changedBusinessFields(old,{...child,sortOrder:index}))actions.push("edit");}
            else actions.push("create");
          }
          if(existing.some((r:any)=>!kept.has(r.child_uuid)))actions.push("delete");
        }else{
          const incoming:string[]=[];
          for(const item of body){
            const value=typeof item==="string"?item:item.vesselTypeUuid||item.vesselType;
            const master=await firstWriteRow(tx,sql`SELECT vt_uuid FROM master_vessel_types
              WHERE vt_uuid=${value} OR vessel_type=${value} LIMIT 1`);
            // Leave validation wording to the existing controller; no effect is allowed first.
            if(!master){await context.require(["create"],true);return;}
            incoming.push(master.vt_uuid);
          }
          if(incoming.some(v=>!existing.some((r:any)=>r.vessel_type_uuid===v)))actions.push("create");
          if(existing.some((r:any)=>!incoming.includes(r.vessel_type_uuid)))actions.push("delete");
        }
      }else actions=handleUnchanged&&aliasesResolved&&initial&&["PUT","PATCH"].includes(req.method)&&!changedBusinessFields(initial,body)?[]:
        [req.method==="DELETE"?"delete":req.method==="POST"?"create":target.upsert&&!initial?"create":"edit"];
      if(!actions.length){await unchangedWrite(context,unchanged,true);return;}
      await context.require(actions,true);
    }};
  };
}
export function partAWrite(target:Target,handler:(req:Request,res:Response)=>Promise<any>){
  return remainingWrite(partAWritePolicy(target),handler);
}
