// Fleet overview (office only): one line per registered ship, and the latest sync activity.
//
// Read-only. The office knows a ship only through what the ship sends it, so everything here
// comes from sync_ships (registration, last call) and sync_batches / sync_conflict_log, where
// the office records each cycle under the ship's instance id.
//
// A ship's status, first rule that matches:
//   deactivated    the ship is switched off (its key is refused)
//   never_synced   registered but it has never finished a sync
//   problems       its latest sync ended partial or failed
//   overdue        its last good sync is more than 48 hours ago
//   stale          its last good sync is more than 24 hours ago
//   synced         its last good sync is within 24 hours

import { sql } from "drizzle-orm";
import type { Queryable } from "./syncRepository";

export type FleetStatus = "deactivated" | "never_synced" | "problems" | "overdue" | "stale" | "synced";

export const FLEET_STALE_HOURS = 24;
export const FLEET_OVERDUE_HOURS = 48;
export const FLEET_ACTIVITY_LIMIT = 20;

const rowsOf = (res: any): any[] => res?.rows ?? res ?? [];
const HOUR_MS = 3_600_000;
const iso = (v: unknown): string | null => (v ? new Date(v as any).toISOString() : null);
const num = (v: unknown): number => Number(v ?? 0);

export interface FleetShip {
  instanceId: string;
  vesselUuid: string;
  vesselName: string | null;
  isActive: boolean;
  status: FleetStatus;
  lastSeenAt: string | null;
  // The last cycle that finished fully (status completed), and the latest cycle of any kind.
  lastGoodSyncAt: string | null;
  lastBatchStatus: string | null;
  lastBatchAt: string | null;
  lastError: string | null;
  recordsPushed24h: number;
  recordsPulled24h: number;
  batches24h: number;
  conflicts: number;
  conflicts7d: number;
}

export interface FleetActivity {
  batchId: string;
  instanceId: string;
  vesselName: string | null;
  status: string;
  recordsPushed: number;
  recordsPulled: number;
  recordsSkipped: number;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface FleetOverview {
  generatedAt: string;
  totals: { ships: number; active: number; synced: number; stale: number; overdue: number; problems: number; neverSynced: number; deactivated: number; conflicts: number };
  ships: FleetShip[];
  activity: FleetActivity[];
}

// The status rules above, kept apart so they can be tested without a database.
export function fleetStatus(
  s: { isActive: boolean; lastGoodSyncAt: string | null; lastBatchStatus: string | null },
  now: Date,
): FleetStatus {
  if (!s.isActive) return "deactivated";
  if (!s.lastGoodSyncAt && !s.lastBatchStatus) return "never_synced";
  if (s.lastBatchStatus === "partial" || s.lastBatchStatus === "failed") return "problems";
  if (!s.lastGoodSyncAt) return "never_synced";
  const age = now.getTime() - new Date(s.lastGoodSyncAt).getTime();
  if (age > FLEET_OVERDUE_HOURS * HOUR_MS) return "overdue";
  if (age > FLEET_STALE_HOURS * HOUR_MS) return "stale";
  return "synced";
}

export async function getFleetOverview(db: Queryable, now: Date = new Date()): Promise<FleetOverview> {
  const ships = rowsOf(await db.execute(sql`
    SELECT s.instance_id, s.vessel_uuid, s.is_active, s.last_seen_at,
           (SELECT v.vessel FROM master_vessels v WHERE v.vessel_uuid::text = s.vessel_uuid LIMIT 1) AS vessel_name,
           (SELECT max(b.completed_at) FROM sync_batches b WHERE b.instance_id = s.instance_id AND b.status = 'completed') AS last_good,
           lb.status AS last_status, lb.started_at AS last_at, lb.error_message AS last_error,
           (SELECT count(*)::int FROM sync_batches b WHERE b.instance_id = s.instance_id AND b.started_at >= now() - interval '24 hours') AS batches_24h,
           (SELECT coalesce(sum(b.records_pushed), 0)::int FROM sync_batches b WHERE b.instance_id = s.instance_id AND b.started_at >= now() - interval '24 hours') AS pushed_24h,
           (SELECT coalesce(sum(b.records_pulled), 0)::int FROM sync_batches b WHERE b.instance_id = s.instance_id AND b.started_at >= now() - interval '24 hours') AS pulled_24h,
           (SELECT count(*)::int FROM sync_conflict_log c WHERE c.sender_instance_id = s.instance_id) AS conflicts,
           (SELECT count(*)::int FROM sync_conflict_log c WHERE c.sender_instance_id = s.instance_id AND c.created_at >= now() - interval '7 days') AS conflicts_7d
    FROM sync_ships s
    LEFT JOIN LATERAL (
      SELECT status, started_at, error_message FROM sync_batches b
      WHERE b.instance_id = s.instance_id AND b.status <> 'started' ORDER BY b.started_at DESC LIMIT 1
    ) lb ON true
    ORDER BY s.instance_id
  `));

  const list: FleetShip[] = ships.map((r) => {
    const base = {
      isActive: !!r.is_active, lastGoodSyncAt: iso(r.last_good), lastBatchStatus: r.last_status ? String(r.last_status) : null,
    };
    return {
      instanceId: String(r.instance_id), vesselUuid: String(r.vessel_uuid), vesselName: r.vessel_name ?? null,
      ...base, status: fleetStatus(base, now), lastSeenAt: iso(r.last_seen_at), lastBatchAt: iso(r.last_at),
      lastError: r.last_error ?? null, recordsPushed24h: num(r.pushed_24h), recordsPulled24h: num(r.pulled_24h),
      batches24h: num(r.batches_24h), conflicts: num(r.conflicts), conflicts7d: num(r.conflicts_7d),
    };
  });

  const names = new Map(list.map((s) => [s.instanceId, s.vesselName]));
  const activity = rowsOf(await db.execute(sql`
    SELECT b.batch_id, b.instance_id, b.status, b.records_pushed, b.records_pulled, b.records_skipped,
           b.error_message, b.started_at, b.completed_at
    FROM sync_batches b WHERE b.instance_id IN (SELECT instance_id FROM sync_ships)
    ORDER BY b.started_at DESC LIMIT ${FLEET_ACTIVITY_LIMIT}
  `)).map((r): FleetActivity => ({
    batchId: String(r.batch_id), instanceId: String(r.instance_id), vesselName: names.get(String(r.instance_id)) ?? null,
    status: String(r.status), recordsPushed: num(r.records_pushed), recordsPulled: num(r.records_pulled),
    recordsSkipped: num(r.records_skipped), errorMessage: r.error_message ?? null,
    startedAt: iso(r.started_at)!, completedAt: iso(r.completed_at),
  }));

  const count = (st: FleetStatus) => list.filter((s) => s.status === st).length;
  return {
    generatedAt: now.toISOString(),
    totals: {
      ships: list.length, active: list.filter((s) => s.isActive).length, synced: count("synced"), stale: count("stale"),
      overdue: count("overdue"), problems: count("problems"), neverSynced: count("never_synced"),
      deactivated: count("deactivated"), conflicts: list.reduce((n, s) => n + s.conflicts, 0),
    },
    ships: list,
    activity,
  };
}
