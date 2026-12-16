import type { Request, Response } from "express";
import { eq } from "drizzle-orm";
import { ZodError } from "zod";
import { masterUsers } from "../../../shared/schema";
import { approveSubmissionSchema, listSubmissionsQuerySchema, rejectSubmissionSchema } from "../../../shared/v2/crew-app/types";
import { CrewMobileError } from "../crew-mobile/errors";
import { getDb } from "../db";
import { serveAttachmentFromFilePath } from "../shared/serveAttachmentHelper";
import { crewSubmissionService } from "./crewSubmissionService";
import type { Reviewer } from "./pendingChangesRepository";

function sendError(res: Response, error: unknown): void {
  if (error instanceof CrewMobileError) {
    res.status(error.status).json({ error: error.code, message: error.message });
    return;
  }
  if (error instanceof ZodError) {
    res.status(400).json({ error: "invalid_request", message: error.issues[0]?.message ?? "Invalid request." });
    return;
  }
  console.error("[crew-app-review]", error);
  res.status(500).json({ error: "internal_error", message: "Something went wrong. Please try again." });
}

async function reviewerOf(req: Request): Promise<Reviewer> {
  const [user] = req.user
    ? await getDb().select().from(masterUsers).where(eq(masterUsers.id, req.user.id)).limit(1)
    : [];
  if (!user) throw new CrewMobileError(403, "unknown_user", "Your user was not found.");
  const name = user.fullname || user.displayName || [user.firstname, user.lastname].filter(Boolean).join(" ");
  return { uuid: user.userUuid ?? String(user.id), name: name || null };
}

export const crewAppReviewController = {
  async list(req: Request, res: Response): Promise<void> {
    try {
      const query = listSubmissionsQuerySchema.parse(req.query);
      res.set("Cache-Control", "no-store").json(await crewSubmissionService.listForOffice(query));
    } catch (error) {
      sendError(res, error);
    }
  },

  async approve(req: Request, res: Response): Promise<void> {
    try {
      const { overwriteOfficeChanges } = approveSubmissionSchema.parse(req.body ?? {});
      const reviewer = await reviewerOf(req);
      res.json({ data: await crewSubmissionService.approve(req.params.pendingUuid, reviewer, overwriteOfficeChanges) });
    } catch (error) {
      sendError(res, error);
    }
  },

  async reject(req: Request, res: Response): Promise<void> {
    try {
      const { reason } = rejectSubmissionSchema.parse(req.body);
      await crewSubmissionService.reject(req.params.pendingUuid, await reviewerOf(req), reason);
      res.status(204).end();
    } catch (error) {
      sendError(res, error);
    }
  },

  async file(req: Request, res: Response): Promise<void> {
    try {
      const file = await crewSubmissionService.getFile(req.params.pendingUuid, req.params.fileUuid);
      await serveAttachmentFromFilePath(res, { ...file, fileData: null });
    } catch (error) {
      sendError(res, error);
    }
  },
};
