// Read-only history and problems for the sync page (SYN-13). Four lists:
//   batches        one row per sync cycle (sync_batches)
//   conflicts      changes that were not applied as sent, or were merged (sync_conflict_log)
//   pending logs   this instance's changes not yet accepted by the other side (sync_field_log)
//   failed rows    rows this ship could not apply yet (sync_failed_rows, migration 0310)
//
// Nothing here writes (settling a conflict is in syncConflictResolve.ts). Every list is paged (default 20, at most 100) and can be
// exported whole (up to 5 000 rows) for a CSV. Filters are whitelisted and passed as
// SQL parameters; a value that is not on the list is refused with a 400, never
// passed through. Long text is cut on the server so one huge value cannot bloat the
// answer.

import { sql, type SQL } from "drizzle-orm";
import { configuredTableNames, getTableSyncConfig } from "./syncConfig";
import { retryDelaySeconds, type Queryable } from "./syncRepository";
import { SyncRequestError } from "./syncService";

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;
export const EXPORT_MAX_ROWS = 5000;
export const VALUE_MAX_CHARS = 80;
// The conflict review shows both values side by side, so it keeps more of them.
export const CONFLICT_VALUE_MAX_CHARS = 200;
export const ERROR_MAX_CHARS = 300;

export const BATCH_STATUSES = ["started", "completed", "partial", "failed"] as const;
export const CONFLICT_RESOLUTIONS = ["local_kept", "incoming_applied", "unique_key", "merged"] as const;
// Where a conflict stands in the review (migration 0316): new ones are open.
export const CONFLICT_STATUSES = ["open", "resolved", "dismissed"] as const;

export interface Paging { page: number; pageSize: number }
export interface Page<T> { items: T[]; total: number; page: number; pageSize: number }

const rowsOf = (res: any): any[] => res?.rows ?? res ?? [];
const iso = (v: unknown): string | null => (v ? new Date(v as string | Date).toISOString() : null);

// "…" marks a cut value so nobody mistakes it for the whole thing.
export function truncate(value: unknown, max: number): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

// page and pageSize from a query string. export=1 (or all/true) asks for everything,
// up to EXPORT_MAX_ROWS, on one page.
export function parsePaging(query: Record<string, unknown>): Paging {
  const flag = String(query.export ?? "").toLowerCase();
  if (flag === "1" || flag === "all" || flag === "true") return { page: 1, pageSize: EXPORT_MAX_ROWS };
  const toInt = (v: unknown, fallback: number) => {
    const n = Number.parseInt(String(v ?? ""), 10);
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    page: Math.max(1, toInt(query.page, 1)),
    pageSize: Math.min(MAX_PAGE_SIZE, Math.max(1, toInt(query.pageSize, DEFAULT_PAGE_SIZE))),
  };
}

// A filter value that must be one of a fixed list.
function oneOf<T extends string>(name: string, value: unknown, allowed: readonly T[]): T | undefined {
  if (value === undefined || value === null || value === "" || value === "all") return undefined;
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new SyncRequestError(400, `${name} must be one of: ${allowed.join(", ")}.`);
  }
  return value as T;
}

// A table filter must be a table that is configured for sync.
async function tableFilter(db: Queryable, value: unknown): Promise<string | undefined> {
  if (value === undefined || value === null || value === "" || value === "all") return undefined;
  const names = await configuredTableNames(db);
  if (typeof value !== "string" || !names.includes(value)) {
    throw new SyncRequestError(400, "table is not a synced table.");
  }
  return value;
}

const where = (parts: SQL[]): SQL => (parts.length ? sql`WHERE ${sql.join(parts, sql` AND `)}` : sql``);
const limitOffset = (p: Paging): SQL => sql`LIMIT ${p.pageSize} OFFSET ${(p.page - 1) * p.pageSize}`;

// ----------------------------------------------------------------- batches

export interface BatchItem {
  batchId: string;
  instanceId: string;
  vesselId: string | null;
  status: string;
  pushed: number;
  pulled: number;
  skipped: number;
  // Conflicts recorded during this batch (sync_conflict_log).
  conflicts: number;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
}

export async function listBatches(
  db: Queryable, paging: Paging, filters: { status?: unknown } = {},
): Promise<Page<BatchItem>> {
  const status = oneOf("status", filters.status, BATCH_STATUSES);
  const w = where(status ? [sql`status = ${status}`] : []);
  const total = Number(rowsOf(await db.execute(sql`SELECT count(*)::int AS n FROM sync_batches ${w}`))[0]?.n ?? 0);
  const rows = rowsOf(await db.execute(sql`
    SELECT batch_id, instance_id, vessel_id, status, records_pushed, records_pulled, records_skipped,
           error_message, started_at, completed_at,
           (SELECT count(*)::int FROM sync_conflict_log c WHERE c.batch_id = sync_batches.batch_id) AS conflicts
    FROM sync_batches ${w}
    ORDER BY started_at DESC, batch_id ${limitOffset(paging)}
  `));
  return {
    total, ...paging,
    items: rows.map((r) => {
      const started = r.started_at ? new Date(r.started_at).getTime() : null;
      const done = r.completed_at ? new Date(r.completed_at).getTime() : null;
      return {
        batchId: String(r.batch_id), instanceId: String(r.instance_id), vesselId: r.vessel_id ?? null,
        status: String(r.status), pushed: Number(r.records_pushed), pulled: Number(r.records_pulled),
        skipped: Number(r.records_skipped), conflicts: Number(r.conflicts ?? 0), error: truncate(r.error_message, ERROR_MAX_CHARS),
        startedAt: iso(r.started_at), completedAt: iso(r.completed_at),
        durationMs: started !== null && done !== null ? Math.max(0, done - started) : null,
      };
    }),
  };
}

// --------------------------------------------------------------- conflicts

export interface ConflictItem {
  id: string;
  createdAt: string | null;
  table: string;
  rowUuid: string;
  // A short description of the row (for example its name or month), when it can be found. Best effort.
  recordLabel: string | null;
  field: string | null;
  localValue: string | null;
  incomingValue: string | null;
  localChangedAt: string | null;
  incomingChangedAt: string | null;
  // Who made each change: the person's name when it can be found, otherwise the id it was logged with.
  localChangedBy: string | null;
  incomingChangedBy: string | null;
  resolution: string;
  sender: string | null;
  receiver: string;
  batchId: string | null;
  // The review state (migration 0316).
  status: string;
  resolvedChoice: "local" | "incoming" | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  note: string | null;
  // A cheap check only: open and about one field. The detail call says whether it can be settled now.
  canChoose: boolean;
}

// The columns every conflict read needs, in one place.
export const CONFLICT_COLUMNS = sql`
  id, created_at, table_name, row_uuid, field_name, local_value, incoming_value,
  local_changed_at, incoming_changed_at, resolution, sender_instance_id, receiver_instance_id, batch_id,
  status, resolved_choice, resolved_by_user_id, resolved_by_name, resolved_at, resolution_note,
  local_changed_by, incoming_changed_by`;

// A user id as a person would read it: their name, else "System", else "User #12", else the text as logged.
export function userLabel(id: string | null | undefined, names: Map<string, string>): string | null {
  if (!id) return null;
  const name = names.get(id);
  if (name) return name;
  if (id === "system") return "System";
  return /^\d+$/.test(id) ? `User #${id}` : id;
}

function nameOfUser(r: Record<string, unknown>): string | null {
  const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
  return text(r.display_name) ?? text(r.fullname) ?? text(`${text(r.firstname) ?? ""} ${text(r.lastname) ?? ""}`);
}

// Names for the user ids a conflict was logged with. An id is the number of the signed-in user or
// their user_uuid (the Rest Hours screens send their own). Best effort: an id that is not found has no name.
export async function lookupUserNames(db: Queryable, ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((i): i is string => typeof i === "string" && i !== "" && i !== "system"))];
  const names = new Map<string, string>();
  if (wanted.length === 0) return names;
  try {
    const list = sql.join(wanted.map((w) => sql`${w}`), sql`, `);
    const found = rowsOf(await db.execute(sql`
      SELECT id::text AS id, user_uuid, display_name, fullname, firstname, lastname
      FROM master_users
      WHERE id::text IN (${list}) OR user_uuid IN (${list})
    `));
    for (const r of found) {
      const name = nameOfUser(r);
      if (!name) continue;
      names.set(String(r.id), name);
      if (r.user_uuid) names.set(String(r.user_uuid), name);
    }
  } catch {
    /* no names: the ids are shown */
  }
  return names;
}

// One conflict row as the API describes it. valueMax cuts the two values (the list shortens them, the detail does not).
export function mapConflict(r: Record<string, any>, names: Map<string, string>, valueMax: number | null): ConflictItem {
  const cut = (v: unknown) => (valueMax === null ? (v === null || v === undefined ? null : String(v)) : truncate(v, valueMax));
  const status = String(r.status ?? "open");
  return {
    id: String(r.id), createdAt: iso(r.created_at), table: String(r.table_name), rowUuid: String(r.row_uuid),
    recordLabel: null,
    field: r.field_name ?? null, localValue: cut(r.local_value), incomingValue: cut(r.incoming_value),
    localChangedAt: iso(r.local_changed_at), incomingChangedAt: iso(r.incoming_changed_at),
    localChangedBy: userLabel(r.local_changed_by, names), incomingChangedBy: userLabel(r.incoming_changed_by, names),
    resolution: String(r.resolution), sender: r.sender_instance_id ?? null, receiver: String(r.receiver_instance_id),
    batchId: r.batch_id ?? null,
    status, resolvedChoice: r.resolved_choice === "local" || r.resolved_choice === "incoming" ? r.resolved_choice : null,
    resolvedBy: r.resolved_by_name ?? userLabel(r.resolved_by_user_id, names), resolvedAt: iso(r.resolved_at),
    note: r.resolution_note ?? null,
    canChoose: status === "open" && !!r.field_name,
  };
}

// A day as YYYY-MM-DD (a real date), or nothing.
function dayFilter(name: string, value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const text = String(value);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== text) {
    throw new SyncRequestError(400, `${name} must be a date like 2026-12-31.`);
  }
  return text;
}

export async function listConflicts(
  db: Queryable, paging: Paging,
  filters: { resolution?: unknown; status?: unknown; table?: unknown; from?: unknown; to?: unknown } = {},
): Promise<Page<ConflictItem>> {
  const resolution = oneOf("resolution", filters.resolution, CONFLICT_RESOLUTIONS);
  const status = oneOf("status", filters.status, CONFLICT_STATUSES);
  const table = await tableFilter(db, filters.table);
  const from = dayFilter("from", filters.from);
  const to = dayFilter("to", filters.to);
  if (from && to && from > to) throw new SyncRequestError(400, "from must not be after to.");
  const parts: SQL[] = [];
  if (resolution) parts.push(sql`resolution = ${resolution}`);
  if (status) parts.push(sql`status = ${status}`);
  if (table) parts.push(sql`table_name = ${table}`);
  // Whole days in UTC: from the start of "from" up to the end of "to".
  if (from) parts.push(sql`created_at >= (${from}::date)::timestamptz`);
  if (to) parts.push(sql`created_at < ((${to}::date + 1))::timestamptz`);
  const w = where(parts);
  const total = Number(rowsOf(await db.execute(sql`SELECT count(*)::int AS n FROM sync_conflict_log ${w}`))[0]?.n ?? 0);
  const rows = rowsOf(await db.execute(sql`
    SELECT ${CONFLICT_COLUMNS}
    FROM sync_conflict_log ${w}
    ORDER BY created_at DESC, id DESC ${limitOffset(paging)}
  `));
  const names = await lookupUserNames(db, rows.flatMap((r) => [r.local_changed_by, r.incoming_changed_by, r.resolved_by_user_id]));
  const items: ConflictItem[] = rows.map((r) => mapConflict(r, names, CONFLICT_VALUE_MAX_CHARS));
  await addRecordLabels(db, items);
  return { total, ...paging, items };
}

// ------------------------------------------------------- record descriptions

// Columns that tell a person which row it is, in the order they are tried. Up to two are used.
export const LABEL_FIELDS = [
  "name", "seafarers_name", "title", "file_name", "nc_reference", "vessel_name", "doctor_name",
  "month_year", "month_value", "month",
] as const;

const SAFE_NAME = /^[a-z][a-z0-9_]*$/;

export function labelOf(row: Record<string, unknown>): string | null {
  const parts: string[] = [];
  for (const f of LABEL_FIELDS) {
    const v = row[f];
    if ((typeof v === "string" || typeof v === "number") && String(v).trim() !== "" && !parts.includes(String(v).trim())) {
      parts.push(String(v).trim());
      if (parts.length === 2) break;
    }
  }
  return parts.length ? truncate(parts.join(" · "), 80) : null;
}

// Looks each conflicting row up once per table (at most one query per table on a page) and
// describes it. Best effort: a row that is gone, or a table that cannot be read, just has no label.
export async function addRecordLabels(db: Queryable, items: ConflictItem[]): Promise<void> {
  const byTable = new Map<string, string[]>();
  for (const i of items) byTable.set(i.table, [...(byTable.get(i.table) ?? []), i.rowUuid]);
  for (const [table, uuids] of byTable) {
    try {
      const cfg = await getTableSyncConfig(db, table);
      if (!cfg || !SAFE_NAME.test(table) || !SAFE_NAME.test(cfg.identityColumn)) continue;
      const found = rowsOf(await db.execute(sql`
        SELECT * FROM ${sql.raw(`"${table}"`)}
        WHERE ${sql.raw(`"${cfg.identityColumn}"`)}::text IN (${sql.join([...new Set(uuids)].map((u) => sql`${u}`), sql`, `)})
      `));
      const labels = new Map(found.map((r) => [String(r[cfg.identityColumn]), labelOf(r)]));
      for (const i of items) if (i.table === table) i.recordLabel = labels.get(i.rowUuid) ?? null;
    } catch {
      /* no label for this table */
    }
  }
}

// ------------------------------------------------------- conflict summary

export interface ConflictSummary {
  total: number;
  last7Days: number;
  // Still waiting for a person (status open), and every status with its count.
  open: number;
  byStatus: Record<string, number>;
  byResolution: Record<string, number>;
  // Tables that have conflicts, most first. Feeds the table filter of the review page.
  tables: Array<{ table: string; count: number }>;
}

export async function conflictSummary(db: Queryable): Promise<ConflictSummary> {
  const head = rowsOf(await db.execute(sql`
    SELECT count(*)::int AS total, count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS recent,
           count(*) FILTER (WHERE status = 'open')::int AS open_n
    FROM sync_conflict_log
  `))[0] ?? {};
  const byStatus = rowsOf(await db.execute(sql`SELECT status, count(*)::int AS n FROM sync_conflict_log GROUP BY status`));
  const byRes = rowsOf(await db.execute(sql`SELECT resolution, count(*)::int AS n FROM sync_conflict_log GROUP BY resolution`));
  const byTable = rowsOf(await db.execute(sql`
    SELECT table_name, count(*)::int AS n FROM sync_conflict_log GROUP BY table_name ORDER BY n DESC, table_name
  `));
  return {
    total: Number(head.total ?? 0),
    last7Days: Number(head.recent ?? 0),
    open: Number(head.open_n ?? 0),
    byStatus: Object.fromEntries(byStatus.map((r) => [String(r.status), Number(r.n)])),
    byResolution: Object.fromEntries(byRes.map((r) => [String(r.resolution), Number(r.n)])),
    tables: byTable.map((r) => ({ table: String(r.table_name), count: Number(r.n) })),
  };
}

// ------------------------------------------------------------ pending logs

export interface PendingLogItem {
  id: string;
  table: string;
  rowUuid: string;
  field: string;
  op: string;
  newValue: string | null;
  vesselId: string | null;
  changedAt: string | null;
  attempts: number;
  lastAttemptAt: string | null;
  // When the retry delay ends (null: never tried, so it goes in the next cycle).
  nextRetryAt: string | null;
  // "ready": goes in the next cycle. "waiting": still inside its retry delay.
  state: "ready" | "waiting";
}

export async function listPendingLogs(
  db: Queryable, paging: Paging, filters: { instanceId: string; table?: unknown }, now: Date = new Date(),
): Promise<Page<PendingLogItem>> {
  const table = await tableFilter(db, filters.table);
  // Only this instance's own logs: what it still has to send.
  const parts: SQL[] = [sql`is_synced = false`, sql`instance_id = ${filters.instanceId}`];
  if (table) parts.push(sql`table_name = ${table}`);
  const w = where(parts);
  const total = Number(rowsOf(await db.execute(sql`SELECT count(*)::int AS n FROM sync_field_log ${w}`))[0]?.n ?? 0);
  const rows = rowsOf(await db.execute(sql`
    SELECT id, table_name, row_uuid, field_name, op, new_value, vessel_id, changed_at, sync_attempts, last_attempt_at
    FROM sync_field_log ${w}
    ORDER BY sync_attempts DESC, id ${limitOffset(paging)}
  `));
  return {
    total, ...paging,
    items: rows.map((r) => {
      const attempts = Number(r.sync_attempts ?? 0);
      const last = r.last_attempt_at ? new Date(r.last_attempt_at).getTime() : null;
      // The same ladder the sender uses (1h, 6h, 24h, 3d, then 7d for ever).
      const next = attempts > 0 && last !== null ? last + retryDelaySeconds(attempts) * 1000 : null;
      return {
        id: String(r.id), table: String(r.table_name), rowUuid: String(r.row_uuid), field: String(r.field_name),
        op: String(r.op), newValue: truncate(r.new_value, VALUE_MAX_CHARS), vesselId: r.vessel_id ?? null,
        changedAt: iso(r.changed_at), attempts, lastAttemptAt: iso(r.last_attempt_at),
        nextRetryAt: next === null ? null : new Date(next).toISOString(),
        state: next !== null && next > now.getTime() ? "waiting" : "ready",
      } satisfies PendingLogItem;
    }),
  };
}

// ------------------------------------------------------------- failed rows

export interface FailedRowItem {
  table: string;
  rowUuid: string;
  error: string | null;
  attempts: number;
  firstFailedAt: string | null;
  lastAttemptAt: string | null;
}

export async function listFailedRowsPaged(
  db: Queryable, paging: Paging, filters: { table?: unknown } = {},
): Promise<Page<FailedRowItem>> {
  const table = await tableFilter(db, filters.table);
  const w = where(table ? [sql`table_name = ${table}`] : []);
  const total = Number(rowsOf(await db.execute(sql`SELECT count(*)::int AS n FROM sync_failed_rows ${w}`))[0]?.n ?? 0);
  const rows = rowsOf(await db.execute(sql`
    SELECT table_name, row_uuid, error, attempts, first_failed_at, last_attempt_at
    FROM sync_failed_rows ${w}
    ORDER BY first_failed_at, table_name, row_uuid ${limitOffset(paging)}
  `));
  return {
    total, ...paging,
    items: rows.map((r) => ({
      table: String(r.table_name), rowUuid: String(r.row_uuid), error: truncate(r.error, ERROR_MAX_CHARS),
      attempts: Number(r.attempts), firstFailedAt: iso(r.first_failed_at), lastAttemptAt: iso(r.last_attempt_at),
    })),
  };
}
