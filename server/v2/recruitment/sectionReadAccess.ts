import type { Request,Response } from "express";
import { sql } from "drizzle-orm";
import { getDb } from "../db";
import { authorizeAttachmentSubject,AttachmentAccessError } from "../shared/attachmentAccess";
import { candidateSectionPermissions } from "./sectionPermissions";
import { sectionAggregate,sectionHistoryList } from "./sectionHistory";
import { withScreeningTransaction } from "./screeningDb";

export function screeningAccessHandler(includeContent=false) {
  return async(req:Request,res:Response)=>{
    try {
      const candidate=req.params.recCanUuid;
      await authorizeAttachmentSubject(req,"Recruitment",candidate,"candidate");
      const base=getDb();
      return await base.transaction(async(tx:any)=>{
        const row=(await tx.execute(sql`SELECT status FROM recruitment_candidates_v2
          WHERE rec_can_uuid=${candidate} AND NOT is_deleted FOR SHARE`)).rows[0];
        if(!row)return res.status(404).json({message:"This candidate is not available."});
        const rights=await candidateSectionPermissions(tx,req,candidate,row.status);
        const sections:Record<string,unknown>={};
        if(includeContent)await withScreeningTransaction(base,tx,async()=>{
          for(let n=1;n<=8;n++)if(rights[n-1].view)
            sections[n]={...await sectionAggregate(n,candidate),history:await sectionHistoryList(n,candidate)};
        });
        res.setHeader("Cache-Control","no-store");
        return res.json({rights,...(includeContent?{sections}:{})});
      });
    }catch(error){
      return res.status(error instanceof AttachmentAccessError?error.status:500).json({
        message:error instanceof AttachmentAccessError?"You do not have permission to view this candidate.":"Screening access could not be checked. Retry before continuing.",
      });
    }
  };
}
