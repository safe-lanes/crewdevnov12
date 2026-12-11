// Types and wording for the sync history and problems page (SYN-13). Pure functions,
// no React: the page only displays what these return. The response shapes mirror
// server/v2/sync/syncHistory.ts.

export interface Page<T> { items: T[]; total: number; page: number; pageSize: number }

export interface BatchItem {
  batchId: string; instanceId: string; vesselId: string | null; status: string;
  pushed: number; pulled: number; skipped: number; conflicts: number; error: string | null;
  startedAt: string | null; completedAt: string | null; durationMs: number | null;
}
// Where a conflict stands in the review (migration 0316): new ones are open.
export type ConflictStatus = "open" | "resolved" | "dismissed";
export interface ConflictItem {
  id: string; createdAt: string | null; table: string; rowUuid: string; recordLabel: string | null; field: string | null;
  localValue: string | null; incomingValue: string | null; localChangedAt: string | null;
  incomingChangedAt: string | null;
  // The person who made each change: a name when known, otherwise the id it was logged with.
  localChangedBy: string | null; incomingChangedBy: string | null;
  resolution: string; sender: string | null; receiver: string; batchId: string | null;
  status: ConflictStatus; resolvedChoice: "local" | "incoming" | null; resolvedBy: string | null; resolvedAt: string | null;
  note: string | null;
  // Open and about one field: a value can be chosen. (The dialog asks the server whether it can be done now.)
  canChoose: boolean;
}
export interface PendingLogItem {
  id: string; table: string; rowUuid: string; field: string; op: string; newValue: string | null;
  vesselId: string | null; changedAt: string | null; attempts: number; lastAttemptAt: string | null;
  nextRetryAt: string | null; state: "ready" | "waiting";
}
export interface FailedRowItem {
  table: string; rowUuid: string; error: string | null; attempts: number;
  firstFailedAt: string | null; lastAttemptAt: string | null;
}
export interface ShipItem {
  instanceId: string; vesselUuid: string; isActive: boolean; lastSeenAt: string | null; createdAt: string;
}

export type Tone = "success" | "warning" | "error" | "neutral";

// A batch that is still "started" long after it began was cut off (the ship lost the
// link or stopped), so say so instead of "running".
export const STALE_BATCH_MS = 30 * 60 * 1000;

export function batchStatus(status: string, startedAt: string | null, now: Date = new Date()): { label: string; tone: Tone } {
  switch (status) {
    case "completed": return { label: "Completed", tone: "success" };
    case "partial": return { label: "Completed with problems", tone: "warning" };
    case "failed": return { label: "Failed", tone: "error" };
    case "started": {
      const age = startedAt ? now.getTime() - new Date(startedAt).getTime() : 0;
      return age > STALE_BATCH_MS ? { label: "Did not finish", tone: "warning" } : { label: "Running", tone: "neutral" };
    }
    default: return { label: status, tone: "neutral" };
  }
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${Math.round(s - m * 60)} s`;
}

// Times are shown in UTC, and say so (the clock rule of sync is UTC everywhere).
export function formatUtc(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const date = d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "UTC" });
  return `${date}, ${time} UTC`;
}

// "5 min", "3 h", "2 d": a span, rounded down, for "in …" and "… ago".
export function spanText(ms: number): string {
  const m = Math.floor(Math.max(0, ms) / 60000);
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

export function agoText(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "Never";
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? "Never" : `${spanText(now.getTime() - t)} ago`;
}

// Why a waiting change has not gone yet, and when it will.
export function retryText(item: Pick<PendingLogItem, "attempts" | "nextRetryAt" | "state">, now: Date = new Date()): string {
  if (item.attempts === 0) return "Goes in the next sync";
  if (item.state === "ready" || !item.nextRetryAt) return "Goes in the next sync";
  return `Retried in ${spanText(new Date(item.nextRetryAt).getTime() - now.getTime())}`;
}

export const RESOLUTION_LABELS: Record<string, string> = {
  local_kept: "Kept this side's newer change",
  incoming_applied: "Took the other side's change (it owns the field)",
  unique_key: "Replaced a row that had the same key",
  merged: "Merged two rows for the same month",
};
export const resolutionLabel = (r: string) => RESOLUTION_LABELS[r] ?? r;
export const RESOLUTION_OPTIONS = Object.entries(RESOLUTION_LABELS).map(([value, label]) => ({ value, label }));

export const CONFLICT_STATUS_LABELS: Record<ConflictStatus, string> = { open: "Open", resolved: "Resolved", dismissed: "Dismissed" };
export const conflictStatusLabel = (s: string) => CONFLICT_STATUS_LABELS[s as ConflictStatus] ?? s;

const TABLE_LABELS: Record<string, string> = {
  rh_vessel_records_v2: "Rest hours: vessel month",
  rh_crew_records_v2: "Rest hours: crew summary",
  rh_daily_records_v2: "Rest hours: daily records",
  rh_vessel_violation_comments_v2: "Rest hours: vessel comments",
  rh_office_violation_comments_v2: "Rest hours: office comments",
  rh_nc_reports_v2: "Rest hours: NC reports",
  rh_fixed_tasks_v2: "Rest hours: fixed tasks",
  rh_variable_tasks_v2: "Rest hours: variable tasks",
  rh_dateline_adjustments_v2: "Rest hours: date line",
  vessel_planning_v2: "Vessel planning",
  vessel_planning_attachments_v2: "Vessel planning: attachments",
  adm_vessel_revisions_v2: "Vessel manning revisions",
  adm_training_master_v2: "Training master list",
  adm_company_training_groups_v2: "Training groups",
  adm_available_ranks_v2: "Rank master",
  adm_company_trainings_v2: "Company trainings",
  adm_company_training_requirements_v2: "Training requirements",
  adm_training_matrix_vessel_revisions_v2: "Training matrix (vessel)",
  adm_training_matrix_equivalents_v2: "Training matrix: equivalents",
  crew_assignment_rule_context: "Crew assignment rank",
  crew_training_courses: "Crew training certificates",
  crew_personal_details: "Crew personal details",
  crew_sea_service: "Crew sea service",
};
export const tableLabel = (t: string) => TABLE_LABELS[t] ?? t;
export const TABLE_OPTIONS = Object.entries(TABLE_LABELS).map(([value, label]) => ({ value, label }));

// A ship that has not called the office for this long needs a look (it may be offline
// for a good reason, but the office should know).
export const SHIP_QUIET_DAYS = 3;

export function shipQuiet(ship: Pick<ShipItem, "isActive" | "lastSeenAt">, now: Date = new Date()): boolean {
  if (!ship.isActive) return false;
  if (!ship.lastSeenAt) return true;
  return now.getTime() - new Date(ship.lastSeenAt).getTime() > SHIP_QUIET_DAYS * 24 * 3600 * 1000;
}

// A query string from filters, leaving out empty and "all".
export function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "" || v === "all") continue;
    q.set(k, String(v));
  }
  return q.toString();
}

export const pageCount = (total: number, pageSize: number) => Math.max(1, Math.ceil(total / Math.max(1, pageSize)));

// ----------------------------------------------------------------------- CSV
// Times in CSV are ISO (UTC), so a spreadsheet sorts them; long values are the
// shortened ones the server sent.

export const BATCH_CSV_COLUMNS = [
  { key: "startedAt", label: "Started (UTC)" }, { key: "completedAt", label: "Finished (UTC)" },
  { key: "duration", label: "Duration" }, { key: "instanceId", label: "Instance" }, { key: "vesselId", label: "Vessel" },
  { key: "status", label: "Status" }, { key: "pushed", label: "Sent" }, { key: "pulled", label: "Received" },
  { key: "skipped", label: "Skipped" }, { key: "conflicts", label: "Conflicts" }, { key: "error", label: "Error" },
];
export const batchCsvRow = (b: BatchItem): Record<string, unknown> => ({
  ...b, status: batchStatus(b.status, b.startedAt).label, duration: formatDuration(b.durationMs),
});

export const CONFLICT_CSV_COLUMNS = [
  { key: "createdAt", label: "When (UTC)" }, { key: "tableLabel", label: "Data" }, { key: "rowUuid", label: "Row" },
  { key: "recordLabel", label: "Row description" },
  { key: "field", label: "Field" }, { key: "localValue", label: "This side" }, { key: "incomingValue", label: "Other side" },
  { key: "localChangedAt", label: "This side changed (UTC)" }, { key: "incomingChangedAt", label: "Other side changed (UTC)" },
  { key: "localChangedBy", label: "This side changed by" }, { key: "incomingChangedBy", label: "Other side changed by" },
  { key: "outcome", label: "What happened" }, { key: "sender", label: "Sent by" },
  { key: "statusLabel", label: "Status" }, { key: "choice", label: "Value chosen" },
  { key: "resolvedBy", label: "Settled by" }, { key: "resolvedAt", label: "Settled (UTC)" }, { key: "note", label: "Note" },
];
export const conflictCsvRow = (c: ConflictItem): Record<string, unknown> => ({
  ...c, tableLabel: tableLabel(c.table), outcome: resolutionLabel(c.resolution), statusLabel: conflictStatusLabel(c.status),
  choice: c.resolvedChoice === "local" ? "This side's" : c.resolvedChoice === "incoming" ? "Other side's" : "",
});

export const PENDING_CSV_COLUMNS = [
  { key: "changedAt", label: "Changed (UTC)" }, { key: "tableLabel", label: "Data" }, { key: "rowUuid", label: "Row" },
  { key: "field", label: "Field" }, { key: "newValue", label: "New value" }, { key: "attempts", label: "Attempts" },
  { key: "lastAttemptAt", label: "Last tried (UTC)" }, { key: "retry", label: "Next" },
];
export const pendingCsvRow = (p: PendingLogItem, now: Date = new Date()): Record<string, unknown> => ({
  ...p, tableLabel: tableLabel(p.table), retry: retryText(p, now),
});

export const FAILED_CSV_COLUMNS = [
  { key: "firstFailedAt", label: "First failed (UTC)" }, { key: "tableLabel", label: "Data" }, { key: "rowUuid", label: "Row" },
  { key: "error", label: "Why" }, { key: "attempts", label: "Attempts" }, { key: "lastAttemptAt", label: "Last tried (UTC)" },
];
export const failedCsvRow = (f: FailedRowItem): Record<string, unknown> => ({ ...f, tableLabel: tableLabel(f.table) });
