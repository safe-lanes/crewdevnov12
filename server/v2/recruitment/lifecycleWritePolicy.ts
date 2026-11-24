import {recruitmentTab} from "../../../shared/recruitment-screening-access.mjs";
import {RecruitmentWriteError,unavailable,requireRecruitmentTab,type WritePolicy} from "./remainingWriteAccess";

export const createCandidatePolicy:WritePolicy=async(_tx,req)=>({check:async({tx})=>{
  await requireRecruitmentTab(tx,req,"In Progress",["create"]);
  const destination=recruitmentTab(req.body?.status??"Draft");
  if(!destination)throw new RecruitmentWriteError(403,"The requested candidate status has no Recruitment tab. Ask your administrator to review it.");
  if(destination!=="In Progress")await requireRecruitmentTab(tx,req,destination,["create"]);
}});
export const importCandidatePolicy:WritePolicy=async()=>({check:async({tx,req})=>{
  await requireRecruitmentTab(tx,req,"In Progress",["create"]);
}});
export const changeCandidatePolicy=(remove=false):WritePolicy=>async(_tx,req)=>({
  candidate:req.params.recCanUuid,check:async(context)=>{
    await context.require([remove?"delete":"edit"],!remove);
    if(remove)return;
    const body=req.body??{};
    for(const key of ["recCanUuid","id","isDeleted","createdAt","createdByUuid","updatedByUuid","isSync"])
      if(key in body)unavailable();
    if(Object.hasOwn(body,"status")){
      const destination=recruitmentTab(body.status);
      if(!destination)throw new RecruitmentWriteError(403,"The requested candidate status has no Recruitment tab. Ask your administrator to review it.");
      await requireRecruitmentTab(context.tx,req,destination,["edit"]);
    }
  },
});
