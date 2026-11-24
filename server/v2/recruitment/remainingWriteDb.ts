import {AsyncLocalStorage} from "node:async_hooks";
import {getDb as tenantDb} from "../db";

type Scope={base:any;tx:any;active:boolean;commit:Array<()=>Promise<void>>;rollback:Array<()=>Promise<void>>};
const scope=new AsyncLocalStorage<Scope>();
/** Restricted to the remaining-write controller/service/repository chain. */
export function getRecruitmentWriteDb(){
  const base=tenantDb(),current=scope.getStore();
  if(!current)return base;
  if(!current.active||current.base!==base)throw Error("Recruitment write transaction is no longer valid.");
  return current.tx;
}
export async function withRemainingWriteDb<T>(current:Scope,work:()=>Promise<T>){
  try{return await scope.run(current,work);}finally{current.active=false;}
}
export function remainingWriteScope(){return scope.getStore();}
export function afterRecruitmentRollback(work:()=>Promise<void>){
  const current=scope.getStore();
  if(!current?.active)throw Error("A Recruitment upload requires an authorized transaction.");
  current.rollback.push(work);
}
export async function afterRecruitmentCommit(work:()=>Promise<void>){
  const current=scope.getStore();
  if(!current){await work();return;}
  if(!current.active)throw Error("Recruitment write transaction has ended.");
  current.commit.push(work);
}
