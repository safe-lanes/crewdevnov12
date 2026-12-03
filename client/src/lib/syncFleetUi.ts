// Wording for the Fleet Overview page (office only). Kept apart from the component so the
// decisions can be tested without a browser.

import { agoText, spanText } from "@/lib/syncHistoryUi";

export type FleetStatus = "deactivated" | "never_synced" | "problems" | "overdue" | "stale" | "synced";

export interface FleetShip {
  instanceId: string; vesselUuid: string; vesselName: string | null; isActive: boolean; status: FleetStatus;
  lastSeenAt: string | null; lastGoodSyncAt: string | null; lastBatchStatus: string | null; lastBatchAt: string | null;
  lastError: string | null; recordsPushed24h: number; recordsPulled24h: number; batches24h: number;
  conflicts: number; conflicts7d: number;
}

export interface FleetActivity {
  batchId: string; instanceId: string; vesselName: string | null; status: string; recordsPushed: number;
  recordsPulled: number; recordsSkipped: number; errorMessage: string | null; startedAt: string; completedAt: string | null;
}

export interface FleetOverview {
  generatedAt: string;
  totals: { ships: number; active: number; synced: number; stale: number; overdue: number; problems: number; neverSynced: number; deactivated: number; conflicts: number };
  ships: FleetShip[];
  activity: FleetActivity[];
}

export const FLEET_STATUS: Record<FleetStatus, { label: string; tone: "success" | "warning" | "error" | "neutral"; hint: string }> = {
  synced: { label: "Synced", tone: "success", hint: "Last good sync within 24 hours." },
  stale: { label: "Stale", tone: "warning", hint: "Last good sync more than 24 hours ago." },
  overdue: { label: "Overdue", tone: "error", hint: "Last good sync more than 48 hours ago." },
  problems: { label: "Problems", tone: "error", hint: "Its latest sync ended partly or failed." },
  never_synced: { label: "Never synced", tone: "neutral", hint: "Registered, but no sync has finished yet." },
  deactivated: { label: "Deactivated", tone: "neutral", hint: "Switched off; the office refuses its key." },
};

export const fleetStatusLabel = (s: FleetStatus): string => FLEET_STATUS[s]?.label ?? s;

// What the table shows for a ship: the vessel name, or its id when the vessel is not in the list.
export const shipTitle = (s: Pick<FleetShip, "vesselName" | "instanceId">): string => s.vesselName || s.instanceId;

// "3h ago" for a time, "Never" for none.
export const lastSyncText = (iso: string | null, now: Date = new Date()): string => agoText(iso, now);

// One line saying how the last day went for a ship.
export function activityText(s: Pick<FleetShip, "batches24h" | "recordsPushed24h" | "recordsPulled24h">): string {
  if (s.batches24h === 0) return "No sync in the last 24 hours";
  const n = (v: number) => v.toLocaleString("en-US");
  return `${n(s.batches24h)} ${s.batches24h === 1 ? "sync" : "syncs"}, sent ${n(s.recordsPushed24h)}, received ${n(s.recordsPulled24h)}`;
}

// How long a batch took, "—" while it has not finished.
export function durationText(startedAt: string, completedAt: string | null): string {
  if (!completedAt) return "—";
  const ms = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  return Number.isFinite(ms) && ms >= 0 ? spanText(ms) : "—";
}

// A ship that needs someone to look at it.
export const needsAttention = (s: Pick<FleetShip, "status">): boolean =>
  s.status === "problems" || s.status === "overdue";

// The line above the table.
export function fleetSummaryLine(t: FleetOverview["totals"] | undefined): string {
  if (!t) return "";
  if (t.ships === 0) return "No ships are registered yet.";
  const attention = t.problems + t.overdue;
  const base = `${t.ships} ${t.ships === 1 ? "ship" : "ships"} registered, ${t.synced} synced in the last 24 hours.`;
  return attention > 0 ? `${base} ${attention} ${attention === 1 ? "needs" : "need"} attention.` : base;
}
