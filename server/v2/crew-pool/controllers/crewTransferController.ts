import { Request, Response } from "express";
import { crewTransferService } from "../services";
import {getDb} from "../../db";
import {sql} from "drizzle-orm";
import {requirePartC} from "../../recruitment/partCAccess";
import {RecruitmentWriteError} from "../../recruitment/remainingWriteAccess";
import { CrewWriteError, requireCrewAction } from "../middleware/writeAccess";
import {personalActionAllowed} from "../personalReadScope";
import { medicalWriteAllowed } from "../medicalWritePermissions";

export const crewTransferController = {
  async transferFromRecruitment(req: Request, res: Response) {
    try {
      const { recCanUuid, empNo, crewPool, availability, status, auditUserUuid } = req.body;

      if (!recCanUuid) {
        return res.status(400).json({ error: "recCanUuid is required" });
      }
      const db=getDb();
      const candidate=(await db.execute(sql`SELECT * FROM recruitment_candidates_v2
        WHERE rec_can_uuid=${recCanUuid} AND NOT coalesce(is_deleted,false)`)).rows[0];
      if(!candidate)throw new RecruitmentWriteError(403,"This candidate is unavailable.");
      await requirePartC(db,req,candidate,3,["view","edit"]);
      await requireCrewAction(req, "Crew Database", "create");
      if(!personalActionAllowed("create"))throw new CrewWriteError(403,"Restricted");

      const result = await crewTransferService.transferFromRecruitment(
        recCanUuid,
        { empNo, crewPool, availability, status, auditUserUuid },
        async menus => {
          for (const menu of menus) {
            await requireCrewAction(req, menu, "create");
            if (menu === "CP Medical" && !await medicalWriteAllowed(req, ["create"], ["fitness", "clinical"]))
              throw new CrewWriteError(403, "Restricted: a required Medical transfer action is denied.");
          }
        },
      );
      res.status(201).json({ success: true, data: result });
    } catch (error: any) {
      if(error instanceof CrewWriteError)return res.status(error.status).json({success:false,error:error.message});
      if(error instanceof RecruitmentWriteError)return res.status(error.status).json({success:false,error:error.message});
      if (error.message?.includes("not found")) {
        return res.status(404).json({ success: false, error: error.message });
      }
      if (error.message?.includes("already been transferred")) {
        return res.status(409).json({ success: false, error: error.message });
      }
      if (error.message?.includes("already exists")) {
        return res.status(409).json({ success: false, error: error.message });
      }
      if (error.message?.includes("status must be")) {
        return res.status(400).json({ success: false, error: error.message });
      }
      console.error("Error transferring from recruitment:", error);
      res.status(500).json({ success: false, error: "Failed to transfer from recruitment" });
    }
  },

  async checkDuplicate(req: Request, res: Response) {
    try {
      const { recCanUuid } = req.params;

      if (!recCanUuid) {
        return res.status(400).json({ error: "recCanUuid is required" });
      }

      const result = await crewTransferService.checkDuplicateTransfer(recCanUuid);
      res.json({ success: true, data: result });
    } catch (error: any) {
      console.error("Error checking duplicate transfer:", error);
      res.status(500).json({ success: false, error: "Failed to check duplicate transfer" });
    }
  },

  async validateTransfer(req: Request, res: Response) {
    try {
      const transferData = req.body;
      const validation = await crewTransferService.validateTransferData(
        transferData
      );
      res.json({ success: true, data: validation });
    } catch (error) {
      console.error("Error validating transfer:", error);
      res.status(500).json({ success: false, error: "Failed to validate transfer" });
    }
  },
};
