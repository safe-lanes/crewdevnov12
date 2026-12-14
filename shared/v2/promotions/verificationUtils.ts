/**
 * Shared Stage 3 Promotions verification identity, duplicate, cancel, and progress-counting utilities.
 * Used identically on the server (assembleV1Response, sectionEnforcement) and browser
 * (PromotionChecklistForm, PromotionReviewForm A2.5, PromotionsTable).
 */

export const BETWEEN_CONTRACTS_ASSIGNMENT_KEY = "between_contracts";
export const SHIP_NO_MATCH_TENURE_PREFIX = "ship-no-match:";

export type OnboardMatchStatus = "matched" | "no_match" | "office";

export interface ChecklistVerificationRecord {
  id: string;
  verifierName: string;
  rank?: string;
  date: string;
  // Stage 3 server-stamped provenance fields (absent on legacy verifications)
  verifierUserUuid?: string | null;
  verifierLogin?: string | null;
  verifierUserType?: string | null;
  verifierRoleId?: string | null;
  verifierRoleName?: string | null;
  verifierDesignation?: string | null;
  vesselUuid?: string | null;
  vesselName?: string | null;
  seafarerAssignmentUuid?: string | null;
  verifiedAt?: string | null;
  verifierAssignmentUuid?: string | null;
  verifierCrewUuid?: string | null;
  onboardVerifierName?: string | null;
  typedVerifierName?: string | null;
  onboardMatchStatus?: OnboardMatchStatus | null;
  nameDiffersFromOnboard?: boolean | null;
  verifierTenureKey?: string | null;
}

export interface OnboardVerifierHolder {
  assignUuid: string;
  crewUuid: string;
  fullName: string;
}

export interface VerifierContext {
  userType: "Ship" | "Office";
  rawUserType: string;
  verifierUserUuid: string | null;
  verifierLogin: string | null;
  roleId: string | null;
  roleName: string;
  designation: string;
  officeName: string | null;
  vesselUuid: string | null;
  vesselName: string | null;
  seafarerAssignmentUuid: string; // active assign_uuid or "between_contracts"
  onboardMatchStatus: OnboardMatchStatus;
  verifierAssignmentUuid: string | null;
  verifierCrewUuid: string | null;
  onboardVerifierName: string | null;
  verifierTenureKey: string | null;
  onboardHolders?: OnboardVerifierHolder[];
}

export interface DuplicateCandidate {
  verifierUserUuid?: string | null;
  verifierTenureKey?: string | null;
  seafarerAssignmentUuid?: string | null;
  onboardMatchStatus?: OnboardMatchStatus | null;
}

export interface ChecklistProgressResult {
  completedVerifications: number;
  totalRequired: number;
  percentage: number;
  thresholdPercent: number;
  meetsThreshold: boolean;
}

export interface ChecklistAssessmentPointLike {
  id: string;
  verifications?: ChecklistVerificationRecord[] | null;
}

export interface ChecklistSectionLike {
  id: string;
  assessmentPoints?: ChecklistAssessmentPointLike[] | null;
}

export interface ParsedChecklistData {
  sections: ChecklistSectionLike[];
  preCalculatedProgress: ChecklistProgressResult | null;
}

function normStr(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

export function isLegacyVerification(
  v: Partial<ChecklistVerificationRecord> | null | undefined,
): boolean {
  return !normStr(v?.verifierUserUuid);
}

export function isNoMatchShipVerification(
  v: Partial<ChecklistVerificationRecord> | DuplicateCandidate | null | undefined,
): boolean {
  if (!v) return false;
  if (v.onboardMatchStatus === "no_match") return true;
  const tenure = normStr(v.verifierTenureKey);
  return tenure.startsWith(SHIP_NO_MATCH_TENURE_PREFIX);
}

export function getVerificationTenureKey(
  v: Partial<ChecklistVerificationRecord> | DuplicateCandidate | null | undefined,
): string {
  if (!v) return "";
  const explicit = normStr(v.verifierTenureKey);
  if (explicit) return explicit;
  const assignUuid = normStr((v as Partial<ChecklistVerificationRecord>).verifierAssignmentUuid);
  if (assignUuid) return assignUuid;
  if (v.onboardMatchStatus === "no_match") {
    const vesselUuid = normStr((v as Partial<ChecklistVerificationRecord>).vesselUuid) || "unknown";
    return `${SHIP_NO_MATCH_TENURE_PREFIX}${vesselUuid}`;
  }
  return normStr(v.verifierUserUuid);
}

export function getVerificationSeafarerAssignmentKey(
  v: Partial<ChecklistVerificationRecord> | DuplicateCandidate | null | undefined,
): string {
  const key = normStr(v?.seafarerAssignmentUuid);
  return key || BETWEEN_CONTRACTS_ASSIGNMENT_KEY;
}

/**
 * Duplicate rule:
 * - Same login (verifierUserUuid) + same verifier tenure + same seafarer assignment => duplicate.
 * - No-match loophole guard: when the candidate is a Ship verification with no unique onboard match
 *   (onboardMatchStatus === "no_match"), refuse if the same login already has ANY accepted
 *   verification on that point for the same seafarer assignment, regardless of its tenure key.
 * - Legacy verifications (no verifierUserUuid) never block tracked verifications.
 */
export function isDuplicateVerification(
  existingVerifications: Array<Partial<ChecklistVerificationRecord>> | null | undefined,
  candidate: DuplicateCandidate | null | undefined,
): boolean {
  if (!existingVerifications || existingVerifications.length === 0 || !candidate) return false;
  const candUser = normStr(candidate.verifierUserUuid);
  if (!candUser) return false;
  const candSeafarerAssign = getVerificationSeafarerAssignmentKey(candidate);
  const candTenure = getVerificationTenureKey(candidate);
  const candIsNoMatch = isNoMatchShipVerification(candidate);

  for (const existing of existingVerifications) {
    if (isLegacyVerification(existing)) continue;
    const exUser = normStr(existing.verifierUserUuid);
    if (exUser !== candUser) continue;
    const exSeafarerAssign = getVerificationSeafarerAssignmentKey(existing);
    if (exSeafarerAssign !== candSeafarerAssign) continue;

    if (candIsNoMatch) {
      return true;
    }
    const exTenure = getVerificationTenureKey(existing);
    if (exTenure === candTenure) {
      return true;
    }
  }
  return false;
}

/**
 * Cancel own verification:
 * - Legacy verifications cannot be cancelled.
 * - Allowed only when same login (verifierUserUuid) AND same verifier tenure (verifierTenureKey).
 */
export function canCancelVerification(
  verification: Partial<ChecklistVerificationRecord> | null | undefined,
  actorContext:
    | Pick<VerifierContext, "verifierUserUuid" | "verifierTenureKey" | "onboardHolders">
    | null
    | undefined,
): boolean {
  if (!verification || !actorContext) return false;
  if (isLegacyVerification(verification)) return false;
  const actorUuid = normStr(actorContext.verifierUserUuid);
  if (!actorUuid) return false;
  if (normStr(verification.verifierUserUuid) !== actorUuid) return false;

  const verTenure = getVerificationTenureKey(verification);
  if (!verTenure) return false;

  const actorTenure = normStr(actorContext.verifierTenureKey);
  if (actorTenure) {
    return verTenure === actorTenure;
  }

  // During a handover overlap on the server, verifierTenureKey is null and onboardHolders lists all current holders.
  if (Array.isArray(actorContext.onboardHolders) && actorContext.onboardHolders.length > 0) {
    return actorContext.onboardHolders.some((h) => normStr(h.assignUuid) === verTenure);
  }

  return false;
}

/**
 * Counts distinct accepted verifications on a single assessment point:
 * - Legacy verifications (without verifierUserUuid) each count as 1.
 * - Tracked verifications are deduplicated under the exact duplicate rule (including the no-match rule).
 */
export function countDistinctAcceptedVerifications(
  verifications: Array<Partial<ChecklistVerificationRecord>> | null | undefined,
): number {
  if (!Array.isArray(verifications) || verifications.length === 0) return 0;
  let count = 0;
  const acceptedTracked: Array<Partial<ChecklistVerificationRecord>> = [];
  for (const v of verifications) {
    if (!v) continue;
    if (isLegacyVerification(v)) {
      count++;
      continue;
    }
    if (!isDuplicateVerification(acceptedTracked, v)) {
      acceptedTracked.push(v);
      count++;
    }
  }
  return count;
}

export function calculateChecklistProgress(
  checklistSections: ChecklistSectionLike[] | null | undefined,
  minChecklistVerifications: number = 0,
  minChecklistCompletionPercent: number = 100,
): ChecklistProgressResult {
  const requiredPerPoint =
    Number.isFinite(minChecklistVerifications) && minChecklistVerifications >= 0
      ? minChecklistVerifications
      : 0;
  const thresholdPercent =
    Number.isFinite(minChecklistCompletionPercent) && minChecklistCompletionPercent >= 0
      ? minChecklistCompletionPercent
      : 100;

  let totalPoints = 0;
  let completedVerifications = 0;

  if (checklistSections && Array.isArray(checklistSections)) {
    for (const section of checklistSections) {
      if (section?.assessmentPoints && Array.isArray(section.assessmentPoints)) {
        for (const point of section.assessmentPoints) {
          totalPoints++;
          const distinctCount = countDistinctAcceptedVerifications(point.verifications);
          completedVerifications += Math.min(distinctCount, requiredPerPoint);
        }
      }
    }
  }

  const totalRequired = totalPoints * requiredPerPoint;
  const percentage =
    totalRequired > 0 ? Math.round((completedVerifications / totalRequired) * 100) : 0;
  const meetsThreshold = percentage >= thresholdPercent;

  return {
    completedVerifications,
    totalRequired,
    percentage,
    thresholdPercent,
    meetsThreshold,
  };
}

export function parseChecklistProgressData(
  checklistProgressData: string | null | undefined,
): ChecklistSectionLike[] {
  if (!checklistProgressData) return [];
  try {
    const parsed = JSON.parse(checklistProgressData);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed.sections) {
      return Array.isArray(parsed.sections) ? parsed.sections : [];
    }
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function parseChecklistDataWithProgress(
  checklistProgressData: string | null | undefined,
): ParsedChecklistData {
  if (!checklistProgressData) {
    return { sections: [], preCalculatedProgress: null };
  }
  try {
    const parsed = JSON.parse(checklistProgressData);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const sections = Array.isArray(parsed.sections) ? parsed.sections : [];
      const preCalculatedProgress = parsed.progress
        ? {
            completedVerifications: parsed.progress.completedVerifications ?? 0,
            totalRequired: parsed.progress.totalRequired ?? 0,
            percentage: parsed.progress.percentage ?? 0,
            thresholdPercent:
              parsed.progress.thresholdPercent ?? parsed.progress.requiredPerPoint ?? 100,
            meetsThreshold:
              parsed.progress.meetsThreshold ??
              parsed.progress.percentage >= (parsed.progress.thresholdPercent ?? 100),
          }
        : null;
      return { sections, preCalculatedProgress };
    }
    return {
      sections: Array.isArray(parsed) ? parsed : [],
      preCalculatedProgress: null,
    };
  } catch {
    return { sections: [], preCalculatedProgress: null };
  }
}

export function calculateChecklistProgressFromJson(
  checklistProgressData: string | null | undefined,
  minChecklistVerifications: number = 1,
  minChecklistCompletionPercent: number = 100,
): ChecklistProgressResult {
  const { sections, preCalculatedProgress } = parseChecklistDataWithProgress(checklistProgressData);
  if (sections && sections.length > 0) {
    return calculateChecklistProgress(
      sections,
      minChecklistVerifications,
      minChecklistCompletionPercent,
    );
  }
  if (preCalculatedProgress) {
    return preCalculatedProgress;
  }
  return calculateChecklistProgress(
    sections,
    minChecklistVerifications,
    minChecklistCompletionPercent,
  );
}
