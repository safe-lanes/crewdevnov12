// Table classification for sync (SYN-01), read from sync_table_config.
// Only BOTH_EDITABLE tables are field-logged. Loaded once and cached;
// call refreshSyncConfig() after editing the table.
//
// Some databases also carry a trigger-based capture (sync_log_changes()) on a
// few tables. The sink must not log those again, so they are read here too.

import { sql } from "drizzle-orm";
import { currentTenantKey } from "./tenantKey";

export interface TableSyncConfig {
  tableName: string;
  category: string;
  identityColumn: string;
  scopeMode: string;
  vesselColumn: string | null;
  skipColumns: string[];
  // SQL predicate a row must meet to be sent as a whole row (null = every row).
  // Written by migrations only: it is pasted into the gather query.
  rowFilter: string | null;
  // For scopeMode 'parent': the join to the table that carries the vessel.
  parent: { table: string; fkColumn: string; identityColumn: string } | null;
  // Rows of a pull or a push are applied in this order, lowest first (parent tables before the
  // tables that point at them). Equal numbers keep the order they arrived in. Default 100.
  applyOrder: number;
}

type Queryable = { execute: (q: any) => Promise<any> };

interface Loaded {
  tables: Map<string, TableSyncConfig>;
  triggerTables: Set<string>;
}

// One entry per company database (see tenantKey.ts).
const cache = new Map<string, Loaded>();

const rowsOf = (res: any): any[] => res?.rows ?? res ?? [];

export async function refreshSyncConfig(db: Queryable): Promise<Map<string, TableSyncConfig>> {
  const cfgRows = rowsOf(
    await db.execute(
      sql`SELECT table_name, category, identity_column, scope_mode, vessel_column, skip_columns,
             row_filter, parent_table, parent_fk_column, parent_identity_column, apply_order
      FROM sync_table_config`,
    ),
  );
  const tables = new Map<string, TableSyncConfig>();
  for (const r of cfgRows) {
    tables.set(r.table_name, {
      tableName: r.table_name,
      category: r.category,
      identityColumn: r.identity_column,
      scopeMode: r.scope_mode,
      vesselColumn: r.vessel_column ?? null,
      skipColumns: Array.isArray(r.skip_columns) ? r.skip_columns : [],
      rowFilter: r.row_filter ?? null,
      parent:
        r.parent_table && r.parent_fk_column && r.parent_identity_column
          ? { table: r.parent_table, fkColumn: r.parent_fk_column, identityColumn: r.parent_identity_column }
          : null,
      applyOrder: Number.isFinite(Number(r.apply_order)) ? Number(r.apply_order) : 100,
    });
  }
  const trigRows = rowsOf(
    await db.execute(sql`
      SELECT c.relname AS table_name
      FROM pg_trigger tg
      JOIN pg_proc p ON p.oid = tg.tgfoid
      JOIN pg_class c ON c.oid = tg.tgrelid
      WHERE NOT tg.tgisinternal AND p.proname = 'sync_log_changes'
    `),
  );
  const triggerTables = new Set<string>(trigRows.map((r) => r.table_name));
  // No migration creates sync_log_changes(): it exists only where someone made it by hand. A table it
  // covers is skipped by code capture (it would be logged twice), so say which ones, once per load.
  if (triggerTables.size > 0) {
    console.warn(`[Sync] Hand-made trigger sync_log_changes() found on: ${[...triggerTables].join(", ")}. Code capture skips these tables; a database built from the migrations has no such trigger.`);
  }
  cache.set(currentTenantKey(), { tables, triggerTables });
  return tables;
}

async function loaded(db: Queryable): Promise<Loaded> {
  const key = currentTenantKey();
  if (!cache.has(key)) await refreshSyncConfig(db);
  return cache.get(key)!;
}

export async function getTableSyncConfig(db: Queryable, table: string): Promise<TableSyncConfig | undefined> {
  return (await loaded(db)).tables.get(table);
}

// True when the sink must log this table: BOTH_EDITABLE and not already
// captured by the database trigger.
export async function requiresFieldLogging(db: Queryable, table: string): Promise<boolean> {
  const { tables, triggerTables } = await loaded(db);
  const cfg = tables.get(table);
  return !!cfg && cfg.category === "BOTH_EDITABLE" && !triggerTables.has(table);
}

// Every table name in the sync configuration (used to whitelist a table filter).
export async function configuredTableNames(db: Queryable): Promise<string[]> {
  return [...(await loaded(db)).tables.keys()].sort();
}

// Tables synced as whole rows, by direction:
//   pull: ONE_WAY_SHORE_TO_SHIP (shore sends, ship receives)
//   push: SHIP_ONLY (ship sends, shore receives)
// BOTH_EDITABLE tables travel as field logs instead.
export async function tablesByCategory(db: Queryable, category: string): Promise<TableSyncConfig[]> {
  return [...(await loaded(db)).tables.values()]
    .filter((c) => c.category === category)
    .sort((a, b) => a.applyOrder - b.applyOrder || a.tableName.localeCompare(b.tableName));
}

// For tests.
export function resetSyncConfigCache(): void {
  cache.clear();
}
