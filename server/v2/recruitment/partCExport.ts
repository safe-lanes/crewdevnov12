import type { Request, Response } from "express";
import { sql } from "drizzle-orm";
import { getDb } from "../db";
import { authorizeAttachmentSubject, AttachmentAccessError } from "../shared/attachmentAccess";
import { partCRights } from "./partCAccess";
import { withRemainingWriteDb } from "./remainingWriteDb";
import { RecruitmentWriteError } from "./remainingWriteAccess";
import { approvalsService, suitabilityService, recruitmentDecisionService } from "./services/approvalsService";

/** Fresh, section-filtered PDF input. Never load the content of a denied section. */
export async function partCExport(req: Request, res: Response) {
  try {
    const candidateUuid = req.params.recCanUuid;
    await authorizeAttachmentSubject(req, "Recruitment", candidateUuid, "candidate");
    const base = getDb();
    await base.transaction(async (tx: any) => {
      const candidate = (await tx.execute(sql`SELECT status FROM recruitment_candidates_v2
        WHERE rec_can_uuid=${candidateUuid} AND NOT coalesce(is_deleted,false) FOR SHARE`)).rows[0];
      if (!candidate) throw new AttachmentAccessError(404);
      const { rights } = await partCRights(tx, req, candidate);
      const sections: Record<string, unknown> = {};
      await withRemainingWriteDb({ base, tx, active: true, commit: [], rollback: [] }, async () => {
        if (rights[0].view) sections[1] = await approvalsService.getApprovals(candidateUuid);
        if (rights[1].view) sections[2] = await suitabilityService.getSuitabilityWithRelations(candidateUuid) ?? null;
        if (rights[2].view) sections[3] = await recruitmentDecisionService.getDecisionWithRelations(candidateUuid) ?? null;
      });
      res.setHeader("Cache-Control", "private, no-store");
      res.json({ rights, sections });
    });
  } catch (error) {
    if (!res.headersSent) res.status(error instanceof AttachmentAccessError ? error.status
      : error instanceof RecruitmentWriteError ? error.status : 500)
      .json({ message: "Part C export is unavailable or your access has changed. Reload before exporting." });
  }
}
