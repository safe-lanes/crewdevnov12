import type { Request, Response } from "express";
import { sql } from "drizzle-orm";
import { getScreeningDb as getDb } from "./screeningDb";
import { appendSectionSubmission } from "./sectionHistory";

export const sectionAnswerKeys: Record<string, string[]> = {
  b1: ["ageMeetsCriteria","rankMeetsCriteria","certificatesValid","shortlisted"],
  b2: ["referencesCompleted","employerFeedback"],
  b3: ["checksCompleted","results"],
  b4: ["certificatesAuthenticated","results"],
  b5: ["testsCompleted"],
  b6: ["interviewCompleted"],
  b7: [],
  b8: ["shortlisted","selectedApproverUuids"],
};
export class SubmissionStampError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Allow answers, never echoes of protected read-model/audit fields. */
export function submissionAnswers(section: string, body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new SubmissionStampError(400,"The section could not be saved. Reload the form and try again.");
  const input = body as Record<string, unknown>;
  const allowed = sectionAnswerKeys[section];
  if (!allowed || Object.keys(input).some(key => key !== "submitSection" && !allowed.includes(key)))
    throw new SubmissionStampError(400,"Submission identity and dates are recorded by the server. Reload the form and try again.");
  if ("submitSection" in input && typeof input.submitSection !== "boolean")
    throw new SubmissionStampError(400,"The submission request is invalid. Reload the form and try again.");
  const answers: Record<string, unknown> = {};
  for (const key of allowed) {
    if (!(key in input)) continue;
    const value = input[key];
    const valid = key === "selectedApproverUuids"
      ? Array.isArray(value) && value.every(item => typeof item === "string")
      : value === null || typeof value === "string";
    if (!valid) throw new SubmissionStampError(400,"A section answer is invalid. Check the form and try again.");
    answers[key] = value;
  }
  return { answers, submit: input.submitSection === true };
}

export async function submissionActor(req: Request, required: boolean) {
  const id = req.user?.id;
  if (!Number.isInteger(id)) {
    if (!required) return null; // Ordinary saves never invent an audit identity.
    throw new SubmissionStampError(401,"Your sign-in could not be verified. Sign in again before submitting.");
  }
  const db = getDb();
  const rows = (await db.execute(sql`SELECT u.*,
    (SELECT count(*) FROM master_users d WHERE lower(btrim(d.user_uuid))=lower(btrim(u.user_uuid))) AS uuid_count
    FROM master_users u WHERE u.id=${id}`)).rows;
  const user = rows[0];
  const uuid = user?.user_uuid?.trim();
  const valid = rows.length === 1 && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uuid ?? "")
    && Number(user.uuid_count) === 1
    && String(user.user_type ?? "").trim().toLowerCase() === String(req.user?.userType ?? "").trim().toLowerCase();
  if (!valid) {
    if (!required) return null;
    throw new SubmissionStampError(403,"Your submission identity could not be verified. Ask your administrator to check your user record.");
  }
  return {
    uuid,
    name: [user.fullname?.trim(),user.display_name?.trim(),
      [user.firstname,user.lastname].filter(Boolean).join(" ").trim()].find(Boolean) || "Name not recorded",
    designation: user.designation?.trim() || "designation not recorded",
  };
}

/** Same upsert/request fan-out; only an explicit section Submit captures a stamp. */
export async function saveScreeningSection(req: Request, res: Response, section: string,
  service: { upsert: (candidate: string, data: any, actor?: string) => Promise<any> }) {
  try {
    const { answers, submit } = submissionAnswers(section,req.body);
    const actor = await submissionActor(req,submit);
    const stamp = submit ? {
      submittedByUuid: actor!.uuid, submittedByName: actor!.name,
      submittedByDesignation: actor!.designation, submittedAt: new Date(),
    } : {};
    const result = await service.upsert(req.params.recCanUuid,{...answers,...stamp},actor?.uuid);
    if (submit) await appendSectionSubmission(Number(section.slice(1)), result[`${section}Uuid`], req.params.recCanUuid, actor!, stamp.submittedAt!);
    res.json(result);
  } catch (error) {
    if (error instanceof SubmissionStampError) {
      res.status(error.status).json({message:error.message});
      return;
    }
    console.error(`Unable to save Recruitment ${section}`,error);
    res.status(500).json({message:"The section could not be saved. Try again, or contact your administrator if the problem continues."});
  }
}
