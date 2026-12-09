// Wording and decisions for the Conflict Review page. Kept apart from the component so they can
// be tested without a browser. A conflict is a record of what sync did when a change arrived
// while the other side had a change of its own. A person can leave it, dismiss it, or (for a
// conflict about one field) choose which of the two values the record should have.

import {
  conflictStatusLabel, formatUtc, resolutionLabel, tableLabel, type ConflictItem, type ConflictStatus,
} from "@/lib/syncHistoryUi";

export interface ConflictSummary {
  total: number;
  last7Days: number;
  // Waiting for a person, and every status with its count.
  open: number;
  byStatus: Record<string, number>;
  byResolution: Record<string, number>;
  tables: Array<{ table: string; count: number }>;
}

export type Choice = "local" | "incoming";
export type Side = "ship" | "office";

// One conflict with its full values and what can be done with it now (GET /conflicts/:id).
export interface ConflictDetail extends ConflictItem {
  currentValue: string | null;
  canResolve: boolean;
  cannotResolveReason: string | null;
  allowedChoices: Choice[];
  fieldOwner: Side | null;
  thisSide: Side;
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

// ----------------------------------------------------------------- status

export const STATUS_FILTER_OPTIONS: Array<{ value: ConflictStatus | "all"; label: string }> = [
  { value: "open", label: "Open" },
  { value: "resolved", label: "Resolved" },
  { value: "dismissed", label: "Dismissed" },
  { value: "all", label: "All" },
];

export function statusTone(status: string): "warning" | "success" | "neutral" {
  if (status === "open") return "warning";
  if (status === "resolved") return "success";
  return "neutral";
}

// "Resolved by Asha on 08 Dec 2026, 10:15:00 UTC: the other side's value was chosen."
export function settledText(c: ConflictItem): string | null {
  if (c.status === "open") return null;
  const who = c.resolvedBy ? ` by ${c.resolvedBy}` : "";
  const when = c.resolvedAt ? ` on ${formatUtc(c.resolvedAt)}` : "";
  if (c.status === "dismissed") return `Dismissed${who}${when}.`;
  const what =
    c.resolvedChoice === "local" ? ": this side's value was chosen"
    : c.resolvedChoice === "incoming" ? ": the other side's value was chosen"
    : "";
  return `Resolved${who}${when}${what}.`;
}

// ------------------------------------------------------------------ cards

export type SideTone = "kept" | "other" | "neutral";

export interface ConflictSide {
  title: string;
  value: string | null;
  changedAt: string | null;
  changedBy: string | null;
  tone: SideTone;
  // Which of the two values this is, and whether a person chose it.
  kind: Choice;
  chosen: boolean;
}

// Which value stayed and which did not, from the outcome sync recorded.
//   local_kept        this side's newer change stayed; the incoming one was not applied
//   incoming_applied  the other side owns the field, so its value replaced this side's
//   unique_key / merged  a whole row was replaced or merged; the two values are the row ids, shown as they were
export function conflictSides(c: ConflictItem): { left: ConflictSide; right: ConflictSide } {
  const here = { value: c.localValue, changedAt: c.localChangedAt, changedBy: c.localChangedBy, kind: "local" as const, chosen: c.resolvedChoice === "local" };
  const there = { value: c.incomingValue, changedAt: c.incomingChangedAt, changedBy: c.incomingChangedBy, kind: "incoming" as const, chosen: c.resolvedChoice === "incoming" };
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

// ----------------------------------------------------------------- choosing

export interface ChoiceCard {
  choice: Choice;
  title: string;
  value: string | null;
  changedAt: string | null;
  changedBy: string | null;
  allowed: boolean;
  // Why it cannot be chosen, when it cannot.
  reason: string | null;
}

const SIDE_NAME: Record<Side, string> = { ship: "Ship", office: "Office" };

// The two values to choose between, named after the sides ("Ship's value (this side)").
export function choiceCards(d: ConflictDetail): ChoiceCard[] {
  const other: Side = d.thisSide === "ship" ? "office" : "ship";
  const blocked = d.fieldOwner && d.fieldOwner !== d.thisSide
    ? `The ${d.fieldOwner} owns this field, so only the ${d.fieldOwner} can set a different value.`
    : null;
  const card = (choice: Choice): ChoiceCard => {
    const allowed = d.allowedChoices.includes(choice);
    return {
      choice,
      title: choice === "local" ? `${SIDE_NAME[d.thisSide]}'s value (this side)` : `${SIDE_NAME[other]}'s value (other side)`,
      value: choice === "local" ? d.localValue : d.incomingValue,
      changedAt: choice === "local" ? d.localChangedAt : d.incomingChangedAt,
      changedBy: choice === "local" ? d.localChangedBy : d.incomingChangedBy,
      allowed,
      reason: allowed ? null : blocked,
    };
  };
  return [card("local"), card("incoming")];
}

// What the person is about to do, in one sentence, for the confirm button's help text.
export function choiceConsequence(d: ConflictDetail, choice: Choice): string {
  const other = d.thisSide === "ship" ? "office" : "ship";
  const same = (choice === "local" ? d.localValue : d.incomingValue) === d.currentValue;
  return same
    ? `The record already has this value. It is sent to the ${other} again at the next sync, so both sides end up the same.`
    : `The record changes to this value now and is sent to the ${other} at the next sync, so both sides end up the same.`;
}

// "5 open, 2 resolved, 1 dismissed", for the line above the list.
export function summaryLine(s: ConflictSummary | undefined): string {
  if (!s) return "";
  if (s.total === 0) return "No conflicts have been recorded.";
  const n = (v: number) => v.toLocaleString("en-US");
  const by = (k: string) => s.byStatus?.[k] ?? 0;
  return `${n(s.open ?? by("open"))} open, ${n(by("resolved"))} resolved, ${n(by("dismissed"))} dismissed. ${n(s.last7Days)} recorded in the last 7 days.`;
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

export const NOTE_MAX_CHARS = 500;

export { conflictStatusLabel, resolutionLabel };
