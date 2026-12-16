import type {
  CrewMobileHealthItem,
  CrewMobileHealthKey,
  CrewMobileRecordStatus,
} from "../../../../shared/v2/crew-mobile/types";

/** "yyyy-MM-dd" of a saved date (plain date or ISO timestamp); null when empty or invalid. */
export function toDay(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return Number.isNaN(Date.parse(text)) ? null : text;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : localDay(date);
}

export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Same rule as the Crew Info form: expired before today, expiring within two months. */
export function expiryStatus(
  expiry: string | null | undefined,
  now = new Date(),
): Exclude<CrewMobileRecordStatus, "missing"> {
  const day = toDay(expiry);
  if (!day) return null;
  if (day < localDay(now)) return "expired";
  const limit = new Date(now.getFullYear(), now.getMonth() + 2, now.getDate());
  return day <= localDay(limit) ? "expiring" : "valid";
}

export function healthItem(key: CrewMobileHealthKey, statuses: CrewMobileRecordStatus[]): CrewMobileHealthItem {
  const count = (status: CrewMobileRecordStatus) => statuses.filter((s) => s === status).length;
  const expired = count("expired");
  const expiring = count("expiring");
  const level = expired ? "bad" : expiring ? "warn" : count("valid") ? "ok" : "none";
  return { key, level, expired, expiring };
}
