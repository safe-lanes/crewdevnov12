import { Router, type Request, type Response } from "express";
import { and, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getDb } from "../db";
import { resolveRequestRole } from "../auth/roleResolutionService";
import { resolveTrustedVesselScope } from "../company-forms/trustedPrincipalService";
import { requirePermission, type PermissionAction } from "../../middleware/requirePermission";
import { crewDoctorVisits, crewDoctorVisitsAttachments } from "../../../shared/v2/crew-pool/schema";
import { masterUsers, masterVessels } from "../../../shared/schema";
import { decodeStoredFile, serveAttachmentFromFilePath } from "../shared/serveAttachmentHelper";
import { AttachmentValidationError, validateAttachmentBuffer, sanitizeFileName } from "../shared/fileStorageService";
import { requestMedicalPermissions } from "../crew-pool/medicalPermissions";
import { currentMedicalAssignment as currentAssignment, medicalVisitInPeriod as inPeriod, readOnboardMedicalList } from "./onboardMedicalRead";

class MedicalError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "A valid date is required.");
const visitInput = z.object({
  visitDate: isoDate,
  port: z.string().max(500).default(""),
  doctorName: z.string().max(500).default(""),
  clinicHospital: z.string().max(500).default(""),
  reason: z.string().max(10000).default(""),
  doctorComments: z.string().max(20000).default(""),
  diagnosis: z.string().max(10000).default(""),
  treatment: z.string().max(10000).default(""),
  followUpDate: z.union([isoDate, z.literal("")]).default(""),
}).strict();
const attachmentInput = z.object({
  fileName: z.string().min(1).max(255),
  fileData: z.string().max(8 * 1024 * 1024),
}).strict();

async function principal(req: Request, action: PermissionAction) {
  const resolution = await resolveRequestRole(req);
  if (!resolution.ok) throw new MedicalError(403, "A verified user is required.");
  const role = resolution.role;
  const isVessel = [role.roleType, role.masterUserType].every(type => ["ship", "vessel"].includes(type.trim().toLowerCase()));
  const isOffice = [role.roleType, role.masterUserType].every(type => type.trim().toLowerCase() === "office");
  if (!isVessel && !(isOffice && action === "view"))
    throw new MedicalError(403, "Office users manage doctor visits through Crew Database.");
  if (isOffice && !(await requestMedicalPermissions(req)).doctorVisits.view)
    throw new MedicalError(403, "Restricted: F2 — Doctor visits View is required.");
  // Office vessel visibility follows the existing Vessel resource. It never
  // grants a medical read by itself, nor does a medical View grant open Vessel.
  const checks: Array<[string, PermissionAction]> = [
    ...new Set<PermissionAction>(["view", action]),
  ].map((required): [string, PermissionAction] => ["Onboard Medical", required]);
  if (isOffice) checks.push(["Vessel", "view"]);
  for (const [resource, required] of checks) {
    let allowed = false;
    const response = { status: () => response, json: () => response } as unknown as Response;
    await requirePermission(resource, required)(req, response, () => { allowed = true; });
    if (!allowed) throw new MedicalError(403, `${resource} ${required} permission is required.`);
  }
  if (isVessel) {
    const scope = await resolveTrustedVesselScope(role.masterUserId);
    if (!scope?.includes(req.params.vesselUuid)) throw new MedicalError(403, "This vessel is outside your scope.");
  } else {
    const [vessel] = await getDb().select({ uuid: masterVessels.vesselUuid }).from(masterVessels)
      .where(and(eq(masterVessels.vesselUuid, req.params.vesselUuid),
        eq(masterVessels.isActive, true), eq(masterVessels.isDeleted, false)));
    if (!vessel) throw new MedicalError(404, "Vessel not found.");
  }
  return role;
}

async function assignment(db: any, req: Request, lock: boolean) {
  const rows = (await db.execute(sql`SELECT a.assign_uuid,a.sign_on_date,a.vessel_uuid
    FROM crew_members_v2 c JOIN crew_assignments a ON a.crew_uuid=c.crew_uuid
    WHERE c.crew_uuid=${req.params.crewUuid} AND ${currentAssignment(req.params.vesselUuid)}
    ${lock ? sql`FOR UPDATE OF c,a` : sql``}`)).rows;
  if (rows.length !== 1) throw new MedicalError(404, "A unique current onboard assignment is required.");
  return rows[0] as { assign_uuid: string; sign_on_date: string; vessel_uuid: string };
}
async function visit(db: any, req: Request, write: boolean) {
  const parent = await assignment(db, req, write);
  const rows = (await db.execute(sql`SELECT v.visit_uuid,v.recording_origin,v.recorded_assignment_uuid,
      v.recorded_vessel_uuid,v.visit_date
    FROM crew_doctor_visits v JOIN crew_assignments a ON a.crew_uuid=v.crew_uuid
    WHERE v.visit_uuid=${req.params.visitUuid} AND v.crew_uuid=${req.params.crewUuid}
      AND a.assign_uuid=${parent.assign_uuid} AND ${inPeriod}
    ${write ? sql`FOR UPDATE OF v` : sql``}`)).rows;
  if (rows.length !== 1) throw new MedicalError(404, "Doctor visit not available in this assignment period.");
  if (write && (rows[0].recording_origin !== "onboard" ||
      rows[0].recorded_assignment_uuid !== parent.assign_uuid ||
      rows[0].recorded_vessel_uuid !== req.params.vesselUuid))
    throw new MedicalError(403, "Office and unverified legacy visits are read-only on board.");
  return parent;
}
function checkDate(value: string, signOn: string) {
  if (value < signOn || value > new Date().toISOString().slice(0, 10))
    throw new MedicalError(400, "Visit date must fall within the current onboard assignment, through today.");
}
function endpoint(run: (req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response) => {
    res.set("Cache-Control", "private, no-store");
    try { await run(req, res); } catch (error) {
      if (res.headersSent) return;
      const status = error instanceof MedicalError ? error.status :
        error instanceof z.ZodError || error instanceof AttachmentValidationError ? 400 : 500;
      if (status === 500) console.error("[OnboardMedical] request failed", error);
      res.status(status).json({ error: status === 500 ? "Onboard Medical request failed." :
        error instanceof z.ZodError ? error.issues.map(issue => issue.message).join(" ") : (error as Error).message });
    }
  };
}
export const onboardMedical = Router({ mergeParams: true });
onboardMedical.get("/", endpoint(async (req, res) => {
  await principal(req, "view");
  res.json(await readOnboardMedicalList(getDb(), req.params.vesselUuid));
}));
const root = "/crew/:crewUuid/visits";
onboardMedical.get(`${root}/:visitUuid`, endpoint(async (req, res) => {
  await principal(req, "view");
  const result = await getDb().transaction(async (db: any) => {
    await assignment(db, req, true);
    await visit(db, req, false);
    const [row] = await db.select().from(crewDoctorVisits)
      .where(eq(crewDoctorVisits.visitUuid, req.params.visitUuid));
    const attachments = await db.select({
      attUuid: crewDoctorVisitsAttachments.attUuid,fileName: crewDoctorVisitsAttachments.fileName,
      fileType: crewDoctorVisitsAttachments.fileType,fileSize: crewDoctorVisitsAttachments.fileSize,
    }).from(crewDoctorVisitsAttachments).where(and(
      eq(crewDoctorVisitsAttachments.visitUuid, req.params.visitUuid),
      eq(crewDoctorVisitsAttachments.isDeleted, false)));
    return { ...row,attachments,editableOrigin: row.recordingOrigin === "onboard" };
  });
  res.json(result);
}));
onboardMedical.post(root, endpoint(async (req, res) => {
  const role = await principal(req, "create");
  const input = visitInput.parse(req.body);
  const result = await getDb().transaction(async (db: any) => {
    const parent = await assignment(db, req, true);
    checkDate(input.visitDate, parent.sign_on_date);
    const [actor] = await db.select().from(masterUsers).where(eq(masterUsers.id, role.masterUserId));
    if (!actor?.userUuid || !actor.fullname || !actor.designation)
      throw new MedicalError(403, "The signed-in user's UUID, name and designation must be configured.");
    const [vessel] = await db.select({ name: masterVessels.vessel }).from(masterVessels)
      .where(eq(masterVessels.vesselUuid, req.params.vesselUuid));
    const [created] = await db.insert(crewDoctorVisits).values({
      ...input, visitUuid: randomUUID(),crewUuid: req.params.crewUuid,vessel: vessel?.name ?? req.params.vesselUuid,
      recordingOrigin: "onboard",recordedAssignmentUuid: parent.assign_uuid,
      recordedVesselUuid: req.params.vesselUuid,recordedByUuid: actor.userUuid,
      recordedByName: actor.fullname,recordedByDesignation: actor.designation,recordedAt: new Date(),
      createdByUuid: actor.userUuid,updatedByUuid: actor.userUuid,
    }).returning();
    return created;
  });
  res.status(201).json(result);
}));
onboardMedical.patch(`${root}/:visitUuid`, endpoint(async (req, res) => {
  const role = await principal(req, "edit");
  const input = visitInput.partial().parse(req.body);
  const result = await getDb().transaction(async (db: any) => {
    const parent = await visit(db, req, true);
    if (input.visitDate) checkDate(input.visitDate, parent.sign_on_date);
    const [actor] = await db.select().from(masterUsers).where(eq(masterUsers.id, role.masterUserId));
    if (!actor?.userUuid) throw new MedicalError(403, "Verified user UUID required.");
    return (await db.update(crewDoctorVisits).set({ ...input,updatedByUuid: actor.userUuid,updatedAt: new Date() })
      .where(eq(crewDoctorVisits.visitUuid, req.params.visitUuid)).returning())[0];
  });
  res.json(result);
}));
onboardMedical.delete(`${root}/:visitUuid`, endpoint(async (req, res) => {
  const role = await principal(req, "delete");
  await getDb().transaction(async (db: any) => {
    await visit(db, req, true);
    const [actor] = await db.select().from(masterUsers).where(eq(masterUsers.id, role.masterUserId));
    if (!actor?.userUuid) throw new MedicalError(403, "Verified user UUID required.");
    await db.update(crewDoctorVisits).set({ isDeleted: true,updatedAt: new Date(),updatedByUuid: actor.userUuid })
      .where(eq(crewDoctorVisits.visitUuid, req.params.visitUuid));
  });
  res.status(204).end();
}));
onboardMedical.post(`${root}/:visitUuid/attachments`, endpoint(async (req, res) => {
  const role = await principal(req, "create");
  const input = attachmentInput.parse(req.body);
  const result = await getDb().transaction(async (db: any) => {
    await visit(db, req, true);
    const [actor] = await db.select().from(masterUsers).where(eq(masterUsers.id, role.masterUserId));
    if (!actor?.userUuid) throw new MedicalError(403, "Verified user UUID required.");
    const decoded = decodeStoredFile(input.fileData);
    if (!decoded) throw new MedicalError(400, "A valid PDF, PNG or JPEG data URL is required.");
    const mime = validateAttachmentBuffer(decoded.buffer);
    // Existing table's byte storage: atomic with metadata, no orphan file on rollback.
    const [file] = await db.insert(crewDoctorVisitsAttachments).values({
      attUuid: randomUUID(),visitUuid: req.params.visitUuid,fileName: sanitizeFileName(input.fileName),
      fileData: `data:${mime};base64,${decoded.buffer.toString("base64")}`,fileType: mime,
      fileSize: String(decoded.buffer.length),uploadedByUuid: actor.userUuid,createdByUuid: actor.userUuid,
      updatedByUuid: actor.userUuid,
    }).returning({ attUuid: crewDoctorVisitsAttachments.attUuid,fileName: crewDoctorVisitsAttachments.fileName });
    return file;
  });
  res.status(201).json(result);
}));
onboardMedical.delete(`${root}/:visitUuid/attachments/:attUuid`, endpoint(async (req, res) => {
  const role = await principal(req, "delete");
  await getDb().transaction(async (db: any) => {
    await visit(db, req, true);
    const [actor] = await db.select().from(masterUsers).where(eq(masterUsers.id, role.masterUserId));
    if (!actor?.userUuid) throw new MedicalError(403, "Verified user UUID required.");
    const files = await db.update(crewDoctorVisitsAttachments).set({
      isDeleted: true,updatedAt: new Date(),updatedByUuid: actor.userUuid,
    }).where(and(eq(crewDoctorVisitsAttachments.attUuid, req.params.attUuid),
      eq(crewDoctorVisitsAttachments.visitUuid, req.params.visitUuid),
      eq(crewDoctorVisitsAttachments.isDeleted, false))).returning({ id: crewDoctorVisitsAttachments.id });
    if (!files.length) throw new MedicalError(404, "Attachment not found.");
  });
  res.status(204).end();
}));
onboardMedical.get(`${root}/:visitUuid/attachments/:attUuid/raw`, endpoint(async (req, res) => {
  await principal(req, "view");
  // Use a short locked transaction through byte lookup; no unauthorised storage path is accepted.
  const file = await getDb().transaction(async (db: any) => {
    await assignment(db, req, true);
    await visit(db, req, false);
    const [found] = await db.select().from(crewDoctorVisitsAttachments).where(and(
      eq(crewDoctorVisitsAttachments.attUuid, req.params.attUuid),
      eq(crewDoctorVisitsAttachments.visitUuid, req.params.visitUuid),
      eq(crewDoctorVisitsAttachments.isDeleted, false)));
    if (!found) throw new MedicalError(404, "Attachment not found.");
    return found;
  });
  await serveAttachmentFromFilePath(res, {
    ...file,filePath: file.filePath?.startsWith("data:") ? null : file.filePath,
    fileData: file.fileData ?? (file.filePath?.startsWith("data:") ? file.filePath : null),
  });
}));
