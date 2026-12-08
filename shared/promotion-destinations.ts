import { getBaseRank } from "./crew-mapping";

export const promotionRankKey = (rank: string) => getBaseRank(rank || "").trim().toLowerCase();
export const promotionSubmitted = (status?: string | null) =>
  ["submitted", "for approval", "approved", "completed"].includes((status || "").trim().toLowerCase());

function parsed(value: unknown, fallback: any): any {
  if (typeof value !== "string") return value ?? fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}
const filled = (value: unknown) => value != null && String(value).trim() !== "";

/** Generated labels/thresholds/empty checklist points are not saved evidence. */
export function hasPromotionEvidence(review: any): boolean {
  if (!review) return false;
  // Malformed legacy payloads are not proof that a review is empty.
  for (const key of ["criteriaVerifiedStatus", "criteriaMeetsStatus", "cesTestsData",
    "criteriaComments", "trainingNeeds", "approvalData", "selectedApproversForSubmission", "checklistProgressData"]) {
    const raw = review[key];
    if (raw == null || raw === "") continue;
    let value = raw;
    if (typeof raw === "string") {
      try { value = JSON.parse(raw); } catch { return true; }
    }
    if (value == null || typeof value !== "object") return true;
    if (["cesTestsData", "trainingNeeds", "approvalData", "selectedApproversForSubmission"].includes(key)
      && !Array.isArray(value)) return true;
  }
  if (["partANotes", "partBNotes", "partCNotes", "promotionConfirmed", "promotionTiming",
    "promotionDate", "selectedPosition", "vesselAssigned", "selectedVesselTypeForA2_3b"]
    .some(key => filled(review[key]))) return true;
  if (["criteriaVerifiedStatus", "criteriaMeetsStatus"].some(key =>
    Object.values(parsed(review[key], {})).some(filled))) return true;
  if (parsed(review.cesTestsData, []).some((row: any) => !row || typeof row !== "object" || [row.score, row.result, row.date].some(filled))) return true;
  const comments = parsed(review.criteriaComments, {});
  const hasComment = (value: any): boolean => {
    if (typeof value === "string") return filled(value);
    if (!value || typeof value !== "object") return false;
    if (filled(value.text) || filled(value.commentText)) return true;
    return Object.values(value).some(hasComment);
  };
  if (hasComment(comments)) return true;
  if (parsed(review.trainingNeeds, []).some((r: any) => !r || typeof r !== "object" || Object.entries(r)
    .some(([k, v]) => !["id", "trainingRowId"].includes(k) && filled(v)))) return true;
  if (parsed(review.approvalData, []).length || parsed(review.selectedApproversForSubmission, []).length) return true;
  if (review.b2VesselTypes?.length || review.b2FleetGroups?.length) return true;
  const checklist = parsed(review.checklistProgressData, {});
  if (checklist.sections != null && !Array.isArray(checklist.sections)) return true;
  return (checklist.sections || []).some((s: any) => !s || (s.assessmentPoints != null && !Array.isArray(s.assessmentPoints)) ||
    (s.assessmentPoints || []).some((p: any) => !p ||
    p.completed || p.verifications?.length || p.comments?.length || p.attachments?.length));
}

export function destinationChangeReason(review: any): string | null {
  if (promotionSubmitted(review?.status) || review?.formVersionId || review?.formVersionUuid) {
    return "Promotion destination cannot be changed after first submission.";
  }
  if (hasPromotionEvidence(review)) {
    return "Promotion destination is locked because this review contains saved answers or evidence.";
  }
  return null;
}

/** No inferred predecessor is safe for a branch target without a snapshot. */
export function legacyPromotionSource(toRank: string, hierarchies: any[], branchTargets: Set<string>): string | null {
  if (branchTargets.has(promotionRankKey(toRank))) return null;
  const candidates = new Set<string>();
  for (const h of hierarchies) {
    // Inline alternatives change the meaning of adjacency. Never use their
    // current ordering to invent a historical review's missing source snapshot.
    if (Object.values(h.rankPriorities ?? {}).includes("secondary")) continue;
    const path = parsed(h.rankPath, []);
    const index = path.findIndex((r: string) => promotionRankKey(r) === promotionRankKey(toRank));
    if (index > 0) candidates.add(path[index - 1]);
  }
  return candidates.size === 1 ? [...candidates][0] : null;
}
