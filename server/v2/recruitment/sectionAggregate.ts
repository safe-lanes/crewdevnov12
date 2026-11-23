import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { screeningChildren, screeningParents } from "../../../shared/recruitment-screening-access.mjs";
import { getScreeningDb, onScreeningCommit, onScreeningRollback } from "./screeningDb";
import { SubmissionStampError, submissionActor, submissionAnswers } from "./submissionStamp";
import { appendSectionSubmission, camel, ident, publicRow, rowsOf, sectionAggregate, sectionHistoryList, snake } from "./sectionHistory";
import { fileStorageService, AttachmentValidationError } from "../shared/fileStorageService";
import { decodeStoredFile } from "../shared/serveAttachmentHelper";
import { protectScreeningHistoryRead, requireSectionActions } from "./screeningWriteAccess";
import { approverSelectionActions, type SectionAction } from "../../../shared/recruitment-section-permissions";
import { commentStamp } from "./commentAuthorship";

const rowFields: Record<number, string[]> = {
  2: ["refDate", "nameDesignation", "contactInfo"],
  3: ["checkDate", "authority"],
  4: ["authDate", "certificate", "authority"],
  5: ["testDate", "subject", "score", "result"],
  6: ["interviewDate", "interviewerUuid", "status", "result", "comments"],
  7: ["training", "category", "status", "identifiedByUuid", "dueDate", "comments", "source"],
};
const invalid = (message = "This section's save request is invalid. Reload it and try again."): never => { throw new SubmissionStampError(400, message); };
const object = (value: any): value is Record<string, any> => value !== null && typeof value === "object" && !Array.isArray(value);
type IntendedRow = { id?: string; clientKey?: string; values: Record<string, any> };
function intended(value: any, fields: string[], files = false): IntendedRow[] {
  if (!Array.isArray(value)) invalid();
  return value.map((item: any) => {
    if (!object(item) || Object.keys(item).some(k => !["id", "clientKey", "values"].includes(k))
      || !object(item.values) || Object.keys(item.values).some(k => !fields.includes(k))
      || (item.id !== undefined && (typeof item.id !== "string" || !item.id))
      || (item.clientKey !== undefined && typeof item.clientKey !== "string")) invalid();
    for (const [key, v] of Object.entries(item.values)) {
      if (v !== null && typeof v !== "string") invalid();
      if (files && key === "fileData" && (typeof v !== "string" || !v.startsWith("data:"))) invalid("Choose the attachment again before saving this section.");
    }
    return item;
  });
}
async function change(table: string, key: string, id: string, parentKey: string, parent: string, data: Record<string, any>) {
  const entries = Object.entries(data).filter(([, v]) => v !== undefined);
  if (!entries.length) return;
  await getScreeningDb().execute(sql`UPDATE ${ident(table)} SET ${sql.join(entries.map(([k, v]) => sql`${ident(snake(k))}=${v}`), sql`,`)},
    updated_at=now() WHERE ${ident(key)}=${id} AND ${ident(parentKey)}=${parent} AND NOT is_deleted`);
}
async function insert(table: string, data: Record<string, any>) {
  const entries = Object.entries(data).filter(([, v]) => v !== undefined);
  await getScreeningDb().execute(sql`INSERT INTO ${ident(table)}(${sql.join(entries.map(([k]) => ident(snake(k))), sql`,`)})
    VALUES(${sql.join(entries.map(([, v]) => sql`${v}`), sql`,`)})`);
}

/** The controller wrapper has already locked and authorized the exact candidate before this runs. */
export function aggregateSectionHandler(section: number, service: {
  upsert: (candidate: string, data: any, actor?: string) => Promise<any>;
  createInterviewItem?: (parent: string, data: Record<string, unknown>, actor?: string) => Promise<any>;
  updateInterviewItem?: (id: string, data: Record<string, unknown>, actor?: string) => Promise<any>;
}) {
  return async (req: Request, res: Response) => {
    try {
      const body = req.body;
      if (!object(body) || Object.keys(body).some(k => !["answers", "rows", "comments", "attachments", "submitSection"].includes(k))
        || !object(body.answers) || (body.submitSection !== undefined && typeof body.submitSection !== "boolean")) invalid();
      const { answers, submit } = submissionAnswers(`b${section}`, { ...body.answers, submitSection: body.submitSection === true });
      let actor = await submissionActor(req, submit);
      const parentKey = `b${section}Uuid`, column = `b${section}_uuid`;
      const old = await sectionAggregate(section, req.params.recCanUuid);
      const plans: Array<{ type: string; table: string; key: string; rows: IntendedRow[]; existing: any[] }> = [];
      for (const type of ["rows", "comments", "attachments"]) {
        if (body[type] === undefined) continue; // Omission preserves existing children, unlike an explicit empty array.
        const child = screeningChildren.find(c => c.section === section && (type === "comments" ? c.table.endsWith("_comments")
          : type === "attachments" ? c.table.endsWith("_attachments") : !c.table.endsWith("_comments")
            && !c.table.endsWith("_attachments") && !c.table.endsWith("_selected_approvers")));
        if (!child) { if (!Array.isArray(body[type]) || body[type].length) invalid(); continue; }
        const fields = type === "rows" ? rowFields[section] : type === "comments"
          ? ["fieldKey", "commentText"] : ["fileName", "fileType", "fileSize", "fileData"];
        const rows = intended(body[type], fields, type === "attachments");
        const key = type === "attachments" ? "attUuid" : camel(child.key);
        const ids = rows.filter(r => r.id).map(r => r.id);
        if (new Set(ids).size !== ids.length) invalid("A section item was included twice. Reload the section and try again.");
        // Validate every reference before any file bytes are staged, not just before its own UPDATE.
        for (const id of ids) if (!old[type].some((r: any) => r[key] === id)) {
          res.status(403).json({ message: "A section item is unavailable or belongs to another record. Reload this candidate and try again." }); return;
        }
        plans.push({ type, table: child.table, key, rows, existing: old[type] });
      }
      const plannedRows = plans.find(p => p.type === "rows")?.rows;
      if (section === 6 && (answers.interviewCompleted ?? old.parent?.interviewCompleted) === "yes"
        && plannedRows?.some(r => !r.values.interviewerUuid?.trim())) invalid("Interviewer is required for each interview in B6.");
      if (section === 7 && plannedRows?.some(r => !r.values.training?.trim())) invalid("Training name is required for each training need in B7.");
      // Compare the complete intended delta before any upsert, signature stamp,
      // retained file read, staged byte write or file-effect registration.
      const actions: SectionAction[] = [];
      if (submit || Object.entries(answers).some(([key,value]) =>
        !(section === 8 && key === "selectedApproverUuids") &&
        JSON.stringify(value ?? null) !== JSON.stringify(old.parent?.[key] ?? null))) actions.push("edit");
      for (const plan of plans) {
        if (plan.rows.some(row=>!row.id)) actions.push("create");
        if (plan.existing.some(row=>!plan.rows.some(item=>item.id===row[plan.key]))) actions.push("delete");
        if (plan.rows.some((item,index)=>{
          const previous = plan.existing.find(row=>row[plan.key]===item.id);
          return previous && (previous.sortOrder !== index ||
            Object.entries(item.values).some(([key,value])=>value!==previous[key]));
        })) actions.push("edit");
      }
      if (section === 8 && Array.isArray(answers.selectedApproverUuids)) {
        const before: string[] = old.parent?.selectedApproverUuids ?? [];
        const selected=answers.selectedApproverUuids;
        actions.push(...approverSelectionActions(before,selected));
      }
      // An empty new parent is an answer save, not a child addition. A parent
      // needed only as the container for an authorized addition requires Create.
      if (!old.parent && !actions.length) actions.push("edit");
      requireSectionActions(res,actions);
      const at = new Date();
      const commentsChanged = plans.some(plan => plan.type === "comments" && plan.rows.some(item => {
        const previous = plan.existing.find(row => row[plan.key] === item.id);
        return !previous || Object.entries(item.values).some(([key, value]) => value !== previous[key]);
      }));
      if (commentsChanged) actor = await submissionActor(req, true);
      const actorUuid = actor?.uuid;
      const stamp = submit ? { submittedByUuid: actor!.uuid, submittedByName: actor!.name,
        submittedByDesignation: actor!.designation, submittedAt: at } : {};
      const parent = await service.upsert(req.params.recCanUuid, { ...answers, ...stamp }, actorUuid);
      const mappings: Record<string, Record<string, string>> = { rows: {}, comments: {}, attachments: {} };
      for (const plan of plans) {
        const retained = new Set(plan.rows.map(r => r.id).filter(Boolean));
        for (const row of plan.existing) if (!retained.has(row[plan.key])) {
          await change(plan.table, snake(plan.key), row[plan.key], column, parent[parentKey], { isDeleted: true, updatedByUuid: actorUuid });
          if (plan.type === "attachments") {
            const raw = (await rowsOf(sql`SELECT file_path FROM ${ident(plan.table)} WHERE att_uuid=${row[plan.key]}`))[0];
            if (raw?.file_path && !raw.file_path.startsWith("data:"))
              await onScreeningCommit(() => fileStorageService.deleteAttachment(raw.file_path));
          }
        }
        for (const [index, item] of plan.rows.entries()) {
          const id = item.id || randomUUID();
          const values = { ...item.values };
          if (plan.type === "comments") {
            const previous = plan.existing.find(row => row[plan.key] === item.id);
            if (!previous || Object.entries(values).some(([key, value]) => value !== previous[key]))
              Object.assign(values, commentStamp(actor!, Boolean(previous)));
          }
          if (plan.type === "attachments") {
            if (item.id && Object.keys(values).some(k => k !== "fileData")) {
              // Existing attachments keep their recorded metadata; delete/re-add to replace one.
              const previous = plan.existing.find(r => r[plan.key] === item.id);
              for (const key of Object.keys(values)) if (key !== "fileData" && values[key] !== previous[key]) invalid("Choose a new file to replace an attachment.");
            }
            if (item.id && values.fileData) invalid("Choose a new file to replace an attachment.");
            if (!item.id) {
              const decoded = decodeStoredFile(values.fileData, values.fileType);
              if (!decoded) invalid("Choose the attachment again before saving this section.");
              const path = await fileStorageService.writeAttachment(`recruitment/screening-b${section}`, values.fileName || "Attachment", decoded!.buffer,
                undefined, allocated => onScreeningRollback(() => fileStorageService.deleteAttachment(allocated)));
              values.filePath = path; values.fileData = null;
              values.uploadedByUuid = actorUuid;
            }
          }
          const data = { ...values, sortOrder: index, updatedByUuid: actorUuid };
          if (section === 6 && plan.type === "rows") {
            // Keep the existing interviewer-assignment service behavior. This
            // feature adds no notification type for drafts or submissions.
            if (!service.createInterviewItem || !service.updateInterviewItem) throw Error("The interview service is unavailable.");
            if (item.id) await service.updateInterviewItem(id, data, actorUuid);
            else await service.createInterviewItem(parent[parentKey], { ...data, intUuid: id }, actorUuid);
          }
          else if (item.id) await change(plan.table, snake(plan.key), id, column, parent[parentKey], data);
          else await insert(plan.table, { [plan.key]: id, [parentKey]: parent[parentKey], ...data, createdByUuid: actorUuid });
          if (item.clientKey) mappings[plan.type][item.clientKey] = id;
        }
      }
      if (submit) await appendSectionSubmission(section, parent[parentKey], req.params.recCanUuid, actor!, at);
      res.json({ ...await sectionAggregate(section, req.params.recCanUuid),
        history: await sectionHistoryList(section, req.params.recCanUuid), clientMappings: mappings });
    } catch (error) {
      const status = error instanceof SubmissionStampError ? error.status : error instanceof AttachmentValidationError ? 400 : 500;
      res.status(status).json({ message: status < 500 ? (error as Error).message
        : "This section could not be saved. Nothing in this section was submitted. Try again, or contact your administrator." });
    }
  };
}

export function historyHandlers(section: number) {
  const aggregate = protectScreeningHistoryRead(section, async (req, res) => res.json({
    ...await sectionAggregate(section, req.params.recCanUuid),
    history: await sectionHistoryList(section, req.params.recCanUuid),
  }));
  const list = protectScreeningHistoryRead(section, async (req, res) => res.json(await sectionHistoryList(section, req.params.recCanUuid)));
  const detail = protectScreeningHistoryRead(section, async (req, res) => {
    const available = await sectionHistoryList(section, req.params.recCanUuid);
    if (!available.entries.some((e: any) => e.submissionUuid === req.params.submissionUuid))
      return res.status(404).json({ message: "This submission is unavailable. Reload the history and try again." });
    const row = (await rowsOf(sql`SELECT * FROM recruitment_screening_submissions WHERE submission_uuid=${req.params.submissionUuid}
      AND candidate_uuid=${req.params.recCanUuid} AND section_number=${section}`))[0];
    return res.json(publicRow(row));
  });
  const file = protectScreeningHistoryRead(section, async (req, res) => {
    const available = await sectionHistoryList(section, req.params.recCanUuid);
    if (!available.entries.some((e: any) => e.submissionUuid === req.params.submissionUuid))
      return res.status(404).json({ message: "This historical attachment is unavailable. Reload the history and try again." });
    const row = (await rowsOf(sql`SELECT f.* FROM recruitment_screening_submission_files f
      JOIN recruitment_screening_submissions s ON s.submission_uuid=f.submission_uuid
      WHERE s.submission_uuid=${req.params.submissionUuid} AND s.candidate_uuid=${req.params.recCanUuid}
        AND s.section_number=${section} AND f.att_uuid=${req.params.attUuid}`))[0];
    if (!row) return res.status(404).json({ message: "This historical attachment is unavailable. Reload the history and try again." });
    const safeType = ["application/pdf", "image/png", "image/jpeg"].includes(row.file_type)
      ? row.file_type : "application/octet-stream";
    res.setHeader("Content-Type", safeType);
    res.setHeader("Content-Disposition", `${safeType === "application/octet-stream" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(row.file_name)}`);
    res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
    return res.send(row.file_bytes);
  });
  return { aggregate, list, detail, file };
}
