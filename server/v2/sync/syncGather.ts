// Gathers the whole rows of one synced table that are due to be sent, for one
// vessel. Used by the office (ONE_WAY rows for a ship) and by the ship (SHIP_ONLY
// rows for the office): the same rules both ways.
//
// - Scope: the table's own vessel column, or the vessel of its parent row, or
//   everything for a global table. A table scoped any other way is refused.
// - Only rows after the checkpoint, in updated_at order. The checkpoint is the
//   exact `updated_at::text` of the last row delivered: it is compared in the
//   column's own type and never passes through a JavaScript Date, which would
//   drop microseconds and re-send the boundary row for ever.
// - The table's row_filter applies (draft variable tasks stay where they are).
// - Rows go out as `to_jsonb(row)` so no value is converted on the way.
// - A cut-off in the middle of rows that share one updated_at would strand the
//   rest behind the new checkpoint, so every row of that last instant is taken.

import { sql } from "drizzle-orm";
import { getTableSyncConfig, type TableSyncConfig } from "./syncConfig";
import type { Queryable } from "./syncRepository";
import type { WireRow } from "./syncTypes";

const FILTER_FORBIDDEN = /;|--|\/\*/;

// The WHERE pieces every send of this table uses: the vessel scope and the row
// filter. Scope is the table's own vessel column, the vessel of its parent row, or
// nothing for a global table; any other scope is refused.
async function scopeAndFilter(tx: Queryable, cfg: TableSyncConfig, vesselUuid: string) {
  let scope = sql`TRUE`;
  if (cfg.scopeMode === "own" && cfg.vesselColumn) {
    scope = sql`t.${sql.identifier(cfg.vesselColumn)} = ${vesselUuid}`;
  } else if (cfg.scopeMode === "parent" && cfg.parent) {
    const parentCfg = await getTableSyncConfig(tx, cfg.parent.table);
    if (!parentCfg?.vesselColumn || parentCfg.scopeMode !== "own") {
      throw new Error(`Sync: parent '${cfg.parent.table}' of '${cfg.tableName}' has no vessel column.`);
    }
    scope = sql`EXISTS (
      SELECT 1 FROM ${sql.identifier(cfg.parent.table)} p
      WHERE p.${sql.identifier(cfg.parent.identityColumn)} = t.${sql.identifier(cfg.parent.fkColumn)}
        AND p.${sql.identifier(parentCfg.vesselColumn)} = ${vesselUuid})`;
  } else if (cfg.scopeMode !== "none") {
    throw new Error(`Sync: '${cfg.tableName}' has scope '${cfg.scopeMode}', which cannot be sent to a ship.`);
  }
  // row_filter is written by migrations only. Refuse anything that is not one predicate.
  if (cfg.rowFilter && FILTER_FORBIDDEN.test(cfg.rowFilter)) {
    throw new Error(`Sync: row_filter of '${cfg.tableName}' is not a single predicate.`);
  }
  const filter = cfg.rowFilter ? sql`AND (${sql.raw(cfg.rowFilter)})` : sql``;
  return { scope, filter };
}

export interface GatheredRows {
  rows: WireRow[];
  watermark: string | null;
}

export async function gatherRows(
  tx: Queryable,
  cfg: TableSyncConfig,
  opts: { vesselUuid: string; watermark: string | null; limit: number },
): Promise<GatheredRows> {
  const { vesselUuid, watermark, limit } = opts;
  const tbl = sql.identifier(cfg.tableName);

  const { scope, filter } = await scopeAndFilter(tx, cfg, vesselUuid);
  const after = watermark ? sql`AND t.updated_at > ${watermark}` : sql``;
  const idCol = sql.identifier(cfg.identityColumn);

  const first = await tx.execute(sql`
    SELECT to_jsonb(t) AS j, t.updated_at::text AS wm, t.${idCol} AS identity
    FROM ${tbl} t WHERE ${scope} ${filter} ${after}
    ORDER BY t.updated_at ASC, t.${idCol} ASC LIMIT ${limit}
  `);
  const got = ((first as any)?.rows ?? first) as any[];
  if (got.length === 0) return { rows: [], watermark: null };

  // A cut-off in the middle of rows that share one updated_at would leave the rest
  // of them behind the new checkpoint for ever. Take every row of that instant.
  const lastWm = String(got[got.length - 1].wm);
  if (got.length === limit) {
    const have = got.map((g) => String(g.identity));
    const tail = await tx.execute(sql`
      SELECT to_jsonb(t) AS j, t.updated_at::text AS wm, t.${idCol} AS identity
      FROM ${tbl} t WHERE ${scope} ${filter} AND t.updated_at = ${lastWm}
        AND t.${idCol} NOT IN (${sql.join(have.map((h) => sql`${h}`), sql`, `)})
      ORDER BY t.${idCol} ASC
    `);
    got.push(...(((tail as any)?.rows ?? tail) as any[]));
  }
  const parse = (j: unknown): WireRow => (typeof j === "string" ? JSON.parse(j) : (j as WireRow));
  return { rows: got.map((g) => parse(g.j)), watermark: lastWm };
}


// Whole rows by uuid: self-heal, and the retry of rows a ship could not apply.
// Only rows inside `vesselUuid`'s scope come back (the table's own vessel column, or
// its parent's), and the table's row filter applies, so a request can never read
// another vessel's row, or a draft, by naming its uuid.
export async function readRowsByUuid(
  tx: Queryable,
  cfg: TableSyncConfig,
  uuids: string[],
  vesselUuid: string,
): Promise<WireRow[]> {
  if (uuids.length === 0) return [];
  const { scope, filter } = await scopeAndFilter(tx, cfg, vesselUuid);
  const list = sql.join(uuids.map((u) => sql`${u}`), sql`, `);
  const res = await tx.execute(sql`
    SELECT to_jsonb(t) AS j FROM ${sql.identifier(cfg.tableName)} t
    WHERE t.${sql.identifier(cfg.identityColumn)} IN (${list}) AND ${scope} ${filter}
  `);
  return (((res as any)?.rows ?? res) as any[]).map((r) => (typeof r.j === 'string' ? JSON.parse(r.j) : r.j));
}

// How many rows of this table are still to send after `watermark`, in the same
// scope and with the same filter as gatherRows. Exact, because rows that share the
// last instant are always taken together (see gatherRows), so "after" is "left".
export async function countRowsAfter(
  tx: Queryable,
  cfg: TableSyncConfig,
  opts: { vesselUuid: string; watermark: string | null },
): Promise<number> {
  const { scope, filter } = await scopeAndFilter(tx, cfg, opts.vesselUuid);
  const after = opts.watermark ? sql`AND t.updated_at > ${opts.watermark}` : sql``;
  const res = await tx.execute(sql`
    SELECT count(*)::int AS n FROM ${sql.identifier(cfg.tableName)} t WHERE ${scope} ${filter} ${after}
  `);
  return Number((((res as any)?.rows ?? res) as any[])[0]?.n ?? 0);
}
