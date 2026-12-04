import {AsyncLocalStorage} from "node:async_hooks";
import type {RequestHandler} from "express";
import {getTableColumns,sql,type SQL} from "drizzle-orm";
import {PERSONAL_CORE_FIELDS,PERSONAL_DETAIL_FIELDS,PERSONAL_LEGACY_FIELDS,
  type PersonalAction} from "../../../shared/crew-personal-permissions";
import {requestPersonalPermissions} from "./personalPermissions";

type State=Awaited<ReturnType<typeof requestPersonalPermissions>>;
const scope=new AsyncLocalStorage<State>();
export const withPersonalReadState=<T>(state:State,fn:()=>T):T=>scope.run(state,fn);
// No request scope means an internal job, never an authenticated public default.
export const personalVisible=()=>scope.getStore()?.effective.view??true;
export const personalActionAllowed=(action:PersonalAction)=>scope.getStore()?.effective[action]??true;
export const personalReadState=()=>personalVisible()?"Allowed":"Restricted";
export const personalReadCondition=():SQL=>personalVisible()?sql`true`:sql`false`;
export const personalText=(value:any)=>personalVisible()?value:sql`'Restricted'`;

/** Choose columns before PostgreSQL executes; no materialise-then-redact pass. */
export function personalColumns<T extends Parameters<typeof getTableColumns>[0]>(
  table:T,fields:ReadonlySet<string>=PERSONAL_CORE_FIELDS,
) {
  const columns=getTableColumns(table);
  if(personalVisible())return columns;
  return Object.fromEntries(Object.entries(columns).map(([key,column])=>
    [key,fields.has(key)?sql`'Restricted'`.as(column.name):column])) as typeof columns;
}
export const personalDetailColumns=<T extends Parameters<typeof getTableColumns>[0]>(table:T)=>
  personalColumns(table,PERSONAL_DETAIL_FIELDS);
export function personalLegacyColumns<T extends Parameters<typeof getTableColumns>[0]>(table:T,existing?:any) {
  const columns=existing??getTableColumns(table);
  if(personalVisible())return columns;
  const raw=getTableColumns(table);
  return {...columns,...Object.fromEntries(Object.entries(raw).filter(([key])=>PERSONAL_LEGACY_FIELDS.has(key))
    .map(([key,column])=>[key,sql`'Restricted'`.as(column.name)]))} as typeof columns;
}

export const personalReadScope:RequestHandler=async(req,res,next)=>{
  if(!req.path.startsWith("/api/"))return next();
  try {
    const state=await requestPersonalPermissions(req);
    res.set("Cache-Control","private, no-store");
    res.set("X-Crew-Personal",state.effective.view?"Allowed":"Restricted");
    scope.run(state,next);
  } catch(error) {
    console.error("[PersonalPermissions] Unable to establish Part B access",error);
    res.status(503).json({error:"Restricted",message:"Part B access could not be verified."});
  }
};
