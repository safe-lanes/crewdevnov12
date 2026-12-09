// Wording and decisions for the dashboard cards (Phase A): health, the result of Sync now,
// and the settings card. Kept apart from the components so they can be tested without a
// browser. The shapes mirror the server: GET /health, /settings, POST /prune.

import { describeSyncResult, type SyncRunResult } from "@/lib/syncUi";
import { isHttpUrl } from "@/lib/shipProvisionUi";

export type Tone4 = "success" | "warning" | "error" | "neutral";

// ------------------------------------------------------------------ health

export type HealthLevel = "ok" | "warning" | "critical";

export interface HealthCheckItem {
  status: HealthLevel;
  message: string;
  value: number | null;
  threshold: string | null;
}

export interface HealthReport {
  status: "healthy" | "warning" | "critical";
  role: "ship" | "shore";
  checks: Record<string, HealthCheckItem>;
  checkedAt: string;
}

const CHECK_LABELS: Record<string, string> = {
  clock: "Clock",
  logBacklog: "Changes waiting",
  failedRows: "Stuck rows",
  connection: "Connection",
  staleSync: "Last sync",
  quietShips: "Ships calling in",
};
export const checkLabel = (key: string): string => CHECK_LABELS[key] ?? key;

export function healthTone(status: HealthReport["status"]): Tone4 {
  return status === "healthy" ? "success" : status === "warning" ? "warning" : "error";
}

// The checks that are not fine, serious ones first.
export function problemChecks(r: HealthReport): Array<{ key: string; label: string; status: HealthLevel; message: string }> {
  const rank: Record<HealthLevel, number> = { critical: 0, warning: 1, ok: 2 };
  return Object.entries(r.checks)
    .filter(([, c]) => c.status !== "ok")
    .map(([key, c]) => ({ key, label: checkLabel(key), status: c.status, message: c.message }))
    .sort((a, b) => rank[a.status] - rank[b.status]);
}

export function healthHeadline(r: HealthReport): string {
  const problems = problemChecks(r);
  if (r.status === "healthy") return "Sync is healthy.";
  const n = problems.length;
  return r.status === "critical"
    ? `Sync has a serious problem${n > 1 ? ` (${n} things need attention)` : ""}.`
    : `Sync needs attention: ${n} thing${n === 1 ? "" : "s"} to check.`;
}

// -------------------------------------------------------- result of Sync now

export interface ResultBox {
  label: string;
  value: string;
}

const n = (v: number) => v.toLocaleString("en-US");

// The numbers under the button after a sync: what moved, what is still waiting, how long.
export function resultBoxes(r: SyncRunResult): ResultBox[] {
  const left = (r.remaining?.push ?? 0) + (r.remaining?.pull ?? 0);
  return [
    { label: "Sent", value: `${n(r.pushed.rows)} rows, ${n(r.pushed.logs)} changes` },
    { label: "Received", value: `${n(r.pulled.rows)} rows, ${n(r.pulled.logs)} changes` },
    { label: "Still waiting", value: left === 0 ? "Nothing" : `${n(r.remaining?.push ?? 0)} to send, ${n(r.remaining?.pull ?? 0)} to receive` },
    // The saved "last sync" from /status is one cycle and has no round count.
    { label: "Rounds", value: typeof r.cycles === "number" ? String(r.cycles) : "-" },
    { label: "Took", value: r.durationMs === undefined ? "-" : r.durationMs < 1000 ? `${Math.round(r.durationMs)} ms` : `${(r.durationMs / 1000).toFixed(1)} s` },
  ];
}

export interface ResultLine {
  tone: Tone4;
  text: string;
}

const STOP_TEXT: Record<string, string> = {
  done: "Stopped because nothing is waiting any more.",
  no_progress: "Stopped because the rest could not move this time; it stays queued and is tried again.",
  cap: "Stopped at the limit of rounds for one press. Press Sync now again for the rest.",
  time: "Stopped at the time limit for one press. Press Sync now again for the rest.",
  failed: "Stopped because a round failed.",
  blocked: "Could not start.",
};

// Lines for the log under the result: the headline first, then each problem in red or amber.
export function resultLines(r: SyncRunResult): ResultLine[] {
  const head = describeSyncResult(r);
  const lines: ResultLine[] = [{ tone: head.tone, text: `${head.title}. ${head.detail}` }];
  for (const e of r.errors) lines.push({ tone: "error", text: `Error: ${e}` });
  for (const w of r.warnings) lines.push({ tone: "warning", text: w });
  if (r.stoppedBy && r.stoppedBy !== "done" && STOP_TEXT[r.stoppedBy]) lines.push({ tone: "neutral", text: STOP_TEXT[r.stoppedBy] });
  return lines;
}

// ---------------------------------------------------------------- settings

export interface RetentionDays {
  fieldLogDays: number;
  batchDays: number;
  conflictDays: number;
}

export interface SettingsView {
  role: "ship" | "shore";
  autoSyncEnabled: boolean;
  intervalMinutes: number;
  shoreUrl: string;
  apiKeyConfigured: boolean;
  chunkSize: number;
  requestTimeoutMs: number;
  retention: RetentionDays;
  retentionDefaults: RetentionDays;
}

export interface SettingsForm {
  shoreUrl: string;
  chunkSize: string;
  timeoutSeconds: string;
  retentionFieldLogDays: string;
  retentionBatchDays: string;
  retentionConflictDays: string;
}

export function formFromView(v: SettingsView): SettingsForm {
  return {
    shoreUrl: v.shoreUrl,
    chunkSize: String(v.chunkSize),
    timeoutSeconds: String(Math.round(v.requestTimeoutMs / 1000)),
    retentionFieldLogDays: String(v.retention.fieldLogDays),
    retentionBatchDays: String(v.retention.batchDays),
    retentionConflictDays: String(v.retention.conflictDays),
  };
}

// The limits match the server (syncSettings.ts); the server checks them again.
export const LIMITS = { chunkMin: 10, chunkMax: 1000, timeoutMinSec: 60, timeoutMaxSec: 600, retentionMax: 3650 };

const whole = (text: string): number | null => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : null);

export type PatchResult =
  | { ok: true; patch: Record<string, string | number>; changed: number }
  | { ok: false; error: string };

// Only what was changed, validated. Ship-only fields are left out on the office.
export function buildSettingsPatch(form: SettingsForm, view: SettingsView): PatchResult {
  const patch: Record<string, string | number> = {};
  const ship = view.role === "ship";

  if (ship) {
    if (form.shoreUrl.trim() !== view.shoreUrl) {
      if (!isHttpUrl(form.shoreUrl)) return { ok: false, error: "The office address must start with http:// or https://." };
      patch.shoreUrl = form.shoreUrl.trim();
    }
    if (form.chunkSize.trim() !== String(view.chunkSize)) {
      const c = whole(form.chunkSize);
      if (c === null || c < LIMITS.chunkMin || c > LIMITS.chunkMax) return { ok: false, error: `Batch size must be a whole number from ${LIMITS.chunkMin} to ${LIMITS.chunkMax}.` };
      patch.chunkSize = c;
    }
    if (form.timeoutSeconds.trim() !== String(Math.round(view.requestTimeoutMs / 1000))) {
      const t = whole(form.timeoutSeconds);
      if (t === null || t < LIMITS.timeoutMinSec || t > LIMITS.timeoutMaxSec) return { ok: false, error: `The wait for an answer must be from ${LIMITS.timeoutMinSec} to ${LIMITS.timeoutMaxSec} seconds.` };
      patch.requestTimeoutMs = t * 1000;
    }
  }

  const groups: Array<[keyof SettingsForm, keyof RetentionDays, string, string]> = [
    ["retentionFieldLogDays", "fieldLogDays", "retentionFieldLogDays", "Keep sent changes"],
    ["retentionBatchDays", "batchDays", "retentionBatchDays", "Keep sync history"],
    ["retentionConflictDays", "conflictDays", "retentionConflictDays", "Keep conflicts"],
  ];
  for (const [formKey, viewKey, apiKey, label] of groups) {
    if (form[formKey].trim() !== String(view.retention[viewKey])) {
      const d = whole(form[formKey]);
      if (d === null || d > LIMITS.retentionMax) return { ok: false, error: `${label}: a whole number of days from 0 (keep for ever) to ${LIMITS.retentionMax}.` };
      patch[apiKey] = d;
    }
  }
  return { ok: true, patch, changed: Object.keys(patch).length };
}

// "Keep for ever" or "N days", for the hint under a retention box.
export function keepText(days: number): string {
  return days === 0 ? "kept for ever" : `removed after ${days} day${days === 1 ? "" : "s"}`;
}

// ----------------------------------------------------------------- clean-up

export interface PruneSummary {
  dryRun: boolean;
  fieldLogs: number;
  batches: number;
  conflicts: number;
  total: number;
}

export function describePrune(r: PruneSummary): string {
  if (r.total === 0) return r.dryRun ? "Nothing is old enough to remove." : "Nothing was old enough to remove.";
  const parts = [
    r.fieldLogs > 0 && `${n(r.fieldLogs)} sent change${r.fieldLogs === 1 ? "" : "s"}`,
    r.batches > 0 && `${n(r.batches)} sync record${r.batches === 1 ? "" : "s"}`,
    r.conflicts > 0 && `${n(r.conflicts)} conflict${r.conflicts === 1 ? "" : "s"}`,
  ].filter(Boolean).join(", ");
  return r.dryRun ? `${parts} can be removed.` : `Removed ${parts}.`;
}

// Result of POST /test-connection.
export interface ConnectionTest {
  connected: boolean;
  message: string;
  latencyMs: number | null;
  shoreInstanceId: string | null;
  clockSkewMs: number | null;
}

export function connectionTone(t: ConnectionTest): Tone4 {
  if (!t.connected) return "error";
  return t.clockSkewMs !== null && Math.abs(t.clockSkewMs) > 5000 ? "warning" : "success";
}
