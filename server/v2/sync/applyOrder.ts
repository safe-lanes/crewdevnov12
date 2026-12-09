// Apply the tables of a pull or a push in the order set in sync_table_config.apply_order
// (parent tables first), whatever order the other side listed them in. A table with no
// configuration goes last; equal numbers keep their arrival order.

import { getTableSyncConfig } from "./syncConfig";
import type { Queryable } from "./syncRepository";

export async function inApplyOrder<T>(db: Queryable, entries: Array<[string, T]>): Promise<Array<[string, T]>> {
  // One table at a time: `db` is usually a transaction, which is one connection, and a connection must not
  // run two queries at once (a cold config cache would load the config once per table in parallel).
  const keyed: Array<{ table: string; value: T; i: number; order: number }> = [];
  for (let i = 0; i < entries.length; i++) {
    const [table, value] = entries[i];
    keyed.push({ table, value, i, order: (await getTableSyncConfig(db, table))?.applyOrder ?? Number.MAX_SAFE_INTEGER });
  }
  keyed.sort((a, b) => a.order - b.order || a.i - b.i);
  return keyed.map((k) => [k.table, k.value] as [string, T]);
}
