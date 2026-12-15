import { sql } from "drizzle-orm";
import { getDb } from "../../db";

/**
 * Rank Master is the single source of truth for rank names (Rank ID conversion).
 * Always read fresh (Rank Master has a few dozen rows), so every server copy shows a
 * rename immediately. Load one directory per request or operation.
 */
export interface RankDirectoryEntry {
  rankId: string;
  name: string;
  label: string;
  isDeleted: boolean;
  sortOrder: number;
}

export interface RankDirectory {
  get(rankId: string | null | undefined): RankDirectoryEntry | undefined;
  /** Current label for a code; otherwise the record's stored text exactly as saved. */
  labelFor(rankId: string | null | undefined, storedText?: string | null): string;
  all(): RankDirectoryEntry[];
}

export async function loadRankDirectory(db: any = getDb()): Promise<RankDirectory> {
  const result = await db.execute(sql`
    SELECT rank_id, name, label, coalesce(is_deleted, false) AS is_deleted, coalesce(sort_order, 0) AS sort_order
    FROM adm_available_ranks_v2
    WHERE btrim(coalesce(rank_id, '')) <> ''`);
  const byCode = new Map<string, RankDirectoryEntry>();
  for (const row of result.rows as any[]) {
    byCode.set(row.rank_id, {
      rankId: row.rank_id,
      name: row.name,
      label: row.label?.trim() ? row.label : row.name,
      isDeleted: row.is_deleted,
      sortOrder: Number(row.sort_order),
    });
  }
  return {
    get: (rankId) => (rankId ? byCode.get(rankId) : undefined),
    labelFor: (rankId, storedText) => (rankId ? byCode.get(rankId)?.label : undefined) ?? storedText ?? "",
    all: () => Array.from(byCode.values()),
  };
}

/** Applies the shared matching rule (resolve_rank_code) to many stored values at once. */
export async function resolveRankCodes(
  values: Array<string | null | undefined>,
  db: any = getDb(),
): Promise<Map<string, string | null>> {
  const distinct = Array.from(new Set(values.filter((v): v is string => typeof v === "string" && v.trim() !== "")));
  const resolved = new Map<string, string | null>();
  if (distinct.length === 0) return resolved;
  const result = await db.execute(sql`
    SELECT v.value, resolve_rank_code(v.value) AS rank_id
    FROM unnest(ARRAY[${sql.join(distinct.map((value) => sql`${value}`), sql`, `)}]::text[]) AS v(value)`);
  for (const row of result.rows as any[]) resolved.set(row.value, row.rank_id ?? null);
  return resolved;
}
