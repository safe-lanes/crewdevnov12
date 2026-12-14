import { getTableColumns, sql, type SQL } from "drizzle-orm";
import { getDb } from "../../db";
import { vesselPlanningV2 } from "../../../../shared/v2/vessel/schema";
import { oilMajorRules } from "../../../../shared/schema";
import {
  rotationArchiveV2,
  rotationDraftRanksV2,
  rotationEntriesV2,
} from "../../../../shared/v2/rotation/schema";

/**
 * Rank ID conversion, Stage 4: Vessel Planning and Rotation Planning records read with rank
 * names taken live from Rank Master through their saved codes (a position number such as
 * 3rd Officer_2 is kept). Each result has the same fields as before, so every existing
 * reader keeps working. Names without a code are returned exactly as saved.
 *
 * The existing rank_id columns of vessel_planning_v2 and rotation_entries_v2 are client
 * values and are not used here; the code is rank_code (kept by a database trigger).
 */
const live = (name: unknown, code: unknown): SQL<string> =>
  sql<string>`rank_live_text(${name}, ${code})`;

export const liveVesselPlanningColumns = {
  ...getTableColumns(vesselPlanningV2),
  rank: live(vesselPlanningV2.rank, vesselPlanningV2.rankCode),
};

export const liveRotationEntryColumns = {
  ...getTableColumns(rotationEntriesV2),
  rank: live(rotationEntriesV2.rank, rotationEntriesV2.rankCode),
};

export const liveRotationDraftRankColumns = {
  ...getTableColumns(rotationDraftRanksV2),
  rankName: live(rotationDraftRanksV2.rankName, rotationDraftRanksV2.rankCode),
};

export const liveRotationArchiveColumns = {
  ...getTableColumns(rotationArchiveV2),
  rank: live(rotationArchiveV2.rank, rotationArchiveV2.rankCode),
};

/**
 * Rank ID conversion, Stage 9: oil major rules read with each rank pair's earlier labels
 * (from rename history) shown as the rank's current label, as the removed rename step would
 * have saved them. Rules are returned exactly as saved when no rank has been renamed.
 */
export const liveOilMajorRuleColumns = {
  ...getTableColumns(oilMajorRules),
  rules: sql<string>`rank_rules_current(${oilMajorRules.rules}::text)`,
};

/** Live rank name expressions for explicit field lists. */
export const liveVesselRankText = {
  planningRank: live(vesselPlanningV2.rank, vesselPlanningV2.rankCode),
  entryRank: live(rotationEntriesV2.rank, rotationEntriesV2.rankCode),
  draftRankName: live(rotationDraftRanksV2.rankName, rotationDraftRanksV2.rankCode),
  archiveRank: live(rotationArchiveV2.rank, rotationArchiveV2.rankCode),
};

/**
 * Finding a position by name: matches the name exactly as saved (as today), or the name as
 * shown now. When the caller's name comes from a record with a code, pass that code so both
 * sides are compared as shown now.
 */
export function rankNameIs(
  nameColumn: unknown,
  codeColumn: unknown,
  value: string,
  valueCode: string | null = null,
): SQL<boolean> {
  return sql<boolean>`(${nameColumn} = ${value} OR rank_live_text(${nameColumn}, ${codeColumn}) = rank_live_text(${value}::text, ${valueCode}::text))`;
}

/**
 * Position names as they are shown now: each value is resolved with the position-aware
 * matching rule (3rd Officer_2 -> rank of "3rd Officer") and returned as its current Rank
 * Master label with the position number kept. Unmatched values come back exactly as given.
 */
export async function toLivePositionNames(
  values: Array<string | null | undefined>,
  db: any = getDb(),
): Promise<Map<string, string>> {
  const distinct = Array.from(new Set(values.filter((v): v is string => typeof v === "string" && v !== "")));
  const result = new Map<string, string>();
  if (distinct.length === 0) return result;
  const rows = await db.execute(sql`
    SELECT v.value, rank_live_text(v.value, resolve_rank_position_code(v.value)) AS live
    FROM unnest(ARRAY[${sql.join(distinct.map((value) => sql`${value}`), sql`, `)}]::text[]) AS v(value)`);
  for (const row of rows.rows as any[]) result.set(row.value, row.live ?? row.value);
  return result;
}

/** Rank Master codes for position names (position-aware matching rule); unmatched = null. */
export async function resolvePositionCodes(
  values: Array<string | null | undefined>,
  db: any = getDb(),
): Promise<Map<string, string | null>> {
  const distinct = Array.from(new Set(values.filter((v): v is string => typeof v === "string" && v.trim() !== "")));
  const result = new Map<string, string | null>();
  if (distinct.length === 0) return result;
  const rows = await db.execute(sql`
    SELECT v.value, resolve_rank_position_code(v.value) AS rank_id
    FROM unnest(ARRAY[${sql.join(distinct.map((value) => sql`${value}`), sql`, `)}]::text[]) AS v(value)`);
  for (const row of rows.rows as any[]) result.set(row.value, row.rank_id ?? null);
  return result;
}
