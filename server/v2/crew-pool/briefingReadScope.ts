import {AsyncLocalStorage} from "node:async_hooks";
import type {Request,RequestHandler} from "express";
import {sql} from "drizzle-orm";
import {requestBriefingPermissions} from "./briefingPermissions";
import type {BriefingAction} from "../../../shared/crew-briefing-permissions";

type State=Awaited<ReturnType<typeof requestBriefingPermissions>>;
const scope=new AsyncLocalStorage<State>();
export const withBriefingReadState=<T>(state:State,fn:()=>T):T=>scope.run(state,fn);
export const currentBriefingAccess=()=>scope.getStore();
export const briefingVisible=()=>scope.getStore()?.effective.view??true;
export const briefingReadCondition=()=>briefingVisible()?sql`true`:sql`false`;
export const briefingReadState=()=>briefingVisible()?"Allowed":"Restricted";
export function briefingActionAllowed(action:BriefingAction) {
  return scope.getStore()?.effective[action]??true;
}
export function isBriefingWrite(req:Request) {
  const path=req.originalUrl||req.path;
  return /\/api\/v2\/(?:briefings|debriefings)(?:\/|$)/.test(path)||
    /\/crew\/[^/]+\/(?:briefings|debriefings)(?:\/|$)/.test(path);
}
/** Rejection occurs before a content query; profile projections add SQL false. */
export const briefingReadScope:RequestHandler=async(req,res,next)=>{
  const path=req.path;
  if(!/^\/api\/(?:v2\/(?:crew-pool|briefings|debriefings)(?:\/|$)|crew-members(?:\/|$))/.test(path))return next();
  try {
    const state=await requestBriefingPermissions(req);
    res.set("Cache-Control","private, no-store");
    res.set("X-Crew-Briefing",state.effective.view?"Allowed":"Restricted");
    const read=["GET","HEAD"].includes(req.method);
    const content=/^\/api\/v2\/(?:briefings|debriefings)(?:\/|$)/.test(path)||
      /^\/api\/v2\/crew-pool\/(?:crew\/[^/]+\/(?:briefings|debriefings)(?:\/|$)|(?:briefing|debriefing)-attachments\/|company-forms(?:\/|$))/.test(path);
    if(content&&(read||path.includes("/company-forms"))&&!state.effective.view) {
      res.status(403).json({error:"Restricted",message:"Restricted",briefingAccess:"Restricted"});return;
    }
    scope.run(state,next);
  } catch(error) {
    console.error("[BriefingPermissions] Unable to establish Part G access",error);
    res.status(503).json({error:"Restricted",message:"Part G access could not be verified."});
  }
};
