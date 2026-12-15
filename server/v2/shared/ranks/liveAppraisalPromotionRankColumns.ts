import { getTableColumns, sql, type SQL } from "drizzle-orm";
import {
  appraisalResultsV2,
  apprAppraiserCommentsV2,
  apprSeafarerCommentsV2,
} from "../../../../shared/v2/appraisals/schema";
import { promotionReviewsV2 } from "../../../../shared/v2/promotions/schema";
import { frmSectionSignatures } from "../../../../shared/v2/forms-engine/schema";
import type { PromotionReviewV2 } from "../../../../shared/v2/promotions/types";

/**
 * Rank ID conversion, Stage 6: Appraisal, Promotion and signed-section records read with
 * rank names taken live from Rank Master through their saved codes (kept by database
 * triggers; a position number such as 3rd Officer_2 is kept). Each result has the same
 * fields as before, so every existing reader keeps working. Names without a code (for
 * example "Primary Appraiser" or a designation) are returned exactly as saved.
 *
 * The saved* fields hold the names exactly as saved. Server code that writes a rank into
 * another record, or keeps a re-saved name unchanged, uses them so saved names are never
 * changed by this stage.
 */
//
// A row without a saved code is resolved from its name when read. This covers older rows
// that the database refuses to update (for example a submitted appraisal or promotion saved
// before form versions were pinned), so the backfill could not give them a code. The lookup
// runs only for rows without a code; names that are not ranks are still shown as saved.
const live = (name: unknown, code: unknown): SQL<string> =>
  sql<string>`rank_live_text(${name}, coalesce(${code}, resolve_rank_code(${name})))`;
const liveOrNull = (name: unknown, code: unknown): SQL<string | null> =>
  sql<string | null>`rank_live_text(${name}, coalesce(${code}, resolve_rank_code(${name})))`;
const livePositionOrNull = (name: unknown, code: unknown): SQL<string | null> =>
  sql<string | null>`rank_live_text(${name}, coalesce(${code}, resolve_rank_position_code(${name})))`;

export const liveAppraisalResultColumns = {
  ...getTableColumns(appraisalResultsV2),
  seafarersRank: liveOrNull(appraisalResultsV2.seafarersRank, appraisalResultsV2.seafarersRankCode),
  savedSeafarersRank: appraisalResultsV2.seafarersRank,
};

export const liveAppraiserCommentColumns = {
  ...getTableColumns(apprAppraiserCommentsV2),
  rank: liveOrNull(apprAppraiserCommentsV2.rank, apprAppraiserCommentsV2.rankCode),
  savedRank: apprAppraiserCommentsV2.rank,
};

export const liveSeafarerCommentColumns = {
  ...getTableColumns(apprSeafarerCommentsV2),
  rank: liveOrNull(apprSeafarerCommentsV2.rank, apprSeafarerCommentsV2.rankCode),
  savedRank: apprSeafarerCommentsV2.rank,
};

export const livePromotionReviewColumns = {
  ...getTableColumns(promotionReviewsV2),
  promotionToRank: live(promotionReviewsV2.promotionToRank, promotionReviewsV2.promotionToRankCode),
  selectedPosition: livePositionOrNull(promotionReviewsV2.selectedPosition, promotionReviewsV2.selectedPositionCode),
  savedPromotionToRank: promotionReviewsV2.promotionToRank,
  savedSelectedPosition: promotionReviewsV2.selectedPosition,
};

/** A promotion review read with the columns above. */
export type LivePromotionReviewV2 = PromotionReviewV2 & {
  savedPromotionToRank: string;
  savedSelectedPosition: string | null;
};

export const liveSectionSignatureColumns = {
  ...getTableColumns(frmSectionSignatures),
  signerRank: liveOrNull(frmSectionSignatures.signerRank, frmSectionSignatures.signerRankCode),
  witnessRank: liveOrNull(frmSectionSignatures.witnessRank, frmSectionSignatures.witnessRankCode),
};

/**
 * The value to save when a client sends back a name it was shown: if it is the record's
 * current live name, the name exactly as saved is kept (so re-saving a form does not
 * rewrite stored names); any other value is saved as sent.
 */
export function keepSavedRank<T extends string | null | undefined>(
  incoming: T,
  shown: string | null | undefined,
  saved: string | null | undefined,
): T | string | null | undefined {
  if (incoming !== undefined && incoming !== null && incoming !== "" && incoming === shown && saved) {
    return saved;
  }
  return incoming;
}

/** keepSavedRank for an appraisal's seafarer rank, given the appraisal as read with the columns above. */
export function keepSavedSeafarersRank<T extends string | null | undefined>(
  incoming: T,
  existing: { seafarersRank?: string | null },
): T | string | null | undefined {
  const saved = (existing as { savedSeafarersRank?: string | null }).savedSeafarersRank;
  return keepSavedRank(incoming, existing.seafarersRank, saved);
}

/** The saved promotion target rank for a review read with the columns above. */
export function savedPromotionToRankOf(review: { promotionToRank?: string | null }): string {
  const saved = (review as { savedPromotionToRank?: string | null }).savedPromotionToRank;
  return (saved !== undefined ? saved : review.promotionToRank) ?? "";
}

/** True when a name matches the review's target rank exactly as saved or as shown now. */
export function promotionToRankMatches(
  review: { promotionToRank?: string | null },
  name: string | null | undefined,
): boolean {
  if (!name) return false;
  return review.promotionToRank === name || savedPromotionToRankOf(review) === name;
}
