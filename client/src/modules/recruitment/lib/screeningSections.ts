import { submissionDisplay } from "../components/SubmissionLine";
import type { ScreeningHistory } from "./screeningApi";

export interface ScreeningAggregate {
  parent: Record<string, any> | null;
  rows: Array<Record<string, any>>;
  comments: Array<Record<string, any>>;
  attachments: Array<Record<string, any>>;
  history: ScreeningHistory;
  clientMappings?: Record<string, Record<string, string>>;
}
type Form = Record<string, any>;
export const answerFields: Record<number, Record<string, string>> = {
  1: { ageMeetsCriteria: "b1AgeMeetsCriteria", rankMeetsCriteria: "b1RankMeetsCriteria", certificatesValid: "b1CertificatesValid", shortlisted: "b1Shortlisted" },
  2: { referencesCompleted: "b2ReferencesCompleted", employerFeedback: "b2EmployerFeedback" },
  3: { checksCompleted: "b3ChecksCompleted", results: "b3Results" },
  4: { certificatesAuthenticated: "b4CertificatesAuthenticated", results: "b4Results" },
  5: { testsCompleted: "b5TestsCompleted" },
  6: { interviewCompleted: "b6InterviewCompleted" },
  7: {},
  8: { shortlisted: "b8Shortlisted", selectedApproverUuids: "selectedApproversForSubmission" },
};
const rows: Record<number, { form: string; uuid: string; fields: Record<string, string> }> = {
  2: { form: "b2References", uuid: "refUuid", fields: { refDate: "date", nameDesignation: "nameDesignation", contactInfo: "contactInfo" } },
  3: { form: "b3Authorities", uuid: "authUuid", fields: { checkDate: "date", authority: "authority" } },
  4: { form: "b4Certs", uuid: "certUuid", fields: { authDate: "date", certificate: "certificate", authority: "authority" } },
  5: { form: "b5Tests", uuid: "testUuid", fields: { testDate: "date", subject: "subject", score: "score", result: "result" } },
  6: { form: "b6Interviews", uuid: "intUuid", fields: { interviewDate: "date", interviewerUuid: "interviewer", status: "status", result: "result", comments: "comments" } },
  7: { form: "b7TrainingNeeds", uuid: "trainItemUuid", fields: { training: "training", category: "category", status: "status", identifiedByUuid: "identifiedBy", dueDate: "dueDate", comments: "comments", source: "source" } },
};
export type PersistedIds = { rows: Set<string>; comments: Set<string>; attachments: Set<string> };
export const emptyIds = (): PersistedIds => ({ rows: new Set(), comments: new Set(), attachments: new Set() });
export function collectPersisted(section: number, aggregate: ScreeningAggregate, ids: PersistedIds) {
  const spec = rows[section];
  for (const row of aggregate.rows) if (spec) ids.rows.add(row[spec.uuid]);
  for (const row of aggregate.comments) ids.comments.add(row.commentUuid);
  for (const row of aggregate.attachments) ids.attachments.add(row.attUuid);
}
const text = (value: any) => value === undefined || value === null || value === "" ? null : String(value);
const fileData = (file: any) => file.fileData || file.data;
function sectionRows(form: Form, section: number) {
  const spec = rows[section];
  if (!spec) return [];
  return (form[spec.form] || []).filter((row: any) => Object.entries(spec.fields)
    .some(([, field]) => field !== "source" && String(row[field] || "").trim()));
}
export function serializeScreeningSection(form: Form, section: number, ids: PersistedIds) {
  const answers = Object.fromEntries(Object.entries(answerFields[section]).map(([api, local]) =>
    [api, api === "selectedApproverUuids" ? form[local] || [] : text(form[local])]));
  const spec = rows[section];
  const items = sectionRows(form, section).map((row: any) => ({
    ...(ids.rows.has(row.id) ? { id: row.id } : {}), clientKey: row.id,
    values: Object.fromEntries(Object.entries(spec.fields).map(([api, local]) => [api, text(row[local])])),
  }));
  const comments = section === 7 ? [] : Object.entries(form[`b${section}Comments`] || {})
    .flatMap(([fieldKey, values]: [string, any]) => values.filter((row: any) => row.text || ids.comments.has(row.id)).map((row: any) => ({
      ...(ids.comments.has(row.id) ? { id: row.id } : {}), clientKey: row.id,
      values: { fieldKey, commentText: text(row.text) },
    })));
  const attachments = section === 7 ? [] : (form[`b${section}Attachments`] || []).filter((file: any) => !file.isDeleted).map((file: any, index: number) => {
    const existing = file.attUuid && !file.isNew && ids.attachments.has(file.attUuid);
    return {
      ...(existing ? { id: file.attUuid } : {}), clientKey: String(file.attUuid || file.id || index),
      values: existing ? {} : { fileName: file.fileName || file.name || "Attachment", fileType: file.fileType || file.type || "application/octet-stream",
        fileSize: String(file.fileSize || file.size || 0), fileData: fileData(file) },
    };
  });
  return { answers, rows: items, comments, attachments };
}
const attachmentHashes = new WeakMap<object, string>();
function attachmentFingerprint(file: any): string {
  if (file.attUuid && !file.isNew) return `stored:${file.attUuid}`;
  const cached = attachmentHashes.get(file);
  if (cached) return cached;
  const data = String(fileData(file) || "");
  let hash = 2166136261;
  for (let i = 0; i < data.length; i++) hash = Math.imul(hash ^ data.charCodeAt(i), 16777619);
  const signature = JSON.stringify([file.fileName || file.name, file.fileType || file.type, data.length, hash >>> 0]);
  attachmentHashes.set(file, signature);
  return signature;
}
/** Local dirty detection only; this non-cryptographic signature is never an archive fingerprint. */
export function screeningFingerprint(form: Form, section: number) {
  const serialized = serializeScreeningSection(form, section, emptyIds());
  return JSON.stringify({
    answers: serialized.answers, rows: serialized.rows.map((r: any) => r.values),
    comments: serialized.comments.map((r: any) => r.values),
    attachments: section === 7 ? [] : (form[`b${section}Attachments`] || []).filter((file: any) => !file.isDeleted).map(attachmentFingerprint),
  });
}
export function screeningFormPatch(section: number, aggregate: ScreeningAggregate, previous?: Form): Form {
  const patch: Form = {}, parent = aggregate.parent || {};
  for (const [api, local] of Object.entries(answerFields[section]))
    patch[local] = api === "selectedApproverUuids" ? parent[api] || [] : parent[api] || "";
  const stamp = submissionDisplay(parent);
  patch[`b${section}SubmittedBy`] = stamp.by; patch[`b${section}SubmittedDate`] = stamp.date;
  const spec = rows[section];
  if (spec) patch[spec.form] = aggregate.rows.map(row => ({
    id: row[spec.uuid], serverId: row.id,
    ...Object.fromEntries(Object.entries(spec.fields).map(([api, local]) => [local, row[api] || ""])),
  }));
  if (spec && !aggregate.rows.length && previous && !sectionRows(previous, section).length)
    patch[spec.form] = previous[spec.form] || [];
  if (section !== 7) {
    const comments: Form = {};
    for (const row of aggregate.comments) (comments[row.fieldKey || "general"] ||= [])
      .push({ id: row.commentUuid, user: row.userUuid ?? "", text: row.commentText || "", authorshipRecorded: true,
        authorUuid: row.authorUuid, authorName: row.authorName, authorDesignation: row.authorDesignation,
        authoredAt: row.authoredAt, editorName: row.editorName, editorDesignation: row.editorDesignation, editedAt: row.editedAt });
    patch[`b${section}Comments`] = comments;
    patch[`b${section}Attachments`] = aggregate.attachments.map(file => ({
      ...file, id: file.attUuid, numericId: file.id, isNew: false,
      name: file.fileName || "", type: file.fileType || "", size: Number(file.fileSize) || 0,
      data: "", uploadedAt: file.createdAt || "",
      viewUrl: `/api/v2/recruitment/screening/b${section}/attachments/${encodeURIComponent(file.attUuid)}/raw`,
    }));
  }
  return patch;
}
/** Preserve edits made while a request was in flight; only reconcile generated identities. */
export function remapScreeningIds(form: Form, section: number, mapping: ScreeningAggregate["clientMappings"]) {
  const patch: Form = {}, spec = rows[section];
  if (spec) patch[spec.form] = (form[spec.form] || []).map((r: any) => ({ ...r, id: mapping?.rows?.[r.id] || r.id }));
  if (section !== 7) {
    patch[`b${section}Comments`] = Object.fromEntries(Object.entries(form[`b${section}Comments`] || {}).map(([key, values]: [string, any]) =>
      [key, values.map((r: any) => ({ ...r, id: mapping?.comments?.[r.id] || r.id }))]));
    patch[`b${section}Attachments`] = (form[`b${section}Attachments`] || []).map((r: any, index: number) => {
      const key = String(r.attUuid || r.id || index), id = mapping?.attachments?.[key];
      return id ? { ...r, id, attUuid: id, isNew: false, fileData: undefined, data: undefined,
        viewUrl: `/api/v2/recruitment/screening/b${section}/attachments/${encodeURIComponent(id)}/raw` } : r;
    });
  }
  return patch;
}
export function screeningValidation(form: Form, section: number): Record<string, string> {
  const errors: Record<string, string> = {};
  if (section === 6 && form.b6InterviewCompleted === "yes")
    for (const row of form.b6Interviews || []) if (!String(row.interviewer || "").trim()) errors[row.id] = "Interviewer is required";
  if (section === 7) for (const row of sectionRows(form, section))
    if (!String(row.training || "").trim()) errors[row.id] = "Training name is required";
  return errors;
}
