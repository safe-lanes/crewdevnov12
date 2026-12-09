import { getTableColumns, sql, type SQL } from "drizzle-orm";
import { getDb } from "../../db";
import {
  rhCrewRecordsV2,
  rhDailyRecordsV2,
  rhFixedTasksV2,
  rhNcReportsV2,
} from "../../../../shared/v2/rest-hours/schema";
import { daPersonnelTestedV2 } from "../../../../shared/v2/drugs-alcohol/schema";
import { toLiveRankNames } from "./liveCrewRankColumns";

/**
 * Rank ID conversion, Stage 5: Rest Hours and Drugs & Alcohol records read with rank names
 * taken live from Rank Master through their saved codes (rank_code, kept by a database
 * trigger). Each result has the same fields as before, so every existing reader keeps
 * working. Names without a code are returned exactly as saved.
 *
 * `savedRank` is the name exactly as saved. Server code that copies a rank into another
 * saved record, or compares with rank names from modules that are not converted yet
 * (promotions), uses it so saved names are never changed by this stage.
 */
const live = (name: unknown, code: unknown): SQL<string> =>
  sql<string>`rank_live_text(${name}, ${code})`;

export const liveRhCrewRecordColumns = {
  ...getTableColumns(rhCrewRecordsV2),
  rank: live(rhCrewRecordsV2.rank, rhCrewRecordsV2.rankCode),
  savedRank: rhCrewRecordsV2.rank,
};

export const liveRhDailyRecordColumns = {
  ...getTableColumns(rhDailyRecordsV2),
  rank: live(rhDailyRecordsV2.rank, rhDailyRecordsV2.rankCode),
  savedRank: rhDailyRecordsV2.rank,
};

export const liveRhNcReportColumns = {
  ...getTableColumns(rhNcReportsV2),
  rank: live(rhNcReportsV2.rank, rhNcReportsV2.rankCode),
  savedRank: rhNcReportsV2.rank,
};

export const liveRhFixedTaskColumns = {
  ...getTableColumns(rhFixedTasksV2),
  rank: live(rhFixedTasksV2.rank, rhFixedTasksV2.rankCode),
  savedRank: rhFixedTasksV2.rank,
};

export const liveDaPersonnelTestedColumns = {
  ...getTableColumns(daPersonnelTestedV2),
  rank: sql<string | null>`rank_live_text(${daPersonnelTestedV2.rank}, ${daPersonnelTestedV2.rankCode})`,
  savedRank: daPersonnelTestedV2.rank,
};

/** Live rank name expressions for explicit field lists. */
export const liveRestHoursRankText = {
  daPersonnelRank: sql<string | null>`rank_live_text(${daPersonnelTestedV2.rank}, ${daPersonnelTestedV2.rankCode})`,
};

/**
 * Rank names saved inside JSON text (Rest Hours variable-task crew lists and vessel-record
 * activity-conflict lists): returns the same JSON text with every crew `rank` shown as its
 * current Rank Master label (shared matching rule, including earlier labels). Unmatched
 * names, unreadable JSON and every other value are returned exactly as saved. Key order and
 * all other content are kept.
 */
export async function liveRanksInCrewJson<T extends Record<string, any>>(
  rows: T[],
  field: keyof T,
  db: any = getDb(),
): Promise<T[]> {
  const parsed = rows.map((row) => {
    const text = row[field];
    if (typeof text !== "string" || text === "") return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  });
  const crewLists = parsed.map((doc) =>
    Array.isArray(doc) ? doc : doc && Array.isArray(doc.crew) ? doc.crew : null,
  );
  const names: string[] = [];
  for (const list of crewLists) {
    for (const c of list ?? []) if (c && typeof c.rank === "string") names.push(c.rank);
  }
  if (names.length === 0) return rows;
  const liveNames = await toLiveRankNames(names, db);
  return rows.map((row, i) => {
    const list = crewLists[i];
    if (!list) return row;
    let changed = false;
    for (const c of list) {
      if (c && typeof c.rank === "string") {
        const shown = liveNames.get(c.rank);
        if (shown !== undefined && shown !== c.rank) {
          c.rank = shown;
          changed = true;
        }
      }
    }
    return changed ? { ...row, [field]: JSON.stringify(parsed[i]) } : row;
  });
}

/** The rank name exactly as saved for a record read with the columns above. */
export function savedRankOf(row: { rank?: string | null }): string | null {
  const saved = (row as { savedRank?: string | null }).savedRank;
  return saved !== undefined ? saved : row.rank ?? null;
}

/** True when a name matches the record's rank exactly as saved (as today) or as shown now. */
export function rankMatches(row: { rank?: string | null }, name: string | null | undefined): boolean {
  if (!name) return false;
  return row.rank === name || savedRankOf(row) === name;
}
