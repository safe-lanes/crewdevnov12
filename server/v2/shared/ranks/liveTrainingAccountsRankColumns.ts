import { getTableColumns, sql, type SQL } from "drizzle-orm";
import { getDb } from "../../db";
import { accAdvancesV2, accAllotmentsV2 } from "../../../../shared/v2/accounts/schema";

/**
 * Rank ID conversion, Stage 7: Accounts and Training records read with rank names taken live
 * from Rank Master through their saved codes (kept by database triggers; a position number
 * such as AB_2 is kept). Each result has the same fields as before, so every existing reader
 * keeps working. A row without a code is resolved from its name when read; names that match
 * no single rank are returned exactly as saved.
 */
export const liveRankSql = (name: unknown, code: unknown): SQL<string | null> =>
  sql<string | null>`rank_live_text(${name}, coalesce(${code}, resolve_rank_code(${name})))`;

export const liveAdvanceColumns = {
  ...getTableColumns(accAdvancesV2),
  rank: liveRankSql(accAdvancesV2.rank, accAdvancesV2.rankCode),
};

export const liveAllotmentColumns = {
  ...getTableColumns(accAllotmentsV2),
  rank: liveRankSql(accAllotmentsV2.rank, accAllotmentsV2.rankCode),
};

/**
 * Current Rank Master names for saved rank texts that have no code column (for example a
 * promotion ledger's rank, used for display only). Each value maps to its live name, or to
 * itself when it matches no single rank.
 */
export async function liveRankTexts(
  values: Array<string | null | undefined>,
  db: any = getDb(),
): Promise<Map<string, string>> {
  const distinct = Array.from(new Set(values.filter((v): v is string => typeof v === "string" && v.trim() !== "")));
  const out = new Map<string, string>();
  if (distinct.length === 0) return out;
  const result = await db.execute(sql`
    SELECT v.value, rank_live_text(v.value, resolve_rank_code(v.value)) AS live
    FROM unnest(ARRAY[${sql.join(distinct.map((value) => sql`${value}`), sql`, `)}]::text[]) AS v(value)`);
  for (const row of result.rows as any[]) out.set(row.value, row.live ?? row.value);
  return out;
}

/**
 * Wage ledger lines store the rank code. A few older lines hold a rank name instead (written
 * by payroll runs for promoted crew); for display those are shown by the code their name
 * matches. Codes and names that match no single rank are returned unchanged. Display only:
 * never used for calculations or saved.
 */
export async function withLedgerRankCodes<T extends { rankId: string | null }>(
  rows: T[],
  db: any = getDb(),
): Promise<T[]> {
  const distinct = Array.from(new Set(rows.map((r) => r.rankId).filter((v): v is string => !!v && v.trim() !== "")));
  if (distinct.length === 0) return rows;
  const result = await db.execute(sql`
    SELECT v.value, resolve_rank_code(v.value) AS code
    FROM unnest(ARRAY[${sql.join(distinct.map((value) => sql`${value}`), sql`, `)}]::text[]) AS v(value)`);
  const codes = new Map<string, string>();
  for (const row of result.rows as any[]) if (row.code) codes.set(row.value, row.code);
  return rows.map((r) => (r.rankId && codes.has(r.rankId) && codes.get(r.rankId) !== r.rankId
    ? { ...r, rankId: codes.get(r.rankId)! }
    : r));
}
