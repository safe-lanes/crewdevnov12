import type { AppraisalActorPermissions } from "./sectionPermissions";
import type { AppraisalPartId } from "../../../shared/appraisal-section-permissions";

export class AppraisalSectionPermissionError extends Error {
  public readonly status = 403;
  constructor(message: string) {
    super(message);
    this.name = "AppraisalSectionPermissionError";
  }
}

const s = (v: unknown): string => (v == null ? "" : String(v)).trim();

export const PART_A_FIELDS = [
  "seafarersName",
  "seafarersRank",
  "nationality",
  "vessel",
  "signOn",
  "appraisalType",
  "appraisalPeriodFrom",
  "appraisalPeriodTo",
  "personalityIndexCategory",
  "primaryAppraiser",
] as const;

type RowDiff = {
  changed: boolean;
  added: boolean;
  edited: boolean;
  deleted: boolean;
};

function diffNormalizedRows(existingNorm: Record<string, unknown>[], incomingNorm: Record<string, unknown>[]): RowDiff {
  if (JSON.stringify(existingNorm) === JSON.stringify(incomingNorm)) {
    return { changed: false, added: false, edited: false, deleted: false };
  }
  const existingSet = existingNorm.map((r) => JSON.stringify(r));
  const incomingSet = incomingNorm.map((r) => JSON.stringify(r));

  const added = incomingNorm.length > existingNorm.length;
  const deleted = incomingNorm.length < existingNorm.length;
  const minLen = Math.min(existingSet.length, incomingSet.length);
  let edited = false;
  for (let i = 0; i < minLen; i++) {
    if (existingSet[i] !== incomingSet[i]) {
      edited = true;
      break;
    }
  }
  if (!added && !deleted && !edited) {
    edited = true;
  }
  return { changed: true, added, edited, deleted };
}

export const normalizers = {
  trainings: (rows: any[]) =>
    rows.map((t) => ({
      training: s(t.training),
      evaluation: s(t.evaluation),
      comment: s(t.comment),
      source: s(t.source || "manual"),
    })),
  targets: (rows: any[]) =>
    rows.map((t) => ({
      targetSetting: s(t.targetSetting),
      evaluation: s(t.evaluation),
      comment: s(t.comment),
    })),
  competenceAssessments: (rows: any[]) =>
    rows.map((c) => ({
      assessmentCriteria: s(c.assessmentCriteria),
      weight: c.weight ?? null,
      effectiveness: s(c.effectiveness),
      comment: s(c.comment),
    })),
  behaviouralAssessments: (rows: any[]) =>
    rows.map((b) => ({
      assessmentCriteria: s(b.assessmentCriteria),
      weight: b.weight ?? null,
      effectiveness: s(b.effectiveness),
      comment: s(b.comment),
    })),
  trainingNeeds: (rows: any[]) =>
    rows.map((tn) => ({
      training: s(tn.training),
      correspondingInDB: s(tn.correspondingInDB ?? tn.correspondingInDb),
      identifiedByUuid: s(tn.identifiedByUuid),
      comment: s(tn.comment),
    })),
  recommendations: (rows: any[]) =>
    rows.map((r) => ({
      question: s(r.question),
      answer: s(r.answer),
      comment: s(r.comment),
    })),
  appraiserComments: (rows: any[]) =>
    rows.map((ac) => ({
      name: s(ac.name),
      rank: s(ac.rank),
      comment: s(ac.comment),
    })),
  seafarerComments: (rows: any[]) =>
    rows.map((sc) => ({
      name: s(sc.name),
      rank: s(sc.rank),
      comment: s(sc.comment),
    })),
  reviewers: (rows: any[]) =>
    rows.map((r) => ({
      userUuid: s(r.userUuid),
      reviewerName: s(r.reviewerName),
      designation: s(r.designation),
    })),
  officeReviews: (rows: any[]) =>
    rows.map((or) => ({
      name: s(or.name),
      position: s(or.position),
      feedback: s(or.feedback),
      userUuid: s(or.userUuid),
      isAssigned: !!or.isAssigned,
    })),
  trainingFollowups: (rows: any[]) =>
    rows.map((tf) => ({
      training: s(tf.training),
      correspondingInDB: s(tf.correspondingInDB ?? tf.correspondingInDb),
      identifiedByUuid: s(tf.identifiedByUuid),
      category: s(tf.category),
      status: s(tf.status),
      targetDate: s(tf.targetDate),
      comment: s(tf.comment),
    })),
};

function assertSectionAction(
  actor: AppraisalActorPermissions,
  part: AppraisalPartId,
  action: "create" | "edit" | "delete",
): void {
  if (part === "G" && actor.isShipUser) {
    throw new AppraisalSectionPermissionError(
      "Ship users cannot edit or submit Part G (Office Review & Follow-up).",
    );
  }
  if (!actor.sections[part][action]) {
    throw new AppraisalSectionPermissionError(
      `You do not have ${action} permission for Appraisal Part ${part}.`,
    );
  }
}

export function assertCreateSectionPermissions(
  actor: AppraisalActorPermissions,
  appraisalData: Record<string, any>,
): void {
  const hasPartA = PART_A_FIELDS.some((f) => s(appraisalData[f]).length > 0);
  if (hasPartA) assertSectionAction(actor, "A", "create");

  if (Array.isArray(appraisalData.trainings) && appraisalData.trainings.length > 0) {
    assertSectionAction(actor, "B", "create");
  }
  if (Array.isArray(appraisalData.targets) && appraisalData.targets.length > 0) {
    assertSectionAction(actor, "B", "create");
  }
  if (Array.isArray(appraisalData.competenceAssessments) && appraisalData.competenceAssessments.length > 0) {
    assertSectionAction(actor, "C", "create");
  }
  if (Array.isArray(appraisalData.behaviouralAssessments) && appraisalData.behaviouralAssessments.length > 0) {
    assertSectionAction(actor, "D", "create");
  }
  if (Array.isArray(appraisalData.trainingNeeds) && appraisalData.trainingNeeds.length > 0) {
    assertSectionAction(actor, "E", "create");
  }
  const hasPartF =
    (Array.isArray(appraisalData.recommendations) && appraisalData.recommendations.length > 0) ||
    (Array.isArray(appraisalData.appraiserComments) && appraisalData.appraiserComments.length > 0) ||
    (Array.isArray(appraisalData.seafarerComments) && appraisalData.seafarerComments.length > 0);
  if (hasPartF) assertSectionAction(actor, "F", "create");

  const hasPartG =
    (Array.isArray(appraisalData.officeReviews) && appraisalData.officeReviews.length > 0) ||
    (Array.isArray(appraisalData.trainingFollowups) && appraisalData.trainingFollowups.length > 0);
  if (hasPartG) assertSectionAction(actor, "G", "create");
}

export function checkPartAUpdate(
  actor: AppraisalActorPermissions,
  existing: Record<string, any>,
  incoming: Record<string, any>,
): Record<string, any> {
  const updates: Record<string, any> = {};
  let changed = false;
  for (const field of PART_A_FIELDS) {
    if (incoming[field] === undefined || incoming[field] === "Restricted") continue;
    const prev = s(existing[field]);
    const next = s(incoming[field]);
    if (prev !== next) {
      changed = true;
      updates[field] = incoming[field] || null;
    }
  }
  if (changed) {
    assertSectionAction(actor, "A", "edit");
  }
  return updates;
}

export function checkSectionArrayUpdate<K extends keyof typeof normalizers>(
  actor: AppraisalActorPermissions,
  part: AppraisalPartId,
  key: K,
  existingRows: any[],
  incomingRows: unknown,
): { shouldSync: boolean; rows: any[] } {
  if (!Array.isArray(incomingRows)) {
    return { shouldSync: false, rows: [] };
  }
  const norm = normalizers[key];
  const diff = diffNormalizedRows(norm(existingRows || []), norm(incomingRows));
  if (!diff.changed) {
    return { shouldSync: false, rows: [] };
  }
  if (diff.added) assertSectionAction(actor, part, "create");
  if (diff.edited) assertSectionAction(actor, part, "edit");
  if (diff.deleted) assertSectionAction(actor, part, "delete");
  return { shouldSync: true, rows: incomingRows };
}
