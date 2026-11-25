import {recruitmentTab} from "../../../shared/recruitment-screening-access.mjs";
import {RecruitmentWriteError,unavailable,requireRecruitmentTab,type WritePolicy} from "./remainingWriteAccess";
import {changedBusinessFields} from "./partAWritePolicy";
import {unchangedWrite} from "./unchangedWrite";
import {candidateService} from "./services/candidateService";
import {requirePartC} from "./partCAccess";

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
    const body=req.body??{};
    const hasParticulars=!remove&&Object.keys(body).some(key=>!["status","auditUserUuid"].includes(key));
    if(remove){await context.require(["delete"]);return;}
    for(const key of ["recCanUuid","id","isDeleted","createdAt","createdByUuid","updatedByUuid","isSync"])
      if(key in body)unavailable();
    const aliasesResolved=await candidateService.normalizeWriteAliases(body,"recruitment_candidates_v2",context.tx);
    const particulars=hasParticulars&&(!aliasesResolved||changedBusinessFields(context.candidate,
      Object.fromEntries(Object.entries(body).filter(([key])=>!["status","auditUserUuid"].includes(key)))));
    if(aliasesResolved&&!changedBusinessFields(context.candidate,body)){await unchangedWrite(context,context.candidate,hasParticulars);return;}
    await context.require(["edit"],particulars);
    if(Object.hasOwn(body,"status")){
      const destination=recruitmentTab(body.status);
      if(!destination)throw new RecruitmentWriteError(403,"The requested candidate status has no Recruitment tab. Ask your administrator to review it.");
      if(["Recruited","Waitlist","Rejected"].includes(destination))
        await requirePartC(context.tx,context.req,context.candidate,3,["edit"]);
      await requireRecruitmentTab(context.tx,req,destination,["edit"]);
    }
  },
});
