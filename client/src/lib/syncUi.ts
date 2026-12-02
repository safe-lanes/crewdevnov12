// What the Sync Now button says (SYN-12). Kept apart from the component so the
// wording and the decisions can be tested without a browser.
//
// The shapes mirror the server: POST /api/v2/sync/trigger (DrainResult) and
// GET /api/v2/sync/status.

export type SyncRunStatus =
  | "ok" | "partial" | "failed" | "busy" | "not_a_ship" | "not_configured" | "clock_not_ok";

export type SyncStopReason = "done" | "no_progress" | "cap" | "time" | "failed" | "blocked";

export interface SyncRunResult {
  cycles: number;
  status: SyncRunStatus;
  // Why Sync Now stopped (absent on a single cycle, as in the status's last run).
  stoppedBy?: SyncStopReason;
  pushed: { rows: number; logs: number };
  pulled: { rows: number; logs: number };
  // Still waiting after the last cycle: items to send, items to receive.
  remaining?: { push: number; pull: number };
  capped: boolean;
  durationMs?: number;
  errors: string[];
  warnings: string[];
}

export interface SyncStatus {
  instanceId: string;
  role: "ship" | "shore";
  settings: { shoreUrl: string; apiKeyConfigured: boolean; autoSyncEnabled: boolean; intervalMinutes: number };
  clock: { ok: boolean; problems: string[] };
  pendingLogs: number;
  failedRows: { count: number; sample: Array<{ tableName: string; rowUuid: string; error: string | null; attempts: number }> };
  engine: { running: string[]; last: (SyncRunResult & { finishedAt: string; batchId?: string | null }) | null };
  // The automatic timer (ships only; on the office it is never running).
  scheduler?: SchedulerState;
  // On the office: the registered ships (the office's status lists them; a ship's is empty).
  ships?: Array<{ instanceId: string; vesselUuid: string; isActive: boolean; lastSeenAt: string | null; createdAt: string }>;
}

export interface SchedulerState {
  running: boolean;
  enabled: boolean;
  intervalMinutes: number;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: string | null;
  consecutiveFailures: number;
  runningNow: boolean;
}

export type Tone = "success" | "warning" | "error";

export interface SyncMessage {
  tone: Tone;
  title: string;
  detail: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// "3 to send, 2 to receive", leaving out a side with nothing waiting.
export function waitingText(remaining: { push: number; pull: number } | undefined): string {
  if (!remaining) return "";
  const parts: string[] = [];
  if (remaining.push > 0) parts.push(`${remaining.push} to send`);
  if (remaining.pull > 0) parts.push(`${remaining.pull} to receive`);
  return parts.join(", ");
}

// The server's error text is JSON like {"error":"..."} behind "403: ".
export function parseApiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const m = /^(\d{3}):\s*([\s\S]*)$/.exec(raw);
  const body = m ? m[2] : raw;
  try {
    const j = JSON.parse(body);
    return String(j.message ?? j.error ?? body);
  } catch {
    return body;
  }
}

export function describeSyncResult(r: SyncRunResult): SyncMessage {
  const first = r.errors[0] ?? "";
  switch (r.status) {
    case "not_a_ship":
      return { tone: "warning", title: "Nothing to start here", detail: "This is the office. Ships start the sync; the office answers." };
    case "not_configured":
      return { tone: "error", title: "Sync is not set up on this ship", detail: first || "The office address, key or vessel is missing." };
    case "clock_not_ok":
      return { tone: "error", title: "Sync is blocked by the clock settings", detail: `${first} Your changes are safe and will be sent once this is fixed.` };
    case "busy":
      return { tone: "warning", title: "A sync is already running", detail: "Wait for it to finish, then press Sync again if needed." };
    case "failed":
      return { tone: "error", title: "Sync did not finish", detail: `${first || "The office could not be reached."} Your changes are safe and will be sent next time.` };
  }

  const sent = r.pushed.rows + r.pushed.logs;
  const got = r.pulled.rows + r.pulled.logs;
  const parts: string[] = [];
  if (sent > 0) parts.push(`sent ${plural(sent, "change", "changes")}`);
  if (got > 0) parts.push(`received ${plural(got, "change", "changes")}`);
  let detail = parts.length > 0 ? `${parts.join(", ")}.`.replace(/^./, (c) => c.toUpperCase()) : "Already up to date.";
  const waiting = waitingText(r.remaining);
  const left = (r.remaining?.push ?? 0) + (r.remaining?.pull ?? 0);
  if (r.capped && left > 0) {
    // It stopped on purpose (cycle cap or time budget) with work still waiting.
    detail += ` More is waiting (${waiting}): press Sync again.`;
  } else if (r.capped) {
    detail += " More may be waiting: press Sync again.";
  }

  const problems = r.status === "partial" ? r.errors : [];
  if (problems.length > 0) {
    return { tone: "warning", title: "Synced with problems", detail: `${detail} ${problems[0]}` };
  }
  if (r.stoppedBy === "no_progress" && left > 0) {
    // Items that could not move this time; they stay queued and are tried again.
    return { tone: "warning", title: "Synced, with items still waiting", detail: `${detail} ${waiting} could not move this time and stay queued.` };
  }
  if (r.warnings.length > 0) {
    return { tone: "warning", title: "Synced, with something to check", detail: `${detail} ${r.warnings[0]}` };
  }
  return { tone: "success", title: "Sync complete", detail };
}

// Why the button cannot be pressed, or null when it can.
export function syncBlockedReason(s: SyncStatus | undefined): string | null {
  if (!s) return "Checking sync…";
  if (s.engine.running.length > 0) return "A sync is running.";
  if (!s.settings.shoreUrl || !s.settings.apiKeyConfigured) return "Sync is not set up on this ship (office address or key missing).";
  if (!s.clock.ok) return s.clock.problems[0] ?? "The clock settings block sync.";
  return null;
}

// Whether the indicator dot shows: something is waiting, stuck, or wrong.
export function syncNeedsAttention(s: SyncStatus | undefined): boolean {
  if (!s) return false;
  return s.pendingLogs > 0 || s.failedRows.count > 0 || !s.clock.ok || s.engine.last?.status === "failed";
}

// ----------------------------------------------------- automatic sync settings
// The limits match the server (autoSyncScheduler.ts); the server checks them again.

export const MIN_INTERVAL_MINUTES = 5;
export const MAX_INTERVAL_MINUTES = 10_080;

export const INTERVAL_PRESETS: Array<{ minutes: number; label: string }> = [
  { minutes: 15, label: "Every 15 minutes" }, { minutes: 30, label: "Every 30 minutes" },
  { minutes: 60, label: "Every hour" }, { minutes: 180, label: "Every 3 hours" },
  { minutes: 360, label: "Every 6 hours" }, { minutes: 720, label: "Every 12 hours" },
  { minutes: 1440, label: "Once a day" },
];

// The text of the interval box -> minutes, or the reason it cannot be used.
export function parseInterval(text: string): { ok: true; minutes: number } | { ok: false; error: string } {
  const t = text.trim();
  if (t === "") return { ok: false, error: "Enter a number of minutes." };
  if (!/^\d+$/.test(t)) return { ok: false, error: "Use a whole number of minutes." };
  const n = Number(t);
  if (n === 0) return { ok: true, minutes: 0 };
  if (n < MIN_INTERVAL_MINUTES) return { ok: false, error: `At least ${MIN_INTERVAL_MINUTES} minutes (or 0 for manual only).` };
  if (n > MAX_INTERVAL_MINUTES) return { ok: false, error: `At most ${MAX_INTERVAL_MINUTES} minutes (one week).` };
  return { ok: true, minutes: n };
}

export function intervalText(minutes: number): string {
  if (minutes <= 0) return "manual only";
  if (minutes < 60) return `every ${minutes} min`;
  if (minutes % 1440 === 0) return minutes === 1440 ? "once a day" : `every ${minutes / 1440} days`;
  if (minutes % 60 === 0) return minutes === 60 ? "every hour" : `every ${minutes / 60} h`;
  return `every ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

// One line about the timer for the header dropdown and the card. On/off and the
// interval come from the SAVED settings (always current); the timer's own state is
// used only for what it alone knows: whether it is running, and when it runs next.
// (The timer reads the settings at each tick, so its copy can be a few minutes old.)
export function schedulerSummary(
  s: SchedulerState | undefined,
  settings: { autoSyncEnabled: boolean; intervalMinutes: number },
  now: Date = new Date(),
): string {
  if (!s || !s.running) return "Automatic sync is not running on this server.";
  if (!settings.autoSyncEnabled || settings.intervalMinutes <= 0) return "Automatic sync is off: syncs start only when someone presses Sync now.";
  const parts = [`Automatic sync is on, ${intervalText(settings.intervalMinutes)}.`];
  if (s.runningNow) parts.push("Running now.");
  else if (s.nextRunAt) {
    const ms = new Date(s.nextRunAt).getTime() - now.getTime();
    parts.push(ms <= 0 ? "Next run is due now." : `Next run in ${span(ms)}.`);
  }
  if (s.consecutiveFailures > 0) parts.push(`The last ${s.consecutiveFailures === 1 ? "attempt" : `${s.consecutiveFailures} attempts`} failed, so it is retrying sooner.`);
  return parts.join(" ");
}

function span(ms: number): string {
  const m = Math.floor(Math.max(0, ms) / 60000);
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ${m % 60} min`.replace(" 0 min", "") : `${Math.floor(h / 24)} d`;
}
