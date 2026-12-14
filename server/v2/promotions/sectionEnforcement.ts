import type {
  PromotionChecklistViewStatus,
  PromotionReviewSectionViewStatus,
} from "../../../shared/promotion-section-permissions";
import {
  canCancelVerification,
  isDuplicateVerification,
  isLegacyVerification,
  type ChecklistVerificationRecord,
  type VerifierContext,
} from "../../../shared/v2/promotions/verificationUtils";
import {
  PromotionsAccessError,
  assertNoShipPartBOrPartCWrites,
  isApprovalDataPartAOnlyChange,
  type PromotionsActorPermissions,
} from "./accessControl";

const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function formatVerificationDateUtc(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mmm = MONTH_SHORT[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  return `${dd}-${mmm}-${yyyy}`;
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (raw === undefined || raw === null || raw === "") return fallback;
  if (typeof raw !== "string") return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normStr(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

function normStatus(value: unknown): string {
  return normStr(value).toLowerCase().replace(/\s+/g, "_");
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      out[k] = canonicalize((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  return value;
}

function canonicalEq(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
}

function normStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      if (typeof entry === "string") return entry.trim();
      if (entry && typeof entry === "object") {
        const obj = entry as Record<string, unknown>;
        return normStr(obj.name ?? obj.vesselType ?? obj.fleetGroup);
      }
      return normStr(entry);
    })
    .filter(Boolean);
}

interface DiffSummary {
  added: boolean;
  modified: boolean;
  deleted: boolean;
}

function diffById(
  stored: Array<Record<string, any>>,
  incoming: Array<Record<string, any>>,
  idFn: (row: Record<string, any>, idx: number) => string,
  normalizeFn: (row: Record<string, any>) => Record<string, unknown>,
): DiffSummary {
  const storedMap = new Map<string, Record<string, unknown>>();
  stored.forEach((row, idx) => storedMap.set(idFn(row, idx), normalizeFn(row)));
  const incomingMap = new Map<string, Record<string, unknown>>();
  incoming.forEach((row, idx) => incomingMap.set(idFn(row, idx), normalizeFn(row)));

  let added = false;
  let modified = false;
  let deleted = false;

  for (const [id, inc] of incomingMap.entries()) {
    if (!storedMap.has(id)) {
      added = true;
    } else if (!canonicalEq(storedMap.get(id), inc)) {
      modified = true;
    }
  }
  for (const id of storedMap.keys()) {
    if (!incomingMap.has(id)) {
      deleted = true;
    }
  }
  return { added, modified, deleted };
}

function splitCriteriaComments(raw: unknown): {
  a2: Record<string, Array<Record<string, any>>>;
  a3: Record<string, Array<Record<string, any>>>;
  a4: Array<Record<string, any>>;
} {
  const obj = parseJsonSafe<Record<string, any>>(raw, {});
  const a2: Record<string, Array<Record<string, any>>> = {};
  let a3: Record<string, Array<Record<string, any>>> = {};
  let a4: Array<Record<string, any>> = [];
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    for (const [key, val] of Object.entries(obj)) {
      if (key === "a3") {
        if (val && typeof val === "object" && !Array.isArray(val)) {
          a3 = val as Record<string, Array<Record<string, any>>>;
        }
      } else if (key === "a4") {
        if (Array.isArray(val)) {
          a4 = val;
        }
      } else if (Array.isArray(val)) {
        a2[key] = val;
      }
    }
  }
  return { a2, a3, a4 };
}

function flattenCommentBuckets(buckets: Record<string, Array<Record<string, any>>>): Array<Record<string, any>> {
  const out: Array<Record<string, any>> = [];
  for (const [bucket, list] of Object.entries(buckets)) {
    if (!Array.isArray(list)) continue;
    list.forEach((c, idx) => {
      out.push({
        _bucketKey: `${bucket}::${normStr(c?.id) || idx}`,
        bucket,
        id: normStr(c?.id),
        user: normStr(c?.user),
        text: normStr(c?.text),
      });
    });
  }
  return out;
}

function isOwnedByActor(comment: Record<string, any>, actor: PromotionsActorPermissions): boolean {
  const authorUuid = normStr(comment?.authorUserUuid);
  const authorLogin = normStr(comment?.authorLogin).toLowerCase();
  // Pre-Stage-2 comments without a recorded author login/UUID are read-only for everyone.
  if (!authorUuid && !authorLogin) return false;
  if (authorUuid && actor.actorUuid && authorUuid === actor.actorUuid) return true;
  if (authorLogin && actor.actorLogin && authorLogin === actor.actorLogin.toLowerCase()) return true;
  return false;
}

function hasRecordedAuthor(comment: Record<string, any>): boolean {
  return Boolean(normStr(comment?.authorUserUuid) || normStr(comment?.authorLogin));
}

function normalizeVerification(v: Record<string, any>) {
  return {
    id: normStr(v?.id),
    verifierName: normStr(v?.verifierName),
    rank: normStr(v?.rank),
    date: normStr(v?.date),
  };
}

function normalizeChecklistCommentComparable(c: Record<string, any>) {
  return {
    id: normStr(c?.id),
    text: normStr(c?.text),
    verificationId: normStr(c?.verificationId),
  };
}

function normalizeCriteriaVerifiedMap(obj: Record<string, any>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj || {})) {
    const val = normStr(v);
    if (val !== "") {
      out[k] = val;
    }
  }
  return out;
}

function attachmentKey(a: Record<string, any>): string {
  return normStr(a?.attUuid || a?.id);
}

function isReviewChecklistLocked(existing: Record<string, any> | null): boolean {
  if (!existing || !existing.isLockForm) return false;
  const st = normStatus(existing.status);
  return st === "submitted" || st === "approved" || st === "completed";
}

function isLegacyEmptyPlaceholderForRemovedVerification(
  prevC: Record<string, any>,
  removedVerificationIds: Set<string>,
): boolean {
  if (normStr(prevC?.text) !== "") return false;
  const linkedVerId = normStr(prevC?.verificationId);
  if (linkedVerId && removedVerificationIds.has(linkedVerId)) return true;
  if (!linkedVerId) {
    const cid = normStr(prevC?.id);
    for (const vid of removedVerificationIds) {
      if (cid === `vcomment-${vid}` || cid === `vcomment-${vid.replace(/^verify-/, "")}`) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Redacts View-denied review sections and checklist areas from a promotion review response,
 * attaching sectionView and checklistView status maps ("Allowed" | "Restricted").
 */
export function redactPromotionReviewForActor<T extends Record<string, any>>(
  review: T,
  actor: PromotionsActorPermissions,
): T & {
  sectionView: PromotionReviewSectionViewStatus;
  checklistView: PromotionChecklistViewStatus;
} {
  const sectionView: PromotionReviewSectionViewStatus = {
    A1: actor.sections.A1.view ? "Allowed" : "Restricted",
    A2: actor.sections.A2.view ? "Allowed" : "Restricted",
    A3: actor.sections.A3.view ? "Allowed" : "Restricted",
    A4: actor.sections.A4.view ? "Allowed" : "Restricted",
    B: actor.sections.B.view ? "Allowed" : "Restricted",
    C: actor.sections.C.view ? "Allowed" : "Restricted",
  };
  const checklistView: PromotionChecklistViewStatus = {
    checklist: actor.checklist.checklist.view ? "Allowed" : "Restricted",
    completed: actor.checklist.completed.view ? "Allowed" : "Restricted",
    comments: actor.checklist.comments.view ? "Allowed" : "Restricted",
    verify: actor.checklist.verify.view ? "Allowed" : "Restricted",
  };

  const out: Record<string, any> = { ...review, sectionView, checklistView };

  // Split criteriaComments so A2, A3, A4 are independently redacted.
  const splitComments = splitCriteriaComments(review.criteriaComments);
  const nextCriteriaComments: Record<string, any> = {};
  if (actor.sections.A2.view) {
    Object.assign(nextCriteriaComments, splitComments.a2);
  } else {
    out.selectedVesselTypeForA2_3b = null;
    out.criteriaVerifiedStatus = "{}";
    out.criteriaMeetsStatus = "{}";
    out.cesTestsData = "[]";
  }

  if (actor.sections.A3.view) {
    if (Object.keys(splitComments.a3).length > 0) {
      nextCriteriaComments.a3 = splitComments.a3;
    }
  } else {
    out.trainingNeeds = "[]";
  }

  if (actor.sections.A4.view) {
    if (splitComments.a4.length > 0) {
      nextCriteriaComments.a4 = splitComments.a4;
    }
  } else {
    out.partANotes = null;
  }
  out.criteriaComments = JSON.stringify(nextCriteriaComments);

  if (!actor.sections.B.view) {
    out.approvalData = "[]";
    out.selectedApproversForSubmission = "[]";
    out.promotionConfirmed = null;
    out.promotionTiming = null;
    out.partBNotes = null;
    out.b2VesselTypes = [];
    out.b2FleetGroups = [];
  }

  if (!actor.sections.C.view) {
    out.selectedPosition = null;
    out.vesselAssigned = null;
    out.promotionDate = null;
    out.partCNotes = null;
  }

  // Redact checklistProgressData according to checklistView.
  if (!actor.checklist.checklist.view) {
    out.checklistProgressData = JSON.stringify({
      restricted: true,
      sections: [],
      progress: null,
    });
  } else if (review.checklistProgressData !== undefined && review.checklistProgressData !== null) {
    const parsed = parseJsonSafe<any>(review.checklistProgressData, { sections: [], progress: null });
    const sections = Array.isArray(parsed?.sections) ? parsed.sections : [];
    const redactedSections = sections.map((sec: any) => ({
      ...sec,
      assessmentPoints: Array.isArray(sec?.assessmentPoints)
        ? sec.assessmentPoints.map((pt: any) => ({
            ...pt,
            completed: actor.checklist.completed.view ? Boolean(pt?.completed) : false,
            attachments: actor.checklist.completed.view && Array.isArray(pt?.attachments) ? pt.attachments : [],
            completedRestricted: !actor.checklist.completed.view,
            comments: actor.checklist.comments.view && Array.isArray(pt?.comments) ? pt.comments : [],
            commentsRestricted: !actor.checklist.comments.view,
            verifications: actor.checklist.verify.view && Array.isArray(pt?.verifications) ? pt.verifications : [],
            verifyRestricted: !actor.checklist.verify.view,
          }))
        : [],
    }));
    // A2.5 progress follows Checklist View only: keep progress percentage even when Verify View is denied.
    out.checklistProgressData = JSON.stringify({
      ...parsed,
      sections: redactedSections,
    });
  }

  return out as T & {
    sectionView: PromotionReviewSectionViewStatus;
    checklistView: PromotionChecklistViewStatus;
  };
}

/**
 * Enforces Stage 2 per-section and per-checklist permissions on POST / PATCH,
 * returning a safe merged payload that preserves stored values for any omitted or
 * View-denied sections and merges checklist data point by point.
 */
export function enforceAndMergePromotionWrite(
  existing: Record<string, any> | null,
  incoming: Record<string, any>,
  actor: PromotionsActorPermissions,
  verifierContext?: VerifierContext | null,
): Record<string, any> {
  const isCreate = existing === null;
  if (actor.isShipUser) {
    assertNoShipPartBOrPartCWrites(existing, incoming);
  }

  const merged: Record<string, any> = {};

  // Carry through crewMemberId / promotionToRank on create or unchanged; changing them on PATCH requires allEdit.
  if (isCreate) {
    if (incoming.crewMemberId !== undefined) merged.crewMemberId = incoming.crewMemberId;
    if (incoming.promotionToRank !== undefined) merged.promotionToRank = incoming.promotionToRank;
  } else {
    if (
      incoming.crewMemberId !== undefined &&
      normStr(incoming.crewMemberId) !== normStr(existing.crewMemberId)
    ) {
      if (!actor.allEdit) {
        throw new PromotionsAccessError(403, "You do not have permission to change the review seafarer.");
      }
      merged.crewMemberId = incoming.crewMemberId;
    }
    if (
      incoming.promotionToRank !== undefined &&
      normStr(incoming.promotionToRank) !== normStr(existing.promotionToRank)
    ) {
      if (!actor.allEdit) {
        throw new PromotionsAccessError(403, "You do not have permission to change the target promotion rank.");
      }
      merged.promotionToRank = incoming.promotionToRank;
    }
  }

  // ---- A2 Minimum Promotion Criteria ----
  const storedA2VesselType = normStr(existing?.selectedVesselTypeForA2_3b ?? existing?.selectedVesselTypeForA23b);
  const incomingA2VesselTypeRaw =
    incoming.selectedVesselTypeForA2_3b !== undefined
      ? incoming.selectedVesselTypeForA2_3b
      : incoming.selectedVesselTypeForA23b;
  if (incomingA2VesselTypeRaw !== undefined) {
    const nextVal = normStr(incomingA2VesselTypeRaw);
    const isRedactedEcho = !isCreate && !actor.sections.A2.view && nextVal === "";
    if (!isRedactedEcho && nextVal !== storedA2VesselType) {
      if (!(actor.sections.A2.edit || (isCreate && actor.sections.A2.create))) {
        throw new PromotionsAccessError(403, "You do not have permission to edit A2 Minimum Promotion Criteria.");
      }
      merged.selectedVesselTypeForA2_3b = incomingA2VesselTypeRaw;
    }
  }

  if (incoming.criteriaVerifiedStatus !== undefined) {
    const storedObj = parseJsonSafe<Record<string, any>>(existing?.criteriaVerifiedStatus, {});
    const incObj = parseJsonSafe<Record<string, any>>(incoming.criteriaVerifiedStatus, {});
    const isRedactedEcho = !isCreate && !actor.sections.A2.view && Object.keys(incObj).length === 0;
    if (
      !isRedactedEcho &&
      !canonicalEq(normalizeCriteriaVerifiedMap(storedObj), normalizeCriteriaVerifiedMap(incObj))
    ) {
      if (!(actor.sections.A2.edit || (isCreate && actor.sections.A2.create))) {
        throw new PromotionsAccessError(403, "You do not have permission to edit A2 Minimum Promotion Criteria.");
      }
      merged.criteriaVerifiedStatus =
        typeof incoming.criteriaVerifiedStatus === "string"
          ? incoming.criteriaVerifiedStatus
          : JSON.stringify(incObj);
    }
  }

  // criteriaMeetsStatus is browser-derived from live DB checks (age, sea service, appraisals,
  // checklist %, and parent-row rollups) rather than a user-editable control. Only persist it
  // when the actor is authorized to write A2; for A2 View-only actors, preserve the stored value
  // untouched so shifted calculated values never trigger a false 403 on A3/A4 saves.
  if (incoming.criteriaMeetsStatus !== undefined) {
    const canWriteA2 = actor.sections.A2.edit || (isCreate && actor.sections.A2.create);
    if (canWriteA2) {
      const storedObj = parseJsonSafe<Record<string, any>>(existing?.criteriaMeetsStatus, {});
      const incObj = parseJsonSafe<Record<string, any>>(incoming.criteriaMeetsStatus, {});
      const isRedactedEcho = !isCreate && !actor.sections.A2.view && Object.keys(incObj).length === 0;
      if (!isRedactedEcho && !canonicalEq(storedObj, incObj)) {
        merged.criteriaMeetsStatus =
          typeof incoming.criteriaMeetsStatus === "string"
            ? incoming.criteriaMeetsStatus
            : JSON.stringify(incObj);
      }
    }
  }

  if (incoming.cesTestsData !== undefined) {
    const storedCes = parseJsonSafe<Array<Record<string, any>>>(existing?.cesTestsData, []);
    const incCes = parseJsonSafe<Array<Record<string, any>>>(incoming.cesTestsData, []);
    const isRedactedEcho = !isCreate && !actor.sections.A2.view && incCes.length === 0;
    if (!isRedactedEcho) {
      const diff = diffById(
        storedCes,
        incCes,
        (r, i) => normStr(r.id || r.testId) || `idx-${i}`,
        (r) => ({
          id: normStr(r.id || r.testId),
          testId: normStr(r.testId),
          description: normStr(r.description),
          date: normStr(r.date),
          minScore: normStr(r.minScore),
          score: normStr(r.score),
          result: normStr(r.result),
        }),
      );
      if (diff.added && !actor.sections.A2.create) {
        throw new PromotionsAccessError(403, "You do not have permission to add entries in A2 Minimum Promotion Criteria.");
      }
      if (diff.modified && !actor.sections.A2.edit) {
        throw new PromotionsAccessError(403, "You do not have permission to edit entries in A2 Minimum Promotion Criteria.");
      }
      if (diff.deleted && !actor.sections.A2.delete) {
        throw new PromotionsAccessError(403, "You do not have permission to delete entries in A2 Minimum Promotion Criteria.");
      }
      if (diff.added || diff.modified || diff.deleted) {
        merged.cesTestsData = typeof incoming.cesTestsData === "string" ? incoming.cesTestsData : JSON.stringify(incCes);
      }
    }
  }

  // ---- A3 Identified Training Needs ----
  if (incoming.trainingNeeds !== undefined) {
    const storedTn = parseJsonSafe<Array<Record<string, any>>>(existing?.trainingNeeds, []);
    const incTn = parseJsonSafe<Array<Record<string, any>>>(incoming.trainingNeeds, []);
    const isRedactedEcho = !isCreate && !actor.sections.A3.view && incTn.length === 0;
    if (!isRedactedEcho) {
      const diff = diffById(
        storedTn,
        incTn,
        (r, i) => normStr(r.id || r.trainingRowId) || `idx-${i}`,
        (r) => ({
          id: normStr(r.id || r.trainingRowId),
          training: normStr(r.training),
          correspondingInDB: normStr(r.correspondingInDB ?? r.correspondingInDb),
          identifiedByUuid: normStr(r.identifiedByUuid),
          category: normStr(r.category),
          status: normStr(r.status),
          completionDate: normStr(r.completionDate),
        }),
      );
      if (diff.added && !actor.sections.A3.create) {
        throw new PromotionsAccessError(403, "You do not have permission to add entries in A3 Identified Training Needs.");
      }
      if (diff.modified && !actor.sections.A3.edit) {
        throw new PromotionsAccessError(403, "You do not have permission to edit entries in A3 Identified Training Needs.");
      }
      if (diff.deleted && !actor.sections.A3.delete) {
        throw new PromotionsAccessError(403, "You do not have permission to delete entries in A3 Identified Training Needs.");
      }
      if (diff.added || diff.modified || diff.deleted) {
        merged.trainingNeeds = typeof incoming.trainingNeeds === "string" ? incoming.trainingNeeds : JSON.stringify(incTn);
      }
    }
  }

  // ---- A4 Part A Notes ----
  if (incoming.partANotes !== undefined) {
    const nextVal = normStr(incoming.partANotes);
    const storedVal = normStr(existing?.partANotes);
    const isRedactedEcho = !isCreate && !actor.sections.A4.view && nextVal === "";
    if (!isRedactedEcho && nextVal !== storedVal) {
      if (!(actor.sections.A4.edit || (isCreate && actor.sections.A4.create))) {
        throw new PromotionsAccessError(403, "You do not have permission to edit A4 Comments & Recommendations.");
      }
      merged.partANotes = incoming.partANotes;
    }
  }

  // ---- criteriaComments (split safely across A2, A3, A4) ----
  if (incoming.criteriaComments !== undefined) {
    const storedSplit = splitCriteriaComments(existing?.criteriaComments);
    const incSplit = splitCriteriaComments(incoming.criteriaComments);
    const nextCommentsObj: Record<string, any> = {};
    let commentsChanged = false;

    // A2 criteria comments
    const a2IsRedactedEcho = !isCreate && !actor.sections.A2.view && Object.keys(incSplit.a2).length === 0;
    if (a2IsRedactedEcho) {
      Object.assign(nextCommentsObj, storedSplit.a2);
    } else {
      const diffA2 = diffById(
        flattenCommentBuckets(storedSplit.a2),
        flattenCommentBuckets(incSplit.a2),
        (r) => r._bucketKey,
        (r) => ({ bucket: r.bucket, id: r.id, user: r.user, text: r.text }),
      );
      if (diffA2.added && !actor.sections.A2.create) {
        throw new PromotionsAccessError(403, "You do not have permission to add comments in A2 Minimum Promotion Criteria.");
      }
      if (diffA2.modified && !actor.sections.A2.edit) {
        throw new PromotionsAccessError(403, "You do not have permission to edit comments in A2 Minimum Promotion Criteria.");
      }
      if (diffA2.deleted && !actor.sections.A2.delete) {
        throw new PromotionsAccessError(403, "You do not have permission to delete comments in A2 Minimum Promotion Criteria.");
      }
      if (diffA2.added || diffA2.modified || diffA2.deleted) {
        commentsChanged = true;
        Object.assign(nextCommentsObj, incSplit.a2);
      } else {
        Object.assign(nextCommentsObj, storedSplit.a2);
      }
    }

    // A3 training comments
    const a3IsRedactedEcho = !isCreate && !actor.sections.A3.view && Object.keys(incSplit.a3).length === 0;
    if (a3IsRedactedEcho) {
      if (Object.keys(storedSplit.a3).length > 0) nextCommentsObj.a3 = storedSplit.a3;
    } else {
      const diffA3 = diffById(
        flattenCommentBuckets(storedSplit.a3),
        flattenCommentBuckets(incSplit.a3),
        (r) => r._bucketKey,
        (r) => ({ bucket: r.bucket, id: r.id, user: r.user, text: r.text }),
      );
      if (diffA3.added && !actor.sections.A3.create) {
        throw new PromotionsAccessError(403, "You do not have permission to add comments in A3 Identified Training Needs.");
      }
      if (diffA3.modified && !actor.sections.A3.edit) {
        throw new PromotionsAccessError(403, "You do not have permission to edit comments in A3 Identified Training Needs.");
      }
      if (diffA3.deleted && !actor.sections.A3.delete) {
        throw new PromotionsAccessError(403, "You do not have permission to delete comments in A3 Identified Training Needs.");
      }
      if (diffA3.added || diffA3.modified || diffA3.deleted) {
        commentsChanged = true;
        if (Object.keys(incSplit.a3).length > 0) nextCommentsObj.a3 = incSplit.a3;
      } else if (Object.keys(storedSplit.a3).length > 0) {
        nextCommentsObj.a3 = storedSplit.a3;
      }
    }

    // A4 reviewer comments
    const a4IsRedactedEcho = !isCreate && !actor.sections.A4.view && incSplit.a4.length === 0;
    if (a4IsRedactedEcho) {
      if (storedSplit.a4.length > 0) nextCommentsObj.a4 = storedSplit.a4;
    } else {
      const diffA4 = diffById(
        storedSplit.a4,
        incSplit.a4,
        (r, i) => normStr(r.id) || `idx-${i}`,
        (r) => ({ id: normStr(r.id), user: normStr(r.user), text: normStr(r.text) }),
      );
      if (diffA4.added && !actor.sections.A4.create) {
        throw new PromotionsAccessError(403, "You do not have permission to add comments in A4 Comments & Recommendations.");
      }
      if (diffA4.modified && !actor.sections.A4.edit) {
        throw new PromotionsAccessError(403, "You do not have permission to edit comments in A4 Comments & Recommendations.");
      }
      if (diffA4.deleted && !actor.sections.A4.delete) {
        throw new PromotionsAccessError(403, "You do not have permission to delete comments in A4 Comments & Recommendations.");
      }
      if (diffA4.added || diffA4.modified || diffA4.deleted) {
        commentsChanged = true;
        if (incSplit.a4.length > 0) nextCommentsObj.a4 = incSplit.a4;
      } else if (storedSplit.a4.length > 0) {
        nextCommentsObj.a4 = storedSplit.a4;
      }
    }

    if (commentsChanged) {
      merged.criteriaComments = JSON.stringify(nextCommentsObj);
    }
  }

  // ---- Part B Approval ----
  for (const field of ["promotionConfirmed", "promotionTiming", "partBNotes"] as const) {
    if (incoming[field] !== undefined) {
      const nextVal = normStr(incoming[field]);
      const storedVal = normStr(existing?.[field]);
      const isRedactedEcho = !isCreate && !actor.sections.B.view && nextVal === "";
      if (!isRedactedEcho && nextVal !== storedVal) {
        if (!(actor.sections.B.edit || (isCreate && actor.sections.B.create))) {
          throw new PromotionsAccessError(403, "You do not have permission to edit Part B Approval.");
        }
        merged[field] = incoming[field];
      }
    }
  }

  for (const field of ["b2VesselTypes", "b2FleetGroups"] as const) {
    if (incoming[field] !== undefined) {
      const nextList = normStringList(incoming[field]);
      const storedList = normStringList(existing?.[field]);
      const isRedactedEcho = !isCreate && !actor.sections.B.view && nextList.length === 0;
      if (!isRedactedEcho && JSON.stringify(nextList) !== JSON.stringify(storedList)) {
        if (!(actor.sections.B.edit || (isCreate && actor.sections.B.create))) {
          throw new PromotionsAccessError(403, "You do not have permission to edit Part B Approval.");
        }
        merged[field] = incoming[field];
      }
    }
  }

  if (incoming.selectedApproversForSubmission !== undefined) {
    const storedSel = parseJsonSafe<any[]>(existing?.selectedApproversForSubmission, []);
    const incSel = parseJsonSafe<any[]>(incoming.selectedApproversForSubmission, []);
    const isRedactedEcho = !isCreate && !actor.sections.B.view && incSel.length === 0;
    if (!isRedactedEcho && !canonicalEq(storedSel, incSel)) {
      if (!(actor.sections.B.edit || actor.sections.A4.edit || actor.allEdit || (isCreate && actor.allCreate))) {
        throw new PromotionsAccessError(403, "You do not have permission to change selected approvers.");
      }
      merged.selectedApproversForSubmission =
        typeof incoming.selectedApproversForSubmission === "string"
          ? incoming.selectedApproversForSubmission
          : JSON.stringify(incSel);
    }
  }

  if (incoming.approvalData !== undefined) {
    const storedAppr = parseJsonSafe<Array<Record<string, any>>>(existing?.approvalData, []);
    const incAppr = parseJsonSafe<Array<Record<string, any>>>(incoming.approvalData, []);
    const isRedactedEcho = !isCreate && !actor.sections.B.view && incAppr.length === 0;
    if (!isRedactedEcho) {
      const diff = diffById(
        storedAppr,
        incAppr,
        (r, i) => normStr(r.id || r.approverUuid) || `idx-${i}`,
        (r) => ({
          id: normStr(r.id || r.approverUuid),
          date: normStr(r.date),
          approver: normStr(r.approver),
          status: normStr(r.status),
          approval: normStr(r.approval),
          comments: normStr(r.comments),
          isFromPartA: Boolean(r.isFromPartA),
        }),
      );
      if (diff.added || diff.modified || diff.deleted) {
        const partAOnly = isApprovalDataPartAOnlyChange(existing?.approvalData, incoming.approvalData);
        if (partAOnly) {
          if (!(actor.sections.A4.edit || actor.allEdit || (isCreate && actor.allCreate))) {
            throw new PromotionsAccessError(403, "You do not have permission to submit Part A for approval.");
          }
        } else {
          if (diff.added && !actor.sections.B.create) {
            throw new PromotionsAccessError(403, "You do not have permission to add entries in Part B Approval.");
          }
          if (diff.modified && !actor.sections.B.edit) {
            throw new PromotionsAccessError(403, "You do not have permission to edit Part B Approval.");
          }
          if (diff.deleted && !actor.sections.B.delete) {
            throw new PromotionsAccessError(403, "You do not have permission to delete entries in Part B Approval.");
          }
        }
        merged.approvalData =
          typeof incoming.approvalData === "string" ? incoming.approvalData : JSON.stringify(incAppr);
      }
    }
  }

  // ---- Part C Execution (View + Edit only; Create/Delete do not apply) ----
  for (const field of ["selectedPosition", "vesselAssigned", "promotionDate", "partCNotes"] as const) {
    if (incoming[field] !== undefined) {
      const nextVal = normStr(incoming[field]);
      const storedVal = normStr(existing?.[field]);
      const isRedactedEcho = !isCreate && !actor.sections.C.view && nextVal === "";
      if (!isRedactedEcho && nextVal !== storedVal) {
        if (!actor.sections.C.edit) {
          throw new PromotionsAccessError(403, "You do not have permission to edit Part C Execution.");
        }
        merged[field] = incoming[field];
      }
    }
  }

  // ---- Status & Lock ----
  if (incoming.status !== undefined) {
    const nextStatus = normStatus(incoming.status);
    const prevStatus = normStatus(existing?.status ?? "draft");
    if (isCreate) {
      if (nextStatus === "approved" && !actor.sections.B.edit) {
        throw new PromotionsAccessError(403, "You do not have permission to approve Part B.");
      }
      if (nextStatus === "completed" && !actor.sections.C.edit) {
        throw new PromotionsAccessError(403, "You do not have permission to complete Part C Execution.");
      }
      merged.status = incoming.status;
    } else if (nextStatus !== prevStatus) {
      if (nextStatus === "approved") {
        if (!actor.sections.B.edit) {
          throw new PromotionsAccessError(403, "You do not have permission to approve Part B.");
        }
      } else if (nextStatus === "completed") {
        if (!actor.sections.C.edit) {
          throw new PromotionsAccessError(403, "You do not have permission to complete Part C Execution.");
        }
      } else if (!actor.allEdit) {
        throw new PromotionsAccessError(403, "You do not have permission to change the review status.");
      }
      merged.status = incoming.status;
    }
  }

  if (incoming.isLockForm !== undefined) {
    const nextLock = Boolean(incoming.isLockForm);
    const prevLock = Boolean(existing?.isLockForm);
    if (isCreate) {
      merged.isLockForm = nextLock;
    } else if (nextLock !== prevLock) {
      if (!actor.allEdit) {
        throw new PromotionsAccessError(403, "You do not have permission to change form lock state.");
      }
      merged.isLockForm = nextLock;
    }
  }

  // ---- Checklist (safe point-by-point merge; never replaces the whole checklist) ----
  if (incoming.checklistProgressData !== undefined) {
    const storedChecklist = parseJsonSafe<any>(existing?.checklistProgressData, { sections: [] });
    const incChecklist = parseJsonSafe<any>(incoming.checklistProgressData, { sections: [] });
    const storedSections: Array<Record<string, any>> = Array.isArray(storedChecklist?.sections)
      ? storedChecklist.sections
      : [];
    const incSections: Array<Record<string, any>> = Array.isArray(incChecklist?.sections)
      ? incChecklist.sections
      : [];

    if (!actor.checklist.checklist.view) {
      const isRedactedEcho =
        !isCreate && (incChecklist?.restricted === true || incSections.length === 0);
      if (!isRedactedEcho) {
        throw new PromotionsAccessError(403, "You do not have permission to access the promotion checklist.");
      }
      // Preserve stored checklist untouched (do not set merged.checklistProgressData).
    } else {
      const mergedChecklist = mergeAndEnforceChecklistPointByPoint(
        storedSections,
        incSections,
        incChecklist?.progress ?? storedChecklist?.progress,
        actor,
        verifierContext ?? null,
      );
      if (mergedChecklist.changed && !isCreate && isReviewChecklistLocked(existing)) {
        throw new PromotionsAccessError(
          403,
          "This promotion review is locked and its checklist cannot be edited.",
        );
      }
      if (mergedChecklist.changed || (isCreate && incSections.length > 0)) {
        merged.checklistProgressData = JSON.stringify(mergedChecklist.payload);
      }
    }
  }

  return merged;
}

function mergeAndEnforceChecklistPointByPoint(
  storedSections: Array<Record<string, any>>,
  incSections: Array<Record<string, any>>,
  progressMeta: any,
  actor: PromotionsActorPermissions,
  verifierContext: VerifierContext | null,
): { changed: boolean; payload: Record<string, any> } {
  // Index stored sections and points so untouched stored points are NEVER dropped.
  const sectionOrder: string[] = [];
  const storedSectionMap = new Map<string, Record<string, any>>();
  for (const s of storedSections) {
    const sid = normStr(s?.id);
    if (!sid) continue;
    if (!storedSectionMap.has(sid)) sectionOrder.push(sid);
    storedSectionMap.set(sid, s);
  }
  const incSectionMap = new Map<string, Record<string, any>>();
  for (const s of incSections) {
    const sid = normStr(s?.id);
    if (!sid) continue;
    if (!storedSectionMap.has(sid) && !incSectionMap.has(sid)) sectionOrder.push(sid);
    incSectionMap.set(sid, s);
  }

  let anyChanged = false;
  const mergedSections: Array<Record<string, any>> = [];

  for (const sid of sectionOrder) {
    const storedSec = storedSectionMap.get(sid);
    const incSec = incSectionMap.get(sid);

    const storedPts: Array<Record<string, any>> = Array.isArray(storedSec?.assessmentPoints)
      ? storedSec!.assessmentPoints
      : [];
    const incPts: Array<Record<string, any>> = Array.isArray(incSec?.assessmentPoints)
      ? incSec!.assessmentPoints
      : [];

    const pointOrder: string[] = [];
    const storedPtMap = new Map<string, Record<string, any>>();
    for (const p of storedPts) {
      const pid = normStr(p?.id);
      if (!pid) continue;
      if (!storedPtMap.has(pid)) pointOrder.push(pid);
      storedPtMap.set(pid, p);
    }
    const incPtMap = new Map<string, Record<string, any>>();
    for (const p of incPts) {
      const pid = normStr(p?.id);
      if (!pid) continue;
      if (!storedPtMap.has(pid) && !incPtMap.has(pid)) pointOrder.push(pid);
      incPtMap.set(pid, p);
    }

    const mergedPoints: Array<Record<string, any>> = [];

    for (const pid of pointOrder) {
      const storedPt = storedPtMap.get(pid);
      const incPt = incPtMap.get(pid);

      // Point omitted from incoming payload -> preserve stored point verbatim (safe merge).
      if (!incPt && storedPt) {
        mergedPoints.push(storedPt);
        continue;
      }

      const basePt = storedPt ?? {
        id: pid,
        text: incPt?.text ?? "",
        completed: false,
        verifications: [],
        comments: [],
        attachments: [],
      };

      // 1. Completed tick (Part B — Completed & attachments: Edit)
      const storedCompleted = Boolean(basePt.completed);
      const incCompleted = Boolean(incPt!.completed);
      let mergedCompleted = storedCompleted;
      if (!actor.checklist.completed.view) {
        // Client saw redacted false; trying to tick completed is forbidden, otherwise preserve stored tick.
        if (incCompleted) {
          throw new PromotionsAccessError(
            403,
            "You do not have permission to edit checklist Completed status.",
          );
        }
      } else if (incCompleted !== storedCompleted) {
        if (!actor.checklist.completed.edit) {
          throw new PromotionsAccessError(
            403,
            "You do not have permission to edit checklist Completed status.",
          );
        }
        mergedCompleted = incCompleted;
        anyChanged = true;
      }

      // 2. Attachments (Part B — Completed & attachments: Create / Delete)
      const storedAtts: Array<Record<string, any>> = Array.isArray(basePt.attachments)
        ? basePt.attachments
        : [];
      const incAtts: Array<Record<string, any>> = Array.isArray(incPt!.attachments)
        ? incPt!.attachments.filter((a: any) => !a?.isDeleted)
        : [];
      let mergedAttachments = storedAtts;
      if (!actor.checklist.completed.view) {
        if (incAtts.length > 0) {
          throw new PromotionsAccessError(
            403,
            "You do not have permission to manage checklist attachments.",
          );
        }
      } else {
        const storedAttKeys = new Set(storedAtts.map(attachmentKey).filter(Boolean));
        const incAttKeys = new Set(incAtts.map(attachmentKey).filter(Boolean));
        const addedAtts = incAtts.filter((a) => {
          const k = attachmentKey(a);
          return Boolean(a?.data) || !k || !storedAttKeys.has(k);
        });
        const removedAtts = storedAtts.filter((a) => {
          const k = attachmentKey(a);
          return k && !incAttKeys.has(k);
        });
        if (addedAtts.length > 0 && !actor.checklist.completed.create) {
          throw new PromotionsAccessError(
            403,
            "You do not have permission to upload checklist attachments.",
          );
        }
        if (removedAtts.length > 0 && !actor.checklist.completed.delete) {
          throw new PromotionsAccessError(
            403,
            "You do not have permission to delete checklist attachments.",
          );
        }
        if (addedAtts.length > 0 || removedAtts.length > 0) {
          mergedAttachments = incAtts;
          anyChanged = true;
        }
      }

      // 3. Verifications (Part B — Verify: Create / Delete; Edit never applies)
      const storedVers: Array<Record<string, any>> = Array.isArray(basePt.verifications)
        ? basePt.verifications
        : [];
      const incVers: Array<Record<string, any>> = Array.isArray(incPt!.verifications)
        ? incPt!.verifications
        : [];
      let mergedVerifications = storedVers;
      const addedVerificationIds = new Set<string>();
      const removedVerificationIds = new Set<string>();
      const stampedAddedVerifications = new Map<string, ChecklistVerificationRecord>();

      if (!actor.checklist.verify.view) {
        if (incVers.length > 0) {
          throw new PromotionsAccessError(
            403,
            "You do not have permission to manage checklist verifications.",
          );
        }
      } else {
        const storedVerMap = new Map(storedVers.map((v) => [normStr(v?.id), v]));
        const incVerMap = new Map(incVers.map((v) => [normStr(v?.id), v]));

        // Validate removals first so cancel checks run cleanly.
        for (const [vid, prevV] of storedVerMap.entries()) {
          if (!incVerMap.has(vid)) {
            if (!actor.checklist.verify.delete) {
              throw new PromotionsAccessError(
                403,
                "You do not have permission to cancel checklist verifications.",
              );
            }
            if (isLegacyVerification(prevV)) {
              throw new PromotionsAccessError(
                403,
                "Legacy verifications recorded before login tracking cannot be cancelled.",
              );
            }
            const cancelAllowed = verifierContext
              ? canCancelVerification(prevV, verifierContext)
              : Boolean(
                  actor.actorUuid &&
                    normStr(prevV?.verifierUserUuid) === normStr(actor.actorUuid),
                );
            if (!cancelAllowed) {
              throw new PromotionsAccessError(
                403,
                "You can only cancel your own verifications from your current tenure.",
              );
            }
            if (vid) removedVerificationIds.add(vid);
            anyChanged = true;
          }
        }

        // Start with surviving stored verifications (preserving stored provenance verbatim).
        const nextVerifications: Array<Record<string, any>> = [];
        for (const incV of incVers) {
          const vid = normStr(incV?.id);
          const prevV = storedVerMap.get(vid);
          if (prevV) {
            if (!canonicalEq(normalizeVerification(prevV), normalizeVerification(incV))) {
              throw new PromotionsAccessError(
                403,
                "Checklist verifications cannot be edited in place.",
              );
            }
            nextVerifications.push(prevV);
          }
        }

        // Process newly added verifications: stamp authoritative provenance from session, refuse duplicates.
        for (const incV of incVers) {
          const vid = normStr(incV?.id);
          if (storedVerMap.has(vid)) continue;
          if (!actor.checklist.verify.create) {
            throw new PromotionsAccessError(
              403,
              "You do not have permission to verify checklist points.",
            );
          }

          const now = new Date();
          const verifiedAt = now.toISOString();
          const formattedDate = formatVerificationDateUtc(now);
          let stamped: ChecklistVerificationRecord;

          if (verifierContext) {
            const isShip = verifierContext.userType === "Ship";
            const positionLabel =
              normStr(verifierContext.designation) ||
              normStr(verifierContext.roleName) ||
              "Unknown Position";

            let displayName: string;
            let typedName: string | null = null;
            let onboardName: string | null = null;
            let resolvedAssignUuid: string | null = null;
            let resolvedCrewUuid: string | null = null;
            let resolvedMatchStatus = verifierContext.onboardMatchStatus;
            let resolvedTenureKey = verifierContext.verifierTenureKey;

            if (isShip) {
              const holders = Array.isArray(verifierContext.onboardHolders)
                ? verifierContext.onboardHolders
                : verifierContext.onboardMatchStatus === "matched" && verifierContext.verifierAssignmentUuid
                  ? [
                      {
                        assignUuid: verifierContext.verifierAssignmentUuid,
                        crewUuid: verifierContext.verifierCrewUuid ?? "",
                        fullName: verifierContext.onboardVerifierName ?? "",
                      },
                    ]
                  : [];

              if (holders.length > 0) {
                const requestedAssignUuid = normStr(incV?.verifierAssignmentUuid);
                const selectedHolder = requestedAssignUuid
                  ? holders.find((h) => normStr(h.assignUuid) === requestedAssignUuid)
                  : holders.length === 1
                    ? holders[0]
                    : undefined;

                if (!selectedHolder) {
                  throw new PromotionsAccessError(
                    400,
                    requestedAssignUuid
                      ? "Selected verifier is not currently signed on in this position on this vessel."
                      : "Please select your name from the onboard crew list before verifying.",
                  );
                }

                resolvedAssignUuid = normStr(selectedHolder.assignUuid);
                resolvedCrewUuid = normStr(selectedHolder.crewUuid) || null;
                onboardName = normStr(selectedHolder.fullName) || null;
                displayName = onboardName || "Unknown User";
                typedName = null;
                resolvedMatchStatus = "matched";
                resolvedTenureKey = resolvedAssignUuid;
              } else {
                const incomingTyped = normStr(incV?.typedVerifierName ?? incV?.verifierName);
                if (!incomingTyped) {
                  throw new PromotionsAccessError(
                    400,
                    "Please enter your name in Verifier Information before verifying.",
                  );
                }
                displayName = incomingTyped;
                typedName = incomingTyped;
                onboardName = null;
                resolvedAssignUuid = null;
                resolvedCrewUuid = null;
                resolvedMatchStatus = "no_match";
                resolvedTenureKey = verifierContext.verifierTenureKey;
              }
            } else {
              displayName =
                normStr(verifierContext.officeName) ||
                normStr(verifierContext.verifierLogin) ||
                "Office User";
              resolvedMatchStatus = "office";
              resolvedTenureKey = verifierContext.verifierTenureKey;
            }

            stamped = {
              id: vid || `verify-${now.getTime()}`,
              verifierName: displayName,
              rank: positionLabel,
              date: formattedDate,
              verifierUserUuid: verifierContext.verifierUserUuid,
              verifierLogin: verifierContext.verifierLogin,
              verifierUserType: verifierContext.rawUserType,
              verifierRoleId: verifierContext.roleId,
              verifierRoleName: verifierContext.roleName,
              verifierDesignation: verifierContext.designation,
              vesselUuid: isShip ? verifierContext.vesselUuid : null,
              vesselName: isShip ? verifierContext.vesselName : null,
              seafarerAssignmentUuid: verifierContext.seafarerAssignmentUuid,
              verifiedAt,
              verifierAssignmentUuid: isShip ? resolvedAssignUuid : null,
              verifierCrewUuid: isShip ? resolvedCrewUuid : null,
              onboardVerifierName: isShip ? onboardName : null,
              typedVerifierName: isShip ? typedName : null,
              onboardMatchStatus: resolvedMatchStatus,
              nameDiffersFromOnboard: false,
              verifierTenureKey: resolvedTenureKey,
            };
          } else {
            // Minimal fallback when called directly in unit tests without DB verifierContext.
            stamped = {
              id: vid || `verify-${now.getTime()}`,
              verifierName: normStr(incV?.verifierName) || "Unknown User",
              rank: normStr(incV?.rank) || normStr(actor.roleName) || "Unknown Position",
              date: formattedDate,
              verifierUserUuid: actor.actorUuid,
              verifierLogin: actor.actorLogin,
              verifierUserType: actor.isShipUser ? "Ship" : "Office",
              verifierRoleId: actor.roleId,
              verifierRoleName: actor.roleName,
              verifierDesignation: actor.roleName,
              vesselUuid: null,
              vesselName: null,
              seafarerAssignmentUuid: "between_contracts",
              verifiedAt,
              verifierAssignmentUuid: null,
              verifierCrewUuid: null,
              onboardVerifierName: null,
              typedVerifierName: actor.isShipUser ? normStr(incV?.verifierName) || null : null,
              onboardMatchStatus: actor.isShipUser ? "no_match" : "office",
              nameDiffersFromOnboard: false,
              verifierTenureKey: actor.actorUuid,
            };
          }

          if (isDuplicateVerification(nextVerifications, stamped)) {
            throw new PromotionsAccessError(
              409,
              "You have already verified this assessment point for the seafarer's current assignment.",
            );
          }

          nextVerifications.push(stamped);
          if (vid) {
            addedVerificationIds.add(vid);
            stampedAddedVerifications.set(vid, stamped);
          }
          anyChanged = true;
        }

        if (addedVerificationIds.size > 0 || removedVerificationIds.size > 0) {
          mergedVerifications = nextVerifications;
        }
      }

      // 4. Comments (Part B — Comments: Create / Edit own / Delete own; pre-Stage-2 authorless comments are read-only)
      const storedComments: Array<Record<string, any>> = Array.isArray(basePt.comments)
        ? basePt.comments
        : [];
      const incComments: Array<Record<string, any>> = Array.isArray(incPt!.comments)
        ? incPt!.comments
        : [];
      let mergedComments = [...storedComments];

      if (!actor.checklist.comments.view) {
        // Ignore only paired empty verification comment placeholders created/removed alongside Verify actions.
        const nonPlaceholderIncoming = incComments.filter(
          (c) =>
            !(
              normStr(c?.verificationId) &&
              addedVerificationIds.has(normStr(c?.verificationId)) &&
              !normStr(c?.text)
            ),
        );
        if (nonPlaceholderIncoming.length > 0) {
          throw new PromotionsAccessError(
            403,
            "You do not have permission to manage checklist comments.",
          );
        }
        // Keep stored comments intact; sync paired empty placeholders for added/cancelled verifications.
        if (removedVerificationIds.size > 0) {
          mergedComments = mergedComments.filter(
            (c) =>
              !(
                normStr(c?.verificationId) &&
                removedVerificationIds.has(normStr(c?.verificationId)) &&
                !normStr(c?.text)
              ),
          );
        }
        for (const c of incComments) {
          const linkedVid = normStr(c?.verificationId);
          if (
            linkedVid &&
            addedVerificationIds.has(linkedVid) &&
            !normStr(c?.text)
          ) {
            const stampedVer = stampedAddedVerifications.get(linkedVid);
            mergedComments.push({
              ...c,
              ...(stampedVer
                ? {
                    userName: stampedVer.verifierName,
                    rank: stampedVer.rank,
                    date: stampedVer.date,
                  }
                : {}),
              authorUserUuid: actor.actorUuid,
              authorLogin: actor.actorLogin,
            });
          }
        }
      } else {
        const storedCommentMap = new Map(storedComments.map((c) => [normStr(c?.id), c]));
        const incCommentMap = new Map(incComments.map((c) => [normStr(c?.id), c]));
        const nextComments: Array<Record<string, any>> = [];
        let commentsChanged = false;

        for (const incC of incComments) {
          const cid = normStr(incC?.id);
          const prevC = storedCommentMap.get(cid);
          if (!prevC) {
            const linkedVid = normStr(incC?.verificationId);
            const isEmptyVerificationPlaceholder =
              Boolean(linkedVid) &&
              addedVerificationIds.has(linkedVid) &&
              !normStr(incC?.text);
            if (!isEmptyVerificationPlaceholder && !actor.checklist.comments.create) {
              throw new PromotionsAccessError(
                403,
                "You do not have permission to add checklist comments.",
              );
            }
            const stampedVer = isEmptyVerificationPlaceholder
              ? stampedAddedVerifications.get(linkedVid)
              : undefined;
            // Server always stamps author identity from authenticated login.
            nextComments.push({
              ...incC,
              ...(stampedVer
                ? {
                    userName: stampedVer.verifierName,
                    rank: stampedVer.rank,
                    date: stampedVer.date,
                  }
                : {}),
              authorUserUuid: actor.actorUuid,
              authorLogin: actor.actorLogin,
            });
            commentsChanged = true;
          } else {
            const isLegacyEmptyPlaceholderLinkOnly =
              normStr(prevC?.text) === "" &&
              normStr(incC?.text) === "" &&
              !normStr(prevC?.verificationId);
            const modified =
              !isLegacyEmptyPlaceholderLinkOnly &&
              !canonicalEq(
                normalizeChecklistCommentComparable(prevC),
                normalizeChecklistCommentComparable(incC),
              );
            if (modified) {
              if (!actor.checklist.comments.edit) {
                throw new PromotionsAccessError(
                  403,
                  "You do not have permission to edit checklist comments.",
                );
              }
              if (!hasRecordedAuthor(prevC)) {
                throw new PromotionsAccessError(
                  403,
                  "Legacy checklist comments without a recorded author are read-only.",
                );
              }
              if (!isOwnedByActor(prevC, actor)) {
                throw new PromotionsAccessError(
                  403,
                  "You can only edit your own checklist comments.",
                );
              }
              nextComments.push({
                ...prevC,
                text: incC.text,
                authorUserUuid: prevC.authorUserUuid,
                authorLogin: prevC.authorLogin,
              });
              commentsChanged = true;
            } else {
              // Unchanged comment: preserve stored author metadata verbatim.
              nextComments.push(prevC);
            }
          }
        }

        for (const [cid, prevC] of storedCommentMap.entries()) {
          if (!incCommentMap.has(cid)) {
            const isRemovedEmptyVerificationPlaceholder =
              isLegacyEmptyPlaceholderForRemovedVerification(prevC, removedVerificationIds);
            if (!isRemovedEmptyVerificationPlaceholder) {
              if (!actor.checklist.comments.delete) {
                throw new PromotionsAccessError(
                  403,
                  "You do not have permission to delete checklist comments.",
                );
              }
              if (!hasRecordedAuthor(prevC)) {
                throw new PromotionsAccessError(
                  403,
                  "Legacy checklist comments without a recorded author are read-only.",
                );
              }
              if (!isOwnedByActor(prevC, actor)) {
                throw new PromotionsAccessError(
                  403,
                  "You can only delete your own checklist comments.",
                );
              }
            }
            commentsChanged = true;
          }
        }

        if (commentsChanged) {
          mergedComments = nextComments;
          anyChanged = true;
        }
      }

      if (!storedPt) anyChanged = true;

      mergedPoints.push({
        id: pid,
        text: incPt!.text ?? basePt.text ?? "",
        completed: mergedCompleted,
        verifications: mergedVerifications,
        comments: mergedComments,
        attachments: mergedAttachments,
      });
    }

    mergedSections.push({
      id: sid,
      title: incSec?.title ?? storedSec?.title ?? "",
      assessmentPoints: mergedPoints,
    });
  }

  return {
    changed: anyChanged,
    payload: {
      sections: mergedSections,
      ...(progressMeta ? { progress: progressMeta } : {}),
    },
  };
}
