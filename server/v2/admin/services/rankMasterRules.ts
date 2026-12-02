import type { AdmAvailableRankV2 } from "../../../../shared/v2/admin/types";

export class RankMasterRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RankMasterRuleError";
  }
}

/** Same comparison as the database's rank_text_key(): trimmed, single spaces, lower case. */
export function rankTextKey(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/** An empty label is saved as the official name, which screens already show today. */
export function labelOrName(label: string | null | undefined, name: string | null | undefined): string {
  return rankTextKey(label) ? (label as string) : (name ?? "").trim();
}

export function assertRankLabelAllowed(label: string, ranks: AdmAvailableRankV2[], selfId?: number): void {
  const key = rankTextKey(label);
  if (!key) throw new RankMasterRuleError("Rank label is required.");
  const clash = ranks.find((r) => !r.isDeleted && r.id !== selfId && rankTextKey(r.label) === key);
  if (clash) {
    throw new RankMasterRuleError(`The label "${label.trim()}" is already used by another rank (${clash.rankId ?? clash.name}).`);
  }
}

export function assertRankCodeUnused(rankId: string, ranks: AdmAvailableRankV2[]): void {
  if (ranks.some((r) => r.rankId === rankId)) {
    throw new RankMasterRuleError(`Rank code ${rankId} is already used by another rank.`);
  }
}

export function assertRankCodeUnchanged(existingRankId: string | null | undefined, requested: string | null | undefined): void {
  if ((existingRankId ?? "").trim() && requested !== existingRankId) {
    throw new RankMasterRuleError("A rank's code cannot be changed.");
  }
}
