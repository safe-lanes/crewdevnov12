// Drift check (Step 9 of the correction guide; Technical's driftDetector.ts).
//
// Does a row still agree with the newest change THIS machine recorded for it? A write that skipped
// capture leaves the row different from its own change log, and nothing else would notice (Technical once
// had 39 rows in that state for 16 days). The check reports such rows. It never repairs one: it cannot
// know which value is right.
//
// How it compares: a change is logged from the row the database returned for the write, turned into text by
// serializeFieldValue(). The check reads the row the same way (a Drizzle select) and turns each logged
// field into text with the SAME function, so an unchanged field matches exactly and no rule for dates,
// numbers or booleans is needed (Technical needs several, and each one was found by a false alarm).
//
// Scope, and what it can and cannot see:
//   - Only BOTH_EDITABLE tables carry field logs. The other tables are sent whole by updated_at, so a write
//     that skipped capture still reaches the other side. A table that a hand-made database trigger logs
//     (sync_log_changes(), on some databases) is skipped: its values are in the trigger's own format.
//   - Only this machine's own changes (sync_field_log.instance_id = this instance). Changes that arrive from
//     the other side are not logged here. So a field edited on BOTH sides is reported once the other side's
//     change has arrived: that is the case the conflict screen is for, not a bug of capture.
//   - Only the newest log of each field, inside a window (30 days), and not newer than 5 minutes (a row
//     read in the middle of a write). The newest log is chosen BEFORE the 5 minutes are cut, so a newer
//     change is never mistaken for drift.
//   - Not ship against office; that needs both databases.
//
// Findings are kept in sync_drift_findings: one open row per table, row and field. A new observation
// updates it; a later scan that finds the field in agreement closes it. A dry run writes nothing.
// The daily scan visits every company database of an office, each with a time limit.

import { getTableColumns, getTableName, inArray, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import * as promotionsSchema from "../../../shared/v2/promotions/schema";
import * as appraisalsSchema from "../../../shared/v2/appraisals/schema";
import * as restHoursSchema from "../../../shared/v2/rest-hours/schema";
import * as vesselSchema from "../../../shared/v2/vessel/schema";
import * as adminSchema from "../../../shared/v2/admin/schema";
import { serializeFieldValue } from "./fieldLogSink";
import { requiresFieldLogging, tablesByCategory } from "./syncConfig";
import { getEffectiveInstanceId } from "./syncRole";
import { forEachSyncDatabase } from "./tenantRunner";
import { syncDiag } from "./syncDiag";

export const SETTLE_MINUTES = 5;
export const DEFAULT_SINCE_DAYS = 30;
export const DEFAULT_MAX_ROWS_PER_TABLE = 5000;
const READ_CHUNK = 1000;
const WRITE_CHUNK = 200;
const DAY_MS = 24 * 3_600_000;

export interface DriftFinding {
  tableName: string;
  rowUuid: string;
  fieldName: string;
  expected: string | null; // what the newest log says the field was set to
  actual: string | null; // what the row holds now
  loggedAt: string;
  rowUpdatedAt: string | null;
  vesselId: string | null;
}

export interface OpenDrift extends DriftFinding {
  id: number;
  firstSeenAt: string | null;
  lastSeenAt: string | null;
}

export interface DriftScanOptions {
  tables?: string[];
  vesselId?: string;
  sinceDays?: number;
  maxRowsPerTable?: number;
  /** Report only: nothing is written to sync_drift_findings. */
  dryRun?: boolean;
}

export interface DriftScanResult {
  dryRun: boolean;
  tablesScanned: number;
  rowsCompared: number;
  fieldsCompared: number;
  findings: DriftFinding[];
  /** Open findings closed by this scan because the field now agrees. */
  closed: number;
  skippedTables: string[];
  /** Tables with more rows than the cap: only the first rows (by uuid) were compared. */
  cappedTables: string[];
  durationMs: number;
  at: string;
}

// How one table is read. The default reads through the Drizzle table of the same name.
export interface TableAccess {
  identityKey: string;
  keyOfColumn(column: string): string | undefined;
  readRows(db: any, identityValues: string[]): Promise<Array<Record<string, unknown>>>;
}

export interface DriftDeps {
  tableAccess?: (table: string, identityColumn: string) => TableAccess | null;
}

const rowsOf = (res: any): any[] => res?.rows ?? res ?? [];
const iso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toISOString();
};
const clamp = (n: unknown, fallback: number, min: number, max: number): number => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(Math.max(Math.floor(v), min), max) : fallback;
};

// ------------------------------------------------------------ the tables

let tableRegistry: Map<string, PgTable> | null = null;
function registry(): Map<string, PgTable> {
  if (tableRegistry) return tableRegistry;
  const map = new Map<string, PgTable>();
  for (const mod of [promotionsSchema, appraisalsSchema, restHoursSchema, vesselSchema, adminSchema] as Record<string, unknown>[]) {
    for (const value of Object.values(mod)) if (is(value, PgTable)) map.set(getTableName(value as PgTable), value as PgTable);
  }
  return (tableRegistry = map);
}

export function drizzleTableAccess(tableName: string, identityColumn: string): TableAccess | null {
  const table = registry().get(tableName);
  if (!table) return null;
  const cols = getTableColumns(table) as Record<string, any>;
  const byName = new Map<string, string>();
  for (const [key, col] of Object.entries(cols)) byName.set(col.name, key);
  const identityKey = byName.get(identityColumn);
  if (!identityKey) return null;
  return {
    identityKey,
    keyOfColumn: (column) => byName.get(column),
    readRows: async (db, values) => db.select().from(table).where(inArray(cols[identityKey], values)),
  };
}

// ------------------------------------------------------------ the store

async function openKeysOf(db: any, table: string): Promise<Set<string>> {
  const rows = rowsOf(await db.execute(sql`
    SELECT row_uuid, field_name FROM sync_drift_findings WHERE table_name = ${table} AND resolved = false
  `));
  return new Set(rows.map((r) => `${r.row_uuid}\u0000${r.field_name}`));
}

async function recordFindings(db: any, findings: DriftFinding[]): Promise<void> {
  for (let i = 0; i < findings.length; i += WRITE_CHUNK) {
    const values = findings.slice(i, i + WRITE_CHUNK).map(
      (f) => sql`(${f.tableName}, ${f.rowUuid}, ${f.fieldName}, ${f.expected}, ${f.actual}, ${f.loggedAt}::timestamptz, ${f.rowUpdatedAt}::timestamptz, ${f.vesselId})`,
    );
    await db.execute(sql`
      INSERT INTO sync_drift_findings (table_name, row_uuid, field_name, expected, actual, logged_at, row_updated_at, vessel_id)
      VALUES ${sql.join(values, sql`, `)}
      ON CONFLICT (table_name, row_uuid, field_name) WHERE resolved = false
      DO UPDATE SET expected = EXCLUDED.expected, actual = EXCLUDED.actual, logged_at = EXCLUDED.logged_at,
                    row_updated_at = EXCLUDED.row_updated_at, vessel_id = EXCLUDED.vessel_id, last_seen_at = now()
    `);
  }
}

async function closeFindings(db: any, table: string, keys: Array<{ rowUuid: string; fieldName: string }>): Promise<number> {
  let closed = 0;
  for (let i = 0; i < keys.length; i += WRITE_CHUNK) {
    const tuples = keys.slice(i, i + WRITE_CHUNK).map((k) => sql`(${k.rowUuid}, ${k.fieldName})`);
    const res = await db.execute(sql`
      WITH done AS (
        UPDATE sync_drift_findings SET resolved = true, resolved_at = now()
         WHERE table_name = ${table} AND resolved = false AND (row_uuid, field_name) IN (${sql.join(tuples, sql`, `)})
        RETURNING 1
      ) SELECT count(*)::int AS n FROM done
    `);
    closed += Number(rowsOf(res)[0]?.n ?? 0);
  }
  return closed;
}

export async function listOpenDrift(db: any, limit = 500): Promise<OpenDrift[]> {
  const lim = clamp(limit, 500, 1, 2000);
  const rows = rowsOf(await db.execute(sql`
    SELECT id, table_name, row_uuid, field_name, expected, actual, logged_at, row_updated_at, vessel_id, first_seen_at, last_seen_at
      FROM sync_drift_findings WHERE resolved = false
     ORDER BY first_seen_at DESC, id DESC LIMIT ${lim}
  `));
  return rows.map((r) => ({
    id: Number(r.id), tableName: r.table_name, rowUuid: r.row_uuid, fieldName: r.field_name,
    expected: r.expected ?? null, actual: r.actual ?? null, loggedAt: iso(r.logged_at) ?? "",
    rowUpdatedAt: iso(r.row_updated_at), vesselId: r.vessel_id ?? null,
    firstSeenAt: iso(r.first_seen_at), lastSeenAt: iso(r.last_seen_at),
  }));
}

export async function countOpenDrift(db: any): Promise<number> {
  return Number(rowsOf(await db.execute(sql`SELECT count(*)::int AS n FROM sync_drift_findings WHERE resolved = false`))[0]?.n ?? 0);
}

// ------------------------------------------------------------ what the API accepts and returns

export class DriftOptionsError extends Error {}

// The body of POST /drift/scan: { tables?, vesselId?, sinceDays?, maxRowsPerTable?, dryRun? }. Anything of the
// wrong type is refused, so a typo is never taken for the default.
export function parseDriftOptions(body: unknown): DriftScanOptions {
  if (body === undefined || body === null) return {};
  if (typeof body !== "object" || Array.isArray(body)) throw new DriftOptionsError("The request body must be an object.");
  const b = body as Record<string, unknown>;
  const out: DriftScanOptions = {};
  if (b.tables !== undefined) {
    if (!Array.isArray(b.tables) || b.tables.some((t) => typeof t !== "string" || !t.trim())) {
      throw new DriftOptionsError("tables must be a list of table names.");
    }
    out.tables = (b.tables as string[]).map((t) => t.trim());
  }
  if (b.vesselId !== undefined) {
    if (typeof b.vesselId !== "string" || !b.vesselId.trim()) throw new DriftOptionsError("vesselId must be a text.");
    out.vesselId = b.vesselId.trim();
  }
  for (const key of ["sinceDays", "maxRowsPerTable"] as const) {
    if (b[key] === undefined) continue;
    const n = Number(b[key]);
    if (typeof b[key] === "boolean" || !Number.isInteger(n) || n < 1) throw new DriftOptionsError(`${key} must be a whole number of 1 or more.`);
    out[key] = n;
  }
  if (b.dryRun !== undefined) {
    if (typeof b.dryRun !== "boolean") throw new DriftOptionsError("dryRun must be true or false.");
    out.dryRun = b.dryRun;
  }
  return out;
}

export const MAX_FINDINGS_IN_RESPONSE = 500;

// A scan can find thousands of fields; the answer carries the first ones and the total.
export function scanResponse(r: DriftScanResult): Omit<DriftScanResult, "findings"> & { findings: DriftFinding[]; findingsTotal: number } {
  return { ...r, findings: r.findings.slice(0, MAX_FINDINGS_IN_RESPONSE), findingsTotal: r.findings.length };
}

// ------------------------------------------------------------ the scan

interface LogRow {
  row_uuid: string;
  field_name: string;
  new_value: string | null;
  changed_at: unknown;
  vessel_id: string | null;
}

// The newest log of every (row, field) of this instance inside the window. The newest is chosen first and
// only then are the last few minutes cut, so a field changed a minute ago is skipped, not compared with an
// older log.
async function newestLogs(db: any, table: string, instanceId: string, sinceDays: number, vesselId?: string): Promise<LogRow[]> {
  return rowsOf(await db.execute(sql`
    SELECT row_uuid, field_name, new_value, changed_at, vessel_id FROM (
      SELECT DISTINCT ON (row_uuid, field_name) row_uuid, field_name, new_value, changed_at, vessel_id
        FROM sync_field_log
       WHERE table_name = ${table} AND instance_id = ${instanceId} AND op IN ('I', 'U')
         AND changed_at >= now() - (${sinceDays}::int * interval '1 day')
         ${vesselId ? sql`AND vessel_id = ${vesselId}` : sql``}
       ORDER BY row_uuid, field_name, changed_at DESC, id DESC
    ) newest
    WHERE changed_at <= now() - (${SETTLE_MINUTES}::int * interval '1 minute')
    ORDER BY row_uuid, field_name
  `)) as LogRow[];
}

export async function runDriftScan(db: any, opts: DriftScanOptions = {}, deps: DriftDeps = {}): Promise<DriftScanResult> {
  const started = Date.now();
  const dryRun = opts.dryRun === true;
  const sinceDays = clamp(opts.sinceDays, DEFAULT_SINCE_DAYS, 1, 3650);
  const maxRows = clamp(opts.maxRowsPerTable, DEFAULT_MAX_ROWS_PER_TABLE, 1, 50_000);
  const accessFor = deps.tableAccess ?? drizzleTableAccess;

  const findings: DriftFinding[] = [];
  const skippedTables: string[] = [];
  const cappedTables: string[] = [];
  let tablesScanned = 0, rowsCompared = 0, fieldsCompared = 0, closed = 0;

  const finish = (): DriftScanResult => ({
    dryRun, tablesScanned, rowsCompared, fieldsCompared, findings, closed, skippedTables, cappedTables,
    durationMs: Date.now() - started, at: new Date().toISOString(),
  });

  let instanceId: string;
  try {
    instanceId = await getEffectiveInstanceId(db);
  } catch {
    skippedTables.push("(this installation has no sync instance id)");
    return finish();
  }

  const targets = (await tablesByCategory(db, "BOTH_EDITABLE")).filter((t) => !opts.tables || opts.tables.includes(t.tableName));
  for (const t of targets) {
    try {
      // A table a hand-made database trigger logs (sync_log_changes()) has its values in the trigger's own
      // format, which would not match: only the tables the application itself logs can be compared.
      if (!(await requiresFieldLogging(db, t.tableName))) {
        skippedTables.push(`${t.tableName}: logged by a database trigger, in another format`);
        continue;
      }
      const access = accessFor(t.tableName, t.identityColumn);
      if (!access) {
        skippedTables.push(`${t.tableName}: no table definition in the code`);
        continue;
      }
      const logs = await newestLogs(db, t.tableName, instanceId, sinceDays, opts.vesselId);

      // Cap by row, so a row is never half compared.
      const byRow = new Map<string, LogRow[]>();
      let capped = false;
      for (const l of logs) {
        let list = byRow.get(l.row_uuid);
        if (!list) {
          if (byRow.size >= maxRows) { capped = true; continue; }
          list = [];
          byRow.set(l.row_uuid, list);
        }
        list.push(l);
      }
      if (capped) cappedTables.push(t.tableName);

      const uuids = [...byRow.keys()];
      const rowByUuid = new Map<string, Record<string, unknown>>();
      for (let i = 0; i < uuids.length; i += READ_CHUNK) {
        for (const r of await access.readRows(db, uuids.slice(i, i + READ_CHUNK))) rowByUuid.set(String(r[access.identityKey]), r);
      }

      const open = dryRun || uuids.length === 0 ? new Set<string>() : await openKeysOf(db, t.tableName);
      const agree: Array<{ rowUuid: string; fieldName: string }> = [];
      const found: DriftFinding[] = [];
      const updatedKey = access.keyOfColumn("updated_at");

      for (const [rowUuid, rowLogs] of byRow) {
        const row = rowByUuid.get(rowUuid);
        if (!row) continue; // the row is gone (deleted, or never applied): not drift
        rowsCompared++;
        for (const log of rowLogs) {
          const key = access.keyOfColumn(log.field_name);
          if (key === undefined || !(key in row)) continue; // a column the code no longer has
          fieldsCompared++;
          const actual = serializeFieldValue(row[key]);
          const expected = log.new_value ?? null;
          if (actual === expected) {
            if (open.has(`${rowUuid}\u0000${log.field_name}`)) agree.push({ rowUuid, fieldName: log.field_name });
          } else {
            found.push({
              tableName: t.tableName, rowUuid, fieldName: log.field_name, expected, actual,
              loggedAt: iso(log.changed_at) ?? "", rowUpdatedAt: updatedKey ? iso(row[updatedKey]) : null,
              vesselId: log.vessel_id ?? null,
            });
          }
        }
      }

      if (!dryRun) {
        if (found.length > 0) await recordFindings(db, found);
        if (agree.length > 0) closed += await closeFindings(db, t.tableName, agree);
      }
      findings.push(...found);
      tablesScanned++;
    } catch (err: any) {
      // One table that cannot be read must not stop the rest.
      skippedTables.push(`${t.tableName}: ${err?.message ?? err}`);
    }
  }

  const result = finish();
  syncDiag(
    `DRIFT SCAN${dryRun ? " (dry run)" : ""}: ${findings.length} finding(s) in ${tablesScanned} table(s), ` +
      `${rowsCompared} rows / ${fieldsCompared} fields compared in ${result.durationMs} ms` +
      (closed ? `, ${closed} closed` : "") +
      (cappedTables.length ? `, capped: ${cappedTables.join(", ")}` : "") +
      // The answer of the API lists every skipped table; the log line shows the first three.
      (skippedTables.length
        ? `, skipped: ${skippedTables.slice(0, 3).join("; ")}${skippedTables.length > 3 ? ` (+${skippedTables.length - 3} more)` : ""}`
        : ""),
  );
  return result;
}

// ------------------------------------------------------------ the daily scan

const DEFAULT_COMPANY_TIMEOUT_MS = 15 * 60_000; // the limit Technical uses for its drift scan

function companyTimeoutMs(): number {
  const raw = process.env.SYNC_DRIFT_COMPANY_TIMEOUT_MS;
  if (raw === undefined || raw.trim() === "") return DEFAULT_COMPANY_TIMEOUT_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_COMPANY_TIMEOUT_MS;
}

// Hours between scans from SYNC_DRIFT_INTERVAL_HOURS (default 24). 0 switches the daily scan off.
export function driftIntervalMs(): number {
  const raw = process.env.SYNC_DRIFT_INTERVAL_HOURS;
  if (raw === undefined || raw.trim() === "") return DAY_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n * 3_600_000 : DAY_MS;
}

export class SyncDriftScheduler {
  private first: NodeJS.Timeout | null = null;
  private every: NodeJS.Timeout | null = null;
  private running = false;
  lastResult: DriftScanResult | null = null;
  lastError: string | null = null;

  // Scans that passed the time limit and are still running, by company: not started again until they end.
  private readonly busy = new Map<string, Promise<unknown>>();

  // `getDb` and `timeoutMs` are test seams. By default every company database is scanned.
  constructor(private readonly getDb?: () => any, private readonly timeoutMs?: number) {}

  async runOnce(): Promise<DriftScanResult | null> {
    if (this.running) return null;
    this.running = true;
    try {
      const results: DriftScanResult[] = [];
      if (this.getDb) results.push(await runDriftScan(this.getDb()));
      else {
        await forEachSyncDatabase<any>(async (db) => { results.push(await runDriftScan(db)); },
          { timeoutMs: this.timeoutMs ?? companyTimeoutMs(), busy: this.busy });
      }
      if (results.length === 0) return null;
      const sum = (k: "tablesScanned" | "rowsCompared" | "fieldsCompared" | "closed") => results.reduce((n, r) => n + r[k], 0);
      const merged: DriftScanResult = {
        ...results[0],
        tablesScanned: sum("tablesScanned"), rowsCompared: sum("rowsCompared"), fieldsCompared: sum("fieldsCompared"), closed: sum("closed"),
        findings: results.flatMap((r) => r.findings),
        skippedTables: results.flatMap((r) => r.skippedTables), cappedTables: results.flatMap((r) => r.cappedTables),
      };
      this.lastResult = merged;
      this.lastError = null;
      return merged;
    } catch (err: any) {
      this.lastError = err?.message ?? String(err);
      console.error(`[Sync] Drift scan failed: ${this.lastError}`);
      return null;
    } finally {
      this.running = false;
    }
  }

  // First scan 15 minutes after start (SYNC_DRIFT_FIRST_RUN_MS), then every SYNC_DRIFT_INTERVAL_HOURS (24).
  start(): void {
    const every = driftIntervalMs();
    if (every <= 0 || this.first || this.every) return;
    const delay = Number(process.env.SYNC_DRIFT_FIRST_RUN_MS);
    this.first = setTimeout(() => {
      this.first = null;
      void this.runOnce();
      this.every = setInterval(() => void this.runOnce(), every);
      this.every.unref?.();
    }, Number.isFinite(delay) && delay >= 0 ? delay : 15 * 60_000);
    this.first.unref?.();
  }

  stop(): void {
    if (this.first) clearTimeout(this.first);
    if (this.every) clearInterval(this.every);
    this.first = null;
    this.every = null;
  }
}

export const syncDriftScheduler = new SyncDriftScheduler();
