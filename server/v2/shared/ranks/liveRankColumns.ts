import { getTableColumns, sql } from "drizzle-orm";
import {
  admCompanyRanksV2,
  admPromotionHierarchiesV2,
  admRankGroupsV2,
  admVesselDraftsV2,
  admVesselOrgChartV2,
  admVesselRevisionsV2,
} from "../../../../shared/v2/admin/schema";
import { resolveRankCodes } from "./rankDirectory";

/**
 * Rank ID conversion, Stage 2: Admin rank settings read with names taken live from
 * Rank Master through their saved codes. Each result has the same shape as before
 * (same fields, same JSON text format), so every existing reader keeps working.
 * Names without a code are returned exactly as saved.
 */
const liveLabel = (rankId: unknown) =>
  sql`(SELECT coalesce(nullif(btrim(r.label), ''), r.name) FROM adm_available_ranks_v2 r WHERE r.rank_id = ${rankId} LIMIT 1)`;

export const liveRankGroupColumns = {
  ...getTableColumns(admRankGroupsV2),
  ranks: sql<string>`rank_live_list(${admRankGroupsV2.ranks}, ${admRankGroupsV2.rankCodes})`,
};

export const livePromotionHierarchyColumns = {
  ...getTableColumns(admPromotionHierarchiesV2),
  rankPath: sql<string>`rank_live_list(${admPromotionHierarchiesV2.rankPath}, ${admPromotionHierarchiesV2.rankPathCodes})`,
  // Priority keys must follow the same renames as the displayed hierarchy path.
  rankPriorities: sql<Record<string, "primary" | "secondary"> | null>`CASE
    WHEN ${admPromotionHierarchiesV2.rankPriorities} IS NULL THEN NULL
    ELSE coalesce((SELECT jsonb_object_agg(
      rank_live_text(p.key, resolve_rank_code(p.key)), p.value)
      FROM jsonb_each_text(${admPromotionHierarchiesV2.rankPriorities}) AS p), '{}'::jsonb)
    END`,
};

export const liveCompanyRankColumns = {
  ...getTableColumns(admCompanyRanksV2),
  rank: sql<string>`coalesce(${liveLabel(admCompanyRanksV2.rankId)}, ${admCompanyRanksV2.rank})`,
  role: sql<string | null>`rank_live_position(${admCompanyRanksV2.role}, ${admCompanyRanksV2.rank}, ${liveLabel(admCompanyRanksV2.rankId)})`,
};

export const liveOrgChartColumns = {
  ...getTableColumns(admVesselOrgChartV2),
  rank: sql<string>`coalesce(${liveLabel(admVesselOrgChartV2.rankId)}, ${admVesselOrgChartV2.rank})`,
};

export const liveVesselRevisionColumns = {
  ...getTableColumns(admVesselRevisionsV2),
  revisionData: sql<string>`rank_live_entries(${admVesselRevisionsV2.revisionData})`,
};

export const liveVesselDraftColumns = {
  ...getTableColumns(admVesselDraftsV2),
  draftData: sql<string>`rank_live_entries(${admVesselDraftsV2.draftData})`,
};

const POSITION_SUFFIX = /_\d+$/;

export interface RankListEntry {
  /** Name as returned by the live columns above (current label when it has a code). */
  text: string;
  /** Rank Master code; null for unmatched names and for position names such as AB_2. */
  code: string | null;
}

function parseList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** A saved rank list (names + aligned codes) as comparable entries. */
export function rankListEntries(names: unknown, codes: unknown): RankListEntry[] {
  const codeList = parseList(codes);
  return parseList(names).map((name, index) => {
    const text = String(name).trim();
    const code = codeList[index];
    return { text, code: typeof code === "string" && code && !POSITION_SUFFIX.test(text) ? code : null };
  });
}

/** Rank names as comparable entries, resolved with the shared matching rule. */
export async function resolveRankEntries(names: string[], db?: any): Promise<RankListEntry[]> {
  const trimmed = names.map((name) => String(name ?? "").trim());
  const codes = await resolveRankCodes(trimmed.filter((name) => !POSITION_SUFFIX.test(name)), db);
  return trimmed.map((text) => ({ text, code: POSITION_SUFFIX.test(text) ? null : codes.get(text) ?? null }));
}

/**
 * Same rank: same Rank Master code, or (for names without a code, and as a safety net)
 * the same name. Position names such as AB_2 only ever match by name, so an explicitly
 * listed position keeps its own meaning.
 */
export function sameRank(a: RankListEntry, b: RankListEntry, ignoreCase: boolean): boolean {
  if (a.code && b.code && a.code === b.code) return true;
  return ignoreCase ? a.text.toLowerCase() === b.text.toLowerCase() : a.text === b.text;
}
