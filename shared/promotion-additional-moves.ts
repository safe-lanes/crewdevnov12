import { promotionRankKey } from "./promotion-destinations";

export type AllowedPromotionChoice = {
  rankUuid: string | null;
  rank: string;
  priority: "primary" | "secondary" | "additional";
};

/** Preserve normal hierarchy order/defaults; exceptions never become Primary. */
export function mergeAdditionalPromotionChoices<T extends AllowedPromotionChoice>(
  normal: T[],
  additional: Array<{ rankUuid: string; rank: string }>,
): AllowedPromotionChoice[] {
  const seen = new Set(normal.map(c => c.rankUuid || promotionRankKey(c.rank)));
  const choices: AllowedPromotionChoice[] = [...normal];
  for (const choice of additional) {
    const key = choice.rankUuid || promotionRankKey(choice.rank);
    if (seen.has(key)) continue;
    seen.add(key);
    choices.push({ ...choice, priority: "additional" });
  }
  return choices;
}

/** A completed event must never suppress a later event to the same destination. */
export function isOpenPromotionReview(review: { status?: string | null; isDeleted?: boolean | null }) {
  return !review.isDeleted && (review.status || "").trim().toLowerCase() !== "completed";
}
