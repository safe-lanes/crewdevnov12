// Table classification for sync (SYN-01), read from sync_table_config.
// Only BOTH_EDITABLE tables are field-logged. Loaded once and cached;
// call refreshSyncConfig() after editing the table.
//
// Changes are captured in the application code only (changeCapture.ts), as in Technical: there is no
// database trigger capture, so every BOTH_EDITABLE table is logged by the sink.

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
  // Whole rows normally arrive without the serial `id` (the receiver numbers its own). A table whose
  // rows are pointed at by id from other tables or stored data (the Training Matrix lists) keeps the
  // sender's id instead. Only for office-owned tables the ship loads from the provisioning file first.
  keepId: boolean;
}

type Queryable = { execute: (q: any) => Promise<any> };

interface Loaded {
  tables: Map<string, TableSyncConfig>;
}

// One entry per company database (see tenantKey.ts).
const cache = new Map<string, Loaded>();

const rowsOf = (res: any): any[] => res?.rows ?? res ?? [];

export async function refreshSyncConfig(db: Queryable): Promise<Map<string, TableSyncConfig>> {
  const cfgRows = rowsOf(
    await db.execute(
      sql`SELECT table_name, category, identity_column, scope_mode, vessel_column, skip_columns,
             row_filter, parent_table, parent_fk_column, parent_identity_column, apply_order, keep_id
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
      keepId: r.keep_id === true,
    });
  }
  cache.set(currentTenantKey(), { tables });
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

// True when the sink must log this table: it is BOTH_EDITABLE.
export async function requiresFieldLogging(db: Queryable, table: string): Promise<boolean> {
  const { tables } = await loaded(db);
  const cfg = tables.get(table);
  return !!cfg && cfg.category === "BOTH_EDITABLE";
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
