// Wording for the Conflict Review page (read-only). Kept apart from the component so the
// decisions can be tested without a browser. A conflict here is a record of what sync did
// when a change arrived while the other side had a change of its own; nothing is resolved by hand.

import { resolutionLabel, tableLabel, type ConflictItem } from "@/lib/syncHistoryUi";

export interface ConflictSummary {
  total: number;
  last7Days: number;
  byResolution: Record<string, number>;
  tables: Array<{ table: string; count: number }>;
}

// "office_review_status" -> "Office review status"; null -> "Whole row".
export function fieldLabel(field: string | null | undefined): string {
  if (!field) return "Whole row";
  const words = field.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// The sync table label when there is one, otherwise the table name made readable
// ("crew_assignments" -> "Crew assignments", "appraisal_results_v2" -> "Appraisal results").
export function tableTitle(table: string): string {
  const known = tableLabel(table);
  if (known !== table) return known;
  const words = table.replace(/_v\d+$/, "").replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export type SideTone = "kept" | "other" | "neutral";

export interface ConflictSide {
  title: string;
  value: string | null;
  changedAt: string | null;
  tone: SideTone;
}

// Which value stayed and which did not, from the outcome sync recorded.
//   local_kept        this side's newer change stayed; the incoming one was not applied
//   incoming_applied  the other side owns the field, so its value replaced this side's
//   unique_key / merged  a whole row was replaced or merged; the two values are the row ids, shown as they were
export function conflictSides(c: ConflictItem): { left: ConflictSide; right: ConflictSide } {
  const here = { value: c.localValue, changedAt: c.localChangedAt };
  const there = { value: c.incomingValue, changedAt: c.incomingChangedAt };
  switch (c.resolution) {
    case "local_kept":
      return {
        left: { title: "Kept (this side)", ...here, tone: "kept" },
        right: { title: "Not applied (other side)", ...there, tone: "other" },
      };
    case "incoming_applied":
      return {
        left: { title: "Now in use (other side)", ...there, tone: "kept" },
        right: { title: "Replaced (this side)", ...here, tone: "other" },
      };
    default:
      return {
        left: { title: "This side's row", ...here, tone: "neutral" },
        right: { title: "Other side's row", ...there, tone: "neutral" },
      };
  }
}

export function outcomeTone(resolution: string): "success" | "warning" | "neutral" {
  if (resolution === "local_kept" || resolution === "incoming_applied") return "success";
  if (resolution === "unique_key" || resolution === "merged") return "warning";
  return "neutral";
}

// "12 conflicts recorded, 3 in the last 7 days", for the line above the list.
export function summaryLine(s: ConflictSummary | undefined): string {
  if (!s) return "";
  if (s.total === 0) return "No conflicts have been recorded.";
  const n = (v: number, one: string, many: string) => `${v.toLocaleString("en-US")} ${v === 1 ? one : many}`;
  return `${n(s.total, "conflict", "conflicts")} recorded, ${s.last7Days.toLocaleString("en-US")} in the last 7 days.`;
}

// The two day boxes: both may be empty; "from" must not be after "to".
export function dateRangeError(from: string, to: string): string | null {
  const ok = (v: string) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (!ok(from) || !ok(to)) return "Use dates like 2026-12-31.";
  if (from && to && from > to) return "The first date must not be after the second.";
  return null;
}

// What a card calls the row: its description when known, otherwise a short id.
export function recordTitle(c: ConflictItem): string {
  if (c.recordLabel) return c.recordLabel;
  return c.rowUuid.length > 13 ? `${c.rowUuid.slice(0, 8)}…` : c.rowUuid;
}

export { resolutionLabel };
