/**
 * Shared utility for calculating Promotion Checklist A3 progress
 * Used by: PromotionChecklistForm (A3), PromotionReviewForm (A2.5), PromotionsTable (column)
 * Re-exports from shared/v2/promotions/verificationUtils so browser and server stay in lockstep.
 */

export {
  BETWEEN_CONTRACTS_ASSIGNMENT_KEY,
  SHIP_NO_MATCH_TENURE_PREFIX,
  isLegacyVerification,
  isNoMatchShipVerification,
  getVerificationTenureKey,
  getVerificationSeafarerAssignmentKey,
  isDuplicateVerification,
  canCancelVerification,
  countDistinctAcceptedVerifications,
  calculateChecklistProgress,
  parseChecklistProgressData,
  parseChecklistDataWithProgress,
  calculateChecklistProgressFromJson,
  type OnboardMatchStatus,
  type OnboardVerifierHolder,
  type ChecklistVerificationRecord,
  type VerifierContext,
  type DuplicateCandidate,
  type ChecklistProgressResult,
  type ParsedChecklistData,
} from "@shared/v2/promotions/verificationUtils";
