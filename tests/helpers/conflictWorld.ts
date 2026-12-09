import { PgDialect } from "drizzle-orm/pg-core";

// A small in-memory stand-in for the database behind the conflict review: sync_conflict_log, one
// BOTH_EDITABLE table with one record, sync_field_log, sync_settings and master_users. It answers
// the SQL that server/v2/sync/syncConflictResolve.ts, syncHistory.ts and the config readers send,
// by the shape of the statement, and keeps a record of every write so a test can say exactly what
// was written. transaction() restores everything when its callback throws, so a test can prove
// that a failed step leaves nothing behind.

const dialect = new PgDialect();

export const TABLE = "rh_vessel_records_v2";
export const IDENTITY = "rh_vessel_uuid";
export const COLUMNS = [
  "id", "rh_vessel_uuid", "vessel_id", "month_value", "is_deleted", "is_sync", "updated_at", "total_hours",
  "vessel_review_status", "vessel_review_submitted_date", "office_review_status", "office_review_submitted_date", "is_locked",
];

export type Row = Record<string, any>;

export interface ConflictRow {
  id: number;
  created_at: Date;
  table_name: string;
  row_uuid: string;
  field_name: string | null;
  local_value: string | null;
  incoming_value: string | null;
  local_changed_at: Date | null;
  incoming_changed_at: Date | null;
  resolution: string;
  sender_instance_id: string | null;
  receiver_instance_id: string;
  batch_id: string | null;
  status: string;
  resolved_choice: string | null;
  resolved_by_user_id: string | null;
  resolved_by_name: string | null;
  resolved_at: Date | null;
  resolution_note: string | null;
  local_changed_by: string | null;
  incoming_changed_by: string | null;
}

let seq = 0;
export function conflict(over: Partial<ConflictRow> = {}): ConflictRow {
  seq++;
  return {
    id: over.id ?? seq, created_at: new Date(Date.UTC(2026, 11, 8, 9, 0, seq)), table_name: TABLE, row_uuid: "rec-1",
    field_name: "total_hours", local_value: "12", incoming_value: "14",
    local_changed_at: new Date(Date.UTC(2026, 11, 8, 8, 30, 0)), incoming_changed_at: new Date(Date.UTC(2026, 11, 8, 8, 20, 0)),
    resolution: "local_kept", sender_instance_id: "SHIP-GASMIA", receiver_instance_id: "OFFICE-HQ", batch_id: "b-1",
    status: "open", resolved_choice: null, resolved_by_user_id: null, resolved_by_name: null, resolved_at: null,
    resolution_note: null, local_changed_by: "7", incoming_changed_by: "9", ...over,
  };
}

export interface WorldOptions {
  instanceId?: string;
  category?: string;
  // Tables the hand-made sync_log_changes() trigger covers.
  triggerTables?: string[];
  columns?: string[];
}

export function makeWorld(opts: WorldOptions = {}) {
  const world = {
    instanceId: opts.instanceId ?? "OFFICE-HQ",
    conflicts: new Map<number, ConflictRow>(),
    record: { rh_vessel_uuid: "rec-1", vessel_id: "vessel-1", month_value: "2026-11", is_deleted: false, total_hours: "12" } as Row | null,
    users: [] as Array<{ id: number; user_uuid?: string | null; display_name?: string | null; fullname?: string | null; firstname?: string | null; lastname?: string | null }>,
    fieldLogs: [] as unknown[][],
    recordUpdates: [] as Array<{ field: string; value: unknown; row: unknown }>,
    statements: [] as Array<{ sql: string; params: unknown[] }>,
    failOn: {} as { recordUpdate?: any; fieldLog?: any },
    transactions: 0,
  };

  const add = (...rows: ConflictRow[]) => rows.forEach((r) => world.conflicts.set(r.id, r));
  const open = () => [...world.conflicts.values()].filter((c) => c.status === "open");

  const exec = async (q: any) => {
    const { sql: text, params } = dialect.sqlToQuery(q);
    world.statements.push({ sql: text, params });

    if (/FROM sync_table_config/.test(text)) {
      return [{
        table_name: TABLE, category: opts.category ?? "BOTH_EDITABLE", identity_column: IDENTITY, scope_mode: "own",
        vessel_column: "vessel_id", skip_columns: [],
      }];
    }
    if (/pg_trigger/.test(text)) return (opts.triggerTables ?? []).map((table_name) => ({ table_name }));
    if (/FROM sync_settings/.test(text)) return [{ value: world.instanceId }];
    if (/information_schema\.columns/.test(text)) return (opts.columns ?? COLUMNS).map((column_name) => ({ column_name }));
    if (/FROM master_users/.test(text)) {
      return world.users.filter((u) => params.includes(String(u.id)) || (u.user_uuid && params.includes(u.user_uuid)));
    }

    // the record the conflicts are about
    if (/AS current_value/.test(text)) {
      const field = /SELECT "(\w+)"::text AS current_value/.exec(text)![1];
      const r = world.record;
      if (!r || String(params[0]) !== r[IDENTITY]) return [];
      return [{ current_value: r[field] === undefined || r[field] === null ? null : String(r[field]), vessel_value: r.vessel_id ?? null, is_deleted: r.is_deleted === true }];
    }
    if (new RegExp(`^\\s*UPDATE "${TABLE}"`).test(text)) {
      if (world.failOn.recordUpdate) throw world.failOn.recordUpdate;
      const field = /SET "(\w+)" = \$1/.exec(text)![1];
      if (!world.record || String(params[1]) !== world.record[IDENTITY]) return [];
      world.record[field] = params[0];
      world.recordUpdates.push({ field, value: params[0], row: params[1] });
      return [{ done: 1 }];
    }
    if (/^\s*SELECT \* FROM "/.test(text)) return world.record ? [world.record] : []; // record labels
    if (/INSERT INTO sync_field_log/.test(text)) {
      if (world.failOn.fieldLog) throw world.failOn.fieldLog;
      world.fieldLogs.push(params);
      return [];
    }

    // sync_conflict_log
    if (/FROM sync_conflict_log\s+WHERE id = \$1/.test(text)) {
      const c = world.conflicts.get(Number(params[0]));
      return c ? [{ ...c }] : [];
    }
    if (/UPDATE sync_conflict_log/.test(text) && /AND id < \$\d+/.test(text)) {
      // the older open conflicts of the same field, closed together with the one just settled
      const [userId, name, note, table, row, field, id] = params as [string, string | null, string, string, string, string, number];
      const closed = open().filter((c) => c.table_name === table && c.row_uuid === row && c.field_name === field && c.id < Number(id));
      for (const c of closed) Object.assign(c, { status: "resolved", resolved_by_user_id: userId, resolved_by_name: name, resolved_at: new Date(), resolution_note: note });
      return closed.map((c) => ({ id: c.id }));
    }
    if (/UPDATE sync_conflict_log/.test(text) && /status = 'resolved', resolved_choice/.test(text)) {
      const [choice, userId, name, note, id] = params as [string, string, string | null, string | null, number];
      const c = world.conflicts.get(Number(id));
      if (c) Object.assign(c, { status: "resolved", resolved_choice: choice, resolved_by_user_id: userId, resolved_by_name: name, resolved_at: new Date(), resolution_note: note });
      return [];
    }
    if (/UPDATE sync_conflict_log/.test(text) && /SET\s+status = 'dismissed'/.test(text)) {
      const [userId, name, note, ...rest] = params as [string, string | null, string | null, ...unknown[]];
      const done = open().filter((c) => rest.map(Number).includes(c.id));
      for (const c of done) Object.assign(c, { status: "dismissed", resolved_choice: null, resolved_by_user_id: userId, resolved_by_name: name, resolved_at: new Date(), resolution_note: note });
      return done.map((c) => ({ id: c.id }));
    }
    if (/UPDATE sync_conflict_log/.test(text) && /SET\s+status = 'open', resolved_choice = NULL/.test(text)) {
      const c = world.conflicts.get(Number(params[0]));
      if (!c || c.status !== "dismissed") return [];
      Object.assign(c, { status: "open", resolved_choice: null, resolved_by_user_id: null, resolved_by_name: null, resolved_at: null, resolution_note: null });
      return [{ id: c.id }];
    }

    // the review lists
    if (/SELECT count\(\*\)::int AS n FROM sync_conflict_log/.test(text)) {
      return [{ n: filtered(text, params).length }];
    }
    if (/FROM sync_conflict_log\s+(WHERE[\s\S]*)?ORDER BY created_at DESC/.test(text)) {
      return filtered(text, params).sort((a, b) => b.id - a.id).map((c) => ({ ...c }));
    }
    if (/count\(\*\) FILTER \(WHERE status = 'open'\)::int AS open_n/.test(text)) {
      const all = [...world.conflicts.values()];
      return [{ total: all.length, recent: all.length, open_n: all.filter((c) => c.status === "open").length }];
    }
    if (/SELECT status, count\(\*\)::int AS n FROM sync_conflict_log GROUP BY status/.test(text)) return group("status");
    if (/SELECT resolution, count\(\*\)::int AS n FROM sync_conflict_log GROUP BY resolution/.test(text)) return group("resolution");
    if (/SELECT table_name, count\(\*\)::int AS n FROM sync_conflict_log GROUP BY table_name/.test(text)) return group("table_name");
    return [];
  };

  // The simple filters the list tests use: status and resolution, each as a $n parameter.
  function filtered(text: string, params: unknown[]): ConflictRow[] {
    let rows = [...world.conflicts.values()];
    const status = /status = \$(\d+)/.exec(text);
    if (status) rows = rows.filter((c) => c.status === params[Number(status[1]) - 1]);
    const resolution = /resolution = \$(\d+)/.exec(text);
    if (resolution) rows = rows.filter((c) => c.resolution === params[Number(resolution[1]) - 1]);
    return rows;
  }
  function group(key: "status" | "resolution" | "table_name") {
    const counts = new Map<string, number>();
    for (const c of world.conflicts.values()) counts.set(c[key], (counts.get(c[key]) ?? 0) + 1);
    return [...counts].map(([k, n]) => ({ [key]: k, n }));
  }

  const db = {
    execute: exec,
    // A transaction that undoes everything when its callback throws.
    transaction: async <T,>(fn: (tx: any) => Promise<T>): Promise<T> => {
      world.transactions++;
      const before = {
        conflicts: new Map([...world.conflicts].map(([k, v]) => [k, { ...v }] as [number, ConflictRow])),
        record: world.record ? { ...world.record } : null,
        fieldLogs: world.fieldLogs.length,
        recordUpdates: world.recordUpdates.length,
      };
      try {
        return await fn({ execute: exec });
      } catch (err) {
        world.conflicts = before.conflicts;
        world.record = before.record;
        world.fieldLogs.length = before.fieldLogs;
        world.recordUpdates.length = before.recordUpdates;
        throw err;
      }
    },
  };
  return { world, db: db as any, add };
}
