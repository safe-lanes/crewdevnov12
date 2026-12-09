// What the Sync settings cards may change (Phase A of the dashboard).
//
// Validated here, saved by the route. Unknown keys are refused, never ignored: a misspelt
// key must not look like a saved setting. Ship-only keys sent to the office are refused by
// the route (409); retention applies to both.

import { SyncRequestError } from "./syncService";
import { MAX_INTERVAL_MINUTES, MIN_INTERVAL_MINUTES } from "./autoSyncScheduler";
import { MAX_RETENTION_DAYS, type Retention } from "./syncPrune";
import { validateShoreUrl } from "./provisioning";

export interface SettingsInput {
  autoSyncEnabled?: boolean;
  intervalMinutes?: number;
  shoreUrl?: string;
  chunkSize?: number;
  requestTimeoutMs?: number;
  retention: Partial<Retention>;
}

export const SHIP_ONLY_KEYS = ["autoSyncEnabled", "intervalMinutes", "shoreUrl", "chunkSize", "requestTimeoutMs"] as const;
export const CHUNK_MIN = 10;
// The one maximum: a ship's setting, and the most rows the office returns per pull call.
export const CHUNK_MAX = 1000;
export const TIMEOUT_MIN_MS = 60_000;
export const TIMEOUT_MAX_MS = 600_000;

const RETENTION_FIELDS: Record<string, keyof Retention> = {
  retentionFieldLogDays: "fieldLogDays",
  retentionBatchDays: "batchDays",
  retentionConflictDays: "conflictDays",
};
const KNOWN = new Set<string>([...SHIP_ONLY_KEYS, ...Object.keys(RETENTION_FIELDS)]);

const whole = (v: unknown, min: number, max: number, message: string): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new SyncRequestError(400, message);
  return v;
};

export function parseSettings(body: unknown): SettingsInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new SyncRequestError(400, "Body must be an object.");
  const b = body as Record<string, unknown>;
  const unknown = Object.keys(b).filter((k) => !KNOWN.has(k));
  if (unknown.length > 0) throw new SyncRequestError(400, `Unknown setting: ${unknown.join(", ")}.`);
  if (Object.keys(b).length === 0) throw new SyncRequestError(400, "Send at least one setting.");

  const out: SettingsInput = { retention: {} };
  if (b.autoSyncEnabled !== undefined) {
    if (typeof b.autoSyncEnabled !== "boolean") throw new SyncRequestError(400, "autoSyncEnabled must be true or false.");
    out.autoSyncEnabled = b.autoSyncEnabled;
  }
  if (b.intervalMinutes !== undefined) {
    const n = b.intervalMinutes;
    if (typeof n !== "number" || !Number.isInteger(n) || (n !== 0 && (n < MIN_INTERVAL_MINUTES || n > MAX_INTERVAL_MINUTES))) {
      throw new SyncRequestError(400, `intervalMinutes must be 0 (manual only) or a whole number from ${MIN_INTERVAL_MINUTES} to ${MAX_INTERVAL_MINUTES}.`);
    }
    out.intervalMinutes = n;
  }
  if (b.shoreUrl !== undefined) out.shoreUrl = validateShoreUrl(b.shoreUrl);
  if (b.chunkSize !== undefined) out.chunkSize = whole(b.chunkSize, CHUNK_MIN, CHUNK_MAX, `chunkSize must be a whole number from ${CHUNK_MIN} to ${CHUNK_MAX}.`);
  if (b.requestTimeoutMs !== undefined) {
    out.requestTimeoutMs = whole(b.requestTimeoutMs, TIMEOUT_MIN_MS, TIMEOUT_MAX_MS, `requestTimeoutMs must be a whole number of milliseconds from ${TIMEOUT_MIN_MS} to ${TIMEOUT_MAX_MS}.`);
  }
  for (const [key, field] of Object.entries(RETENTION_FIELDS)) {
    if (b[key] !== undefined) {
      out.retention[field] = whole(b[key], 0, MAX_RETENTION_DAYS, `${key} must be a whole number of days from 0 (keep for ever) to ${MAX_RETENTION_DAYS}.`);
    }
  }
  return out;
}

// The keys of this input that only a ship may change.
export function shipOnlyKeysIn(input: SettingsInput): string[] {
  return SHIP_ONLY_KEYS.filter((k) => input[k] !== undefined);
}
