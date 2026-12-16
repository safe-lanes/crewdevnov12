import type { Request, Response } from "express";
import { ZodError } from "zod";
import { submitCrewChangeSchema } from "../../../../shared/v2/crew-app/types";
import { extractToken } from "../../../middleware/authMiddleware";
import { loadCrewLists, toCrewForms } from "../../crew-app-review/crewLists";
import { crewSubmissionService } from "../../crew-app-review/crewSubmissionService";
import { CrewMobileError, SubmissionFieldsError } from "../errors";
import { resolveCrewEmpNo } from "../services/crewIdentityService";
import { crewMobileService } from "../services/crewMobileService";

type CrewHandler = (empNo: string, req: Request, res: Response) => Promise<void>;

function sendError(res: Response, error: unknown): void {
  if (error instanceof CrewMobileError) {
    const fields = error instanceof SubmissionFieldsError ? { fields: error.fields } : {};
    res.status(error.status).json({ error: error.code, message: error.message, ...fields });
    return;
  }
  if (error instanceof ZodError) {
    res.status(400).json({ error: "invalid_request", message: "The app sent something the server does not understand. Please update the app." });
    return;
  }
  console.error("[crew-mobile]", error);
  res.status(500).json({ error: "internal_error", message: "Something went wrong. Please try again." });
}

/** Runs a handler for the crew member who is logged in. No crew id is accepted: it comes from the login. */
const asCrew = (handler: CrewHandler) =>
  async (req: Request, res: Response): Promise<void> => {
    try {
      const token = extractToken(req);
      if (!token) throw new CrewMobileError(401, "unauthorized", "Please log in again.");
      const empNo = await resolveCrewEmpNo(token);
      res.set("Cache-Control", "no-store");
      await handler(empNo, req, res);
    } catch (error) {
      sendError(res, error);
    }
  };

export const crewMobileController = {
  getMe: asCrew(async (empNo, _req, res) => {
    res.json({ data: await crewMobileService.getProfile(empNo) });
  }),

  /** Form definitions and master lists for the edit screens. */
  getForms: asCrew(async (_empNo, _req, res) => {
    res.json({ data: toCrewForms(await loadCrewLists()) });
  }),

  submitChange: asCrew(async (empNo, req, res) => {
    const input = submitCrewChangeSchema.parse(req.body);
    const data = await crewSubmissionService.submit(empNo, input);
    res.status(201).json({ data });
  }),

  withdrawChange: asCrew(async (empNo, req, res) => {
    await crewSubmissionService.withdraw(empNo, req.params.pendingUuid);
    res.json({ data: { withdrawn: true } });
  }),
};
