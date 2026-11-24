import type {Request,Response} from "express";
import {remainingWrite,type WritePolicy} from "./remainingWriteAccess";
const policy:WritePolicy=async(_tx,req)=>({candidate:req.params.recCanUuid,check:async context=>{
  await context.require(["edit"]);
}});
export function complianceWrite(handler:(req:Request,res:Response)=>Promise<any>){
  return remainingWrite(policy,async(req,res)=>{
    await handler(req,res);
    // The external request was authorized before invocation. Keep the candidate
    // locked and re-read authority before committing its stored outcome/remark.
    await res.locals.recruitmentWriteContext.require(["edit"]);
  });
}
