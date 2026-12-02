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

/**
 * Extra label rules that keep the shared matching rule certain (Rank ID conversion, Stage 1B):
 * a label may not be another rank's official name or an earlier label of another rank, and may
 * not look like a position name (AB_1).
 */
export function assertRankLabelNotReserved(
  label: string,
  ranks: AdmAvailableRankV2[],
  history: { rankId: string; oldLabel: string }[],
  selfRankId?: string | null,
): void {
  const key = rankTextKey(label);
  if (/_\d+$/.test(key)) {
    throw new RankMasterRuleError(`The label "${label.trim()}" cannot end with "_" and a number; that form is used for positions (for example AB_1).`);
  }
  const nameClash = ranks.find((r) => !r.isDeleted && r.rankId !== selfRankId && rankTextKey(r.name) === key);
  if (nameClash) {
    throw new RankMasterRuleError(`The label "${label.trim()}" is the official name of another rank (${nameClash.rankId ?? nameClash.name}).`);
  }
  const earlier = history.find((h) => h.rankId !== selfRankId && rankTextKey(h.oldLabel) === key);
  if (earlier) {
    throw new RankMasterRuleError(`The label "${label.trim()}" was used earlier by another rank (${earlier.rankId}); records saved under it still belong to that rank.`);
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
