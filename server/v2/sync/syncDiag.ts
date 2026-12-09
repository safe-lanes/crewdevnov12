// The sync log (Step 9 of the correction guide; Technical's syncDiagLogger.ts).
//
// One text file per day, sync-diag-YYYY-MM-DD.log (UTC date), in SYNC_LOG_DIR (default
// .private/sync-logs under the working folder, which git ignores). Every line also goes to the console:
//
//   [2026-12-08T10:15:00.000Z] [SyncDiag] [company 3f2a...] sync cycle ok {"pushed":3}
//
// On a multi-company office every line written inside a company carries that company's id, and the
// read functions give a company only its own lines, so one company's administrator never reads
// another's. A line written outside any company (start-up, shutdown) has no tag.
//
// Differences from Technical:
//   - the folder is made when the first line is written, not when the module is loaded;
//   - files older than SYNC_LOG_RETENTION_DAYS (default 90, 0 = keep for ever) are deleted when the first
//     line of a new day is written (Technical never deletes, so its folder only grows);
//   - a line can never break the caller, and a message cannot run over two lines.

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { tenantConnectionManager } from "../../utils/tenantConnectionManager";

const FILE_RE = /^sync-diag-(\d{4}-\d{2}-\d{2})\.log$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export const DEFAULT_RETENTION_DAYS = 90;
export const DEFAULT_MAX_LINES = 20_000;

export interface SyncLogFile {
  filename: string;
  date: string;
  sizeBytes: number;
  modifiedAt: string;
}

export class BadLogDateError extends Error {}

export const syncLogDir = (): string => {
  const dir = process.env.SYNC_LOG_DIR;
  return dir && dir.trim() ? path.resolve(dir.trim()) : path.resolve(process.cwd(), ".private", "sync-logs");
};

// A whole number of days from SYNC_LOG_RETENTION_DAYS; 0 keeps every file. Anything else: the default.
export function retentionDays(): number {
  const raw = process.env.SYNC_LOG_RETENTION_DAYS;
  if (raw === undefined || raw.trim() === "") return DEFAULT_RETENTION_DAYS;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_RETENTION_DAYS;
}

const dayOf = (d: Date): string => d.toISOString().slice(0, 10);
const oneLine = (s: string): string => s.replace(/[\r\n]+/g, " ");

export const companyTag = (company: string): string => `[company ${company}]`;

function currentCompany(): string | null {
  try {
    return tenantConnectionManager.getCurrentTenantId() ?? null;
  } catch {
    return null;
  }
}

export function formatLine(message: string, data?: unknown, now: Date = new Date(), company: string | null = currentCompany()): string {
  let tail = "";
  if (data !== undefined) {
    let text: string;
    if (typeof data === "string") text = data;
    else {
      try {
        text = JSON.stringify(data) ?? String(data);
      } catch {
        text = String(data);
      }
    }
    tail = ` ${oneLine(text)}`;
  }
  return `[${now.toISOString()}] [SyncDiag]${company ? ` ${companyTag(company)}` : ""} ${oneLine(message)}${tail}`;
}

// Deletes the log files older than the retention. Returns how many were deleted.
export function cleanOldSyncLogs(now: Date = new Date(), dir: string = syncLogDir()): number {
  const days = retentionDays();
  if (days <= 0) return 0;
  const cutoff = dayOf(new Date(now.getTime() - days * DAY_MS));
  let removed = 0;
  try {
    for (const name of fs.readdirSync(dir)) {
      const m = FILE_RE.exec(name);
      if (!m || m[1] >= cutoff) continue;
      try {
        fs.unlinkSync(path.join(dir, name));
        removed++;
      } catch {
        // a file that cannot be deleted now is tried again tomorrow
      }
    }
  } catch {
    // no folder yet
  }
  return removed;
}

let ensuredDir: string | null = null;
let lastCleanDay: string | null = null;

// Test seam: forget the folder and the day of the last clean-up.
export const resetSyncLogState = (): void => {
  ensuredDir = null;
  lastCleanDay = null;
};

// Writes one line to the console and to today's file. Never throws.
export function syncDiag(message: string, data?: unknown): void {
  // Unit tests run the sync code inside the test process. They must not fill the real log folder or the
  // console, so under vitest nothing is written unless the test chose a folder (SYNC_LOG_DIR).
  if (process.env.VITEST && !process.env.SYNC_LOG_DIR) return;
  const now = new Date();
  const line = formatLine(message, data, now);
  console.log(line);
  try {
    const dir = syncLogDir();
    if (ensuredDir !== dir) {
      fs.mkdirSync(dir, { recursive: true });
      ensuredDir = dir;
    }
    const day = dayOf(now);
    if (lastCleanDay !== day) {
      lastCleanDay = day;
      cleanOldSyncLogs(now, dir);
    }
    fs.appendFileSync(path.join(dir, `sync-diag-${day}.log`), `${line}\n`);
  } catch {
    // best effort: a log line must never break a sync
  }
}

// The files in the folder, newest day first.
export function listSyncLogs(dir: string = syncLogDir()): SyncLogFile[] {
  try {
    const out: SyncLogFile[] = [];
    for (const name of fs.readdirSync(dir)) {
      const m = FILE_RE.exec(name);
      if (!m) continue;
      const st = fs.statSync(path.join(dir, name));
      out.push({ filename: name, date: m[1], sizeBytes: st.size, modifiedAt: st.mtime.toISOString() });
    }
    return out.sort((a, b) => b.date.localeCompare(a.date));
  } catch {
    return [];
  }
}

// One day's lines as text, or null when there is no file for that day. With `company` only the lines
// of that company are returned (multi-company office). At most `maxLines` of the newest lines.
export async function readSyncLog(
  date: string,
  opts: { company?: string | null; maxLines?: number; dir?: string } = {},
): Promise<string | null> {
  if (!DATE_RE.test(date)) throw new BadLogDateError("The date must look like 2026-12-08.");
  const file = path.join(opts.dir ?? syncLogDir(), `sync-diag-${date}.log`);
  if (!fs.existsSync(file)) return null;

  const max = opts.maxLines && opts.maxLines > 0 ? Math.floor(opts.maxLines) : DEFAULT_MAX_LINES;
  const marker = opts.company ? `[SyncDiag] ${companyTag(opts.company)} ` : null;
  const ring: string[] = [];
  let start = 0;
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (marker && !line.includes(marker)) continue;
    if (ring.length < max) ring.push(line);
    else {
      ring[start] = line;
      start = (start + 1) % max;
    }
  }
  const lines = ring.slice(start).concat(ring.slice(0, start));
  return lines.length ? `${lines.join("\n")}\n` : "";
}
