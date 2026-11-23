import { randomUUID, createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getScreeningDb } from "./screeningDb";
import { screeningParents, screeningChildren } from "../../../shared/recruitment-screening-access.mjs";
import { fileStorageService } from "../shared/fileStorageService";
import { decodeStoredFile } from "../shared/serveAttachmentHelper";
import { screeningQuestionnaires } from "../../../shared/recruitment-screening-questions";

export const ident = (name: string) => sql.identifier(name);
export const camel = (name: string) => name.replace(/_([a-z])/g, (_all, c: string) => c.toUpperCase());
export const snake = (name: string) => name.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
export const rowsOf = async (query: any): Promise<any[]> => (await getScreeningDb().execute(query)).rows;
export const publicRow = (row: Record<string, any>) => Object.fromEntries(Object.entries(row).filter(([k]) => !["file_data", "file_path"].includes(k)).map(([k, v]) => [camel(k), v]));
const internal = new Set(["id", "created_at", "updated_at", "created_by_uuid", "updated_by_uuid", "is_sync", "is_deleted",
  "submitted_by_uuid", "submitted_by_name", "submitted_by_designation", "submitted_at", "legacy_submitted_by", "submitted_date"]);
const frozenRow = (row: any) => publicRow(Object.fromEntries(Object.entries(row).filter(([k]) => !internal.has(k))));

export async function sectionAggregate(section: number, candidate: string) {
  const table = screeningParents[section - 1], key = `b${section}_uuid`;
  const parent = (await rowsOf(sql`SELECT * FROM ${ident(table)} WHERE rec_can_uuid=${candidate} AND NOT is_deleted`))[0];
  if (!parent) return { parent: null, rows: [], comments: [], attachments: [], legacyApprovers: [] };
  const aggregate: any = { parent: publicRow(parent), rows: [], comments: [], attachments: [], legacyApprovers: [] };
  for (const child of screeningChildren.filter(c => c.section === section)) {
    const rows = await rowsOf(sql`SELECT * FROM ${ident(child.table)} WHERE ${ident(key)}=${parent[key]}
      AND NOT is_deleted ORDER BY sort_order,created_at,id`);
    const type = child.table.endsWith("_comments") ? "comments" : child.table.endsWith("_attachments")
      ? "attachments" : child.table.endsWith("_selected_approvers") ? "legacyApprovers" : "rows";
    aggregate[type] = rows.map(publicRow);
  }
  return aggregate;
}

async function retainedBytes(attachment: any): Promise<Buffer> {
  const inline = attachment.file_data || (attachment.file_path?.startsWith("data:") ? attachment.file_path : null);
  if (inline) {
    const decoded = decodeStoredFile(inline, attachment.file_type, true);
    if (!decoded) throw Error("The saved attachment could not be read.");
    return decoded.buffer;
  }
  if (!attachment.file_path) throw Error("The saved attachment could not be read.");
  const { stream } = await fileStorageService.readAttachment(attachment.file_path);
  const chunks: Buffer[] = [];
  for await (const chunk of stream as AsyncIterable<Buffer>) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

export async function appendSectionSubmission(section: number, parent: string, candidate: string,
  actor: { uuid: string; name: string; designation: string }, at: Date) {
  const table = screeningParents[section - 1], key = `b${section}_uuid`;
  // Lock before reading content: even a direct SQL child writer's revision
  // trigger cannot commit a newer revision between our content read and pin.
  const state = (await rowsOf(sql`SELECT * FROM recruitment_screening_section_state
    WHERE section_number=${section} AND parent_uuid=${parent} AND candidate_uuid=${candidate} FOR UPDATE`))[0];
  if (!state) throw Error("The section revision is unavailable.");
  const saved = (await rowsOf(sql`SELECT * FROM ${ident(table)} WHERE ${ident(key)}=${parent} AND rec_can_uuid=${candidate} AND NOT is_deleted`))[0];
  if (!saved) throw Error("The submitted section is unavailable.");
  // Additive v1 metadata: the existing database snapshot contract stays intact.
  const snapshot: any = { schemaVersion: 1, section, questionnaire: screeningQuestionnaires[section],
    answers: frozenRow(saved), rows: [], comments: [], attachments: [], legacyApprovers: [], labels: {} };
  const files: Array<{ id: string; name: string; type: string; bytes: Buffer }> = [];
  const users = new Set<string>();
  for (const child of screeningChildren.filter(c => c.section === section)) {
    const values = await rowsOf(sql`SELECT * FROM ${ident(child.table)} WHERE ${ident(key)}=${parent} AND NOT is_deleted ORDER BY sort_order,created_at,id`);
    const type = child.table.endsWith("_comments") ? "comments" : child.table.endsWith("_attachments")
      ? "attachments" : child.table.endsWith("_selected_approvers") ? "legacyApprovers" : "rows";
    for (const row of values) {
      if (type === "attachments") {
        const bytes = await retainedBytes(row);
        const file = { id: row.att_uuid, name: row.file_name || "Attachment", type: row.file_type || "application/octet-stream", bytes };
        files.push(file);
        snapshot.attachments.push({ attUuid: file.id, fileName: file.name, fileType: file.type, fileSize: bytes.length,
          sortOrder: row.sort_order, sha256: createHash("sha256").update(bytes).digest("hex") });
      } else {
        snapshot[type].push(frozenRow(row));
        // Comment stamps are already frozen at write time. Legacy strings are
        // not identities and must never be inferred from the current user master.
        if (type !== "comments")
          for (const k of ["interviewer_uuid", "identified_by_uuid", "approver_uuid"]) if (row[k]) users.add(row[k]);
      }
    }
  }
  for (const uuid of saved.selected_approver_uuids || []) users.add(uuid);
  // Labels are captured once at this submission, never looked up by a history read.
  for (const uuid of users) {
    const labels = await rowsOf(sql`SELECT user_uuid,fullname,display_name,designation FROM master_users WHERE user_uuid=${uuid}`);
    if (labels.length === 1) snapshot.labels[uuid] = {
      name: labels[0].fullname || labels[0].display_name || "Name not recorded",
      designation: labels[0].designation || "Not recorded",
    };
  }
  const sequence = Number((await rowsOf(sql`SELECT coalesce(max(sequence),0)+1 AS next FROM recruitment_screening_submissions
    WHERE section_number=${section} AND parent_uuid=${parent}`))[0].next);
  const id = randomUUID();
  await getScreeningDb().execute(sql`INSERT INTO recruitment_screening_submissions(submission_uuid,candidate_uuid,section_number,parent_uuid,
    sequence,content_revision,submitted_by_uuid,submitted_by_name,submitted_by_designation,submitted_at,origin,snapshot)
    VALUES(${id},${candidate},${section},${parent},${sequence},${state.content_revision},${actor.uuid},${actor.name},${actor.designation},${at},'SUBMISSION',${JSON.stringify(snapshot)}::jsonb)`);
  for (const file of files) await getScreeningDb().execute(sql`INSERT INTO recruitment_screening_submission_files
    (submission_uuid,att_uuid,file_name,file_type,file_bytes) VALUES(${id},${file.id},${file.name},${file.type},${file.bytes})`);
  await getScreeningDb().execute(sql`UPDATE recruitment_screening_section_state SET latest_submission_uuid=${id},submitted_revision=content_revision
    WHERE section_number=${section} AND parent_uuid=${parent} AND candidate_uuid=${candidate}`);
  return id;
}

export async function sectionHistoryList(section: number, candidate: string) {
  const table = screeningParents[section - 1], key = `b${section}_uuid`;
  const state = (await rowsOf(sql`SELECT s.* FROM recruitment_screening_section_state s JOIN ${ident(table)} p ON p.${ident(key)}=s.parent_uuid
    WHERE s.section_number=${section} AND s.candidate_uuid=${candidate} AND p.rec_can_uuid=${candidate} AND NOT p.is_deleted`))[0];
  if (!state) return { state: null, entries: [] };
  const entries = await rowsOf(sql`SELECT submission_uuid,sequence,submitted_by_uuid,submitted_by_name,submitted_by_designation,
    submitted_at,origin,snapshot_sha256,(snapshot IS NOT NULL) AS has_snapshot FROM recruitment_screening_submissions
    WHERE section_number=${section} AND parent_uuid=${state.parent_uuid} AND candidate_uuid=${candidate} ORDER BY sequence DESC`);
  return { state: { ...publicRow(state), changedSinceSubmitted: state.submitted_revision !== null && state.content_revision !== state.submitted_revision },
    entries: entries.map(publicRow) };
}
