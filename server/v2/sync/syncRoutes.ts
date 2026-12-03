// HTTP for the sync protocol and its admin (SYN-09).
//
// Two routers, mounted in server/routes.ts:
//
//   /api/sync/*       protocol, ship to office. Machine auth (instance id + API
//                     key headers), no browser session. Outside /api/v2, so the
//                     JWT and tenant middleware do not apply; the paths are also
//                     listed in server/middleware/exemptPaths.ts. Office only: a
//                     ship answers 403.
//   /api/v2/sync/*    admin, for people. JWT + an Access Control permission per
//                     route. Ship users are refused (default deny) except on the
//                     routes marked `ship: true` (status, the "Sync Now" trigger and
//                     the read-only history lists): on a ship those are what the
//                     crew use. The ship registry stays office-only. Every route must be listed in
//                     SYNC_ADMIN_ROUTES; tests/unit/sync-routes.test.ts fails if
//                     one is added unclassified.
//
// Static paths are registered before any :param path.

import express, { Router, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { requirePermission } from "../../middleware/requirePermission";
import { getActor } from "../accounts/controllers/_auth";
import { getBaseDb } from "../db";
import { rhPostApply } from "./rhPostApply";
import { autoSyncScheduler, type AutoSyncScheduler } from "./autoSyncScheduler";
import { conflictSummary, listBatches, listConflicts, listFailedRowsPaged, listPendingLogs, parsePaging } from "./syncHistory";
import { getSyncSettings, setSetting } from "./syncRepository";
import { getTableStats, runHealthCheck } from "./syncHealth";
import { getFleetOverview } from "./syncFleet";
import { RETENTION_DEFAULTS, RETENTION_KEYS, getRetention, pruneSyncData, type Retention } from "./syncPrune";
import { parseSettings, shipOnlyKeysIn } from "./syncSettings";
import { testConnection } from "./syncConnection";
import { getEngineState, syncNow, type DrainResult } from "./syncEngine";
import { syncMachineAuth } from "./syncAuth";
import { listShips } from "./syncRepository";
import { getEffectiveInstanceId, isShipInstance } from "./syncRole";
import {
  createShipBundle, getPublicShoreUrl, importBundleFile, listProvisionVessels, previewShipBundle, previewVesselBundle,
  provisionShipForVessel, savePublicShoreUrl,
} from "./provisioning";
import {
  SyncRequestError, complete, getStatus, initiate, preparePull, receivePush, registerShip,
  rotateShipKey, setShipActiveState, type Db, type PostApply,
} from "./syncService";

export const PROTOCOL_PATHS = ["/api/sync/initiate", "/api/sync/push", "/api/sync/pull", "/api/sync/complete", "/api/sync/ping"] as const;

// Admin routes. `menu`/`action` are the Access Control permission: the dedicated
// 'Sync' menu (migration 0288), not 'Admin', so ships can use sync without getting
// the Admin module. `ship: true`
// lets a ship user reach the route; every other route is office-only.
export const SYNC_ADMIN_ROUTES: ReadonlyArray<{
  method: string; path: string; menu: string; action: "view" | "create" | "edit" | "delete"; ship?: true;
}> = [
  { method: "GET", path: "/status", menu: "Sync", action: "view", ship: true },
  { method: "POST", path: "/trigger", menu: "Sync", action: "edit", ship: true },
  // The automatic timer's two settings (on/off, interval). Ships only; the office has no timer.
  { method: "GET", path: "/settings", menu: "Sync", action: "view", ship: true },
  { method: "PUT", path: "/settings", menu: "Sync", action: "edit", ship: true },
  // Health, table counts, pruning of old bookkeeping, and "test connection" (a ship asks the office to answer a ping).
  { method: "GET", path: "/health", menu: "Sync", action: "view", ship: true },
  { method: "GET", path: "/table-stats", menu: "Sync", action: "view", ship: true },
  { method: "POST", path: "/prune", menu: "Sync", action: "edit", ship: true },
  { method: "POST", path: "/test-connection", menu: "Sync", action: "edit", ship: true },
  // History and problems (read-only). A ship reads its own side; the office reads its own.
  { method: "GET", path: "/batches", menu: "Sync", action: "view", ship: true },
  { method: "GET", path: "/conflicts", menu: "Sync", action: "view", ship: true },
  { method: "GET", path: "/conflicts/summary", menu: "Sync", action: "view", ship: true },
  { method: "GET", path: "/pending-logs", menu: "Sync", action: "view", ship: true },
  { method: "GET", path: "/failed-rows", menu: "Sync", action: "view", ship: true },
  { method: "GET", path: "/ships", menu: "Sync", action: "view" },
  { method: "GET", path: "/fleet-overview", menu: "Sync", action: "view" },
  { method: "POST", path: "/ships", menu: "Sync", action: "create" },
  { method: "POST", path: "/ships/:instanceId/rotate-key", menu: "Sync", action: "edit" },
  { method: "POST", path: "/ships/:instanceId/deactivate", menu: "Sync", action: "edit" },
  { method: "POST", path: "/ships/:instanceId/activate", menu: "Sync", action: "edit" },
  // Provisioning (office only): the address vessels use to reach the office, and the
  // file that sets up a new ship. A ship user never reaches these (default deny).
  { method: "GET", path: "/shore-url", menu: "Sync", action: "view" },
  { method: "PUT", path: "/shore-url", menu: "Sync", action: "edit" },
  { method: "GET", path: "/ships/:instanceId/provision-preview", menu: "Sync", action: "view" },
  { method: "POST", path: "/ships/:instanceId/bundle", menu: "Sync", action: "edit" },
  // Technical's flow: choose a vessel, download. The first download registers the ship and makes its key.
  { method: "GET", path: "/provision/vessels", menu: "Sync", action: "view" },
  { method: "GET", path: "/provision/preview", menu: "Sync", action: "view" },
  { method: "POST", path: "/provision/bundle", menu: "Sync", action: "edit" },
  // Ship side: load a provisioning file. A ship's own admin does this, so the ship may reach it;
  // the handler refuses anything that is not a ship.
  { method: "POST", path: "/provision/import", menu: "Sync", action: "edit", ship: true },
];

interface Deps {
  getDb: () => Db;
  postApply?: PostApply;
  // "Sync Now". Test seam; the default runs the ship engine against the base DB.
  runSyncNow?: () => Promise<DrainResult>;
  // The automatic timer (test seam; the default is the server's).
  scheduler?: Pick<AutoSyncScheduler, "reschedule" | "state">;
}

const defaultDeps = (): Deps => ({
  getDb: () => getBaseDb() as unknown as Db,
  postApply: rhPostApply,
  runSyncNow: () => syncNow({ db: getBaseDb() as unknown as Db }),
});

function handle(fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return async (req, res) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out);
    } catch (err: any) {
      if (err instanceof SyncRequestError) return void res.status(err.status).json({ error: err.message });
      console.error(`[Sync] ${req.method} ${req.path} failed:`, err?.message ?? err);
      res.status(500).json({ error: "sync_error" });
    }
  };
}

// Ships never serve the protocol: only the office does.
export function requireShoreInstance(getDb: () => Db): RequestHandler {
  return async (_req: Request, res: Response, next: NextFunction) => {
    try {
      if (isShipInstance(await getEffectiveInstanceId(getDb()))) {
        return void res.status(403).json({ error: "not_a_shore_instance" });
      }
      next();
    } catch (err: any) {
      console.error("[Sync] instance id unavailable:", err?.message ?? err);
      res.status(503).json({ error: "sync_not_configured" });
    }
  };
}

// ------------------------------------------------------------- protocol

export function createSyncProtocolRouter(deps: Deps = defaultDeps()): Router {
  const router = Router();
  const shore = async () => getEffectiveInstanceId(deps.getDb());

  router.use(requireShoreInstance(deps.getDb));
  router.use(syncMachineAuth(deps.getDb));

  // req.syncShip is set by syncMachineAuth; it is the only source of the vessel.
  router.post("/initiate", handle(async (req) => initiate(deps.getDb(), req.syncShip!, await shore())));
  router.post("/push", handle(async (req) => receivePush(deps.getDb(), req.syncShip!, await shore(), req.body, deps.postApply)));
  router.post("/pull", handle(async (req) => preparePull(deps.getDb(), req.syncShip!, await shore(), req.body ?? {})));
  router.post("/complete", handle(async (req) => complete(deps.getDb(), req.syncShip!, await shore(), req.body)));
  // "Test connection": proves the address, the key and the clock, and changes nothing (no batch is opened).
  router.get("/ping", handle(async (req) => ({ shoreInstanceId: await shore(), serverTime: new Date().toISOString(), vesselUuid: req.syncShip!.vesselUuid })));
  return router;
}

// ----------------------------------------------------------------- admin

const shipAllowed = new Set(SYNC_ADMIN_ROUTES.filter((r) => r.ship).map((r) => `${r.method} ${r.path}`));

// Default deny for ship users: only the routes marked `ship: true` are open to them.
export function denyShipUsers(req: Request, res: Response, next: NextFunction) {
  if (getActor(req).vesselUser && !shipAllowed.has(`${req.method} ${req.path}`)) {
    return void res.status(403).json({ error: "forbidden", message: "Sync administration is office-only." });
  }
  next();
}

export function createSyncAdminRouter(deps: Deps = defaultDeps()): Router {
  const router = Router();
  const perm = (path: string, method: string) => {
    const r = SYNC_ADMIN_ROUTES.find((x) => x.path === path && x.method === method)!;
    return requirePermission(r.menu, r.action);
  };

  router.use(denyShipUsers);

  router.get("/status", perm("/status", "GET"), handle(async () => {
    const db = deps.getDb();
    const id = await getEffectiveInstanceId(db);
    return {
      ...(await getStatus(db, id, isShipInstance(id) ? "ship" : "shore")),
      engine: getEngineState(),
      scheduler: (deps.scheduler ?? autoSyncScheduler).state(),
    };
  }));

  // Settings. GET reads them; PUT validates, saves, and lets the timer look again at once (it also reads
  // them at every tick). Unknown keys are refused. Ship-only keys are refused on the office; retention
  // applies to both.
  const settingsView = async (db: Db, id: string) => {
    const s = await getSyncSettings(db);
    const scheduler = deps.scheduler ?? autoSyncScheduler;
    return {
      role: isShipInstance(id) ? "ship" : "shore",
      autoSyncEnabled: s.autoSyncEnabled, intervalMinutes: s.intervalMinutes,
      shoreUrl: s.shoreUrl, apiKeyConfigured: s.apiKey.length > 0,
      chunkSize: s.chunkSize, requestTimeoutMs: s.requestTimeoutMs,
      retention: await getRetention(db), retentionDefaults: RETENTION_DEFAULTS,
      scheduler: scheduler.state(),
    };
  };

  router.get("/settings", perm("/settings", "GET"), handle(async () => {
    const db = deps.getDb();
    return settingsView(db, await getEffectiveInstanceId(db));
  }));

  router.put("/settings", perm("/settings", "PUT"), handle(async (req) => {
    const db = deps.getDb();
    const id = await getEffectiveInstanceId(db);
    const input = parseSettings(req.body);
    if (!isShipInstance(id)) {
      const keys = shipOnlyKeysIn(input);
      if (keys.length > 0) {
        const timerOnly = keys.every((k) => k === "autoSyncEnabled" || k === "intervalMinutes");
        throw new SyncRequestError(409, timerOnly
          ? "Automatic sync runs on ships only; the office answers ships."
          : `${keys.join(", ")} can only be changed on a ship; the office answers ships.`);
      }
    }
    if (input.autoSyncEnabled !== undefined) await setSetting(db, "auto_sync_enabled", String(input.autoSyncEnabled));
    if (input.intervalMinutes !== undefined) await setSetting(db, "sync_interval_minutes", String(input.intervalMinutes));
    if (input.shoreUrl !== undefined) await setSetting(db, "shore_url", input.shoreUrl);
    if (input.chunkSize !== undefined) await setSetting(db, "chunk_size", String(input.chunkSize));
    if (input.requestTimeoutMs !== undefined) await setSetting(db, "sync_request_timeout_ms", String(input.requestTimeoutMs));
    for (const k of Object.keys(input.retention) as Array<keyof Retention>) {
      await setSetting(db, RETENTION_KEYS[k], String(input.retention[k]));
    }
    if (input.autoSyncEnabled !== undefined || input.intervalMinutes !== undefined) (deps.scheduler ?? autoSyncScheduler).reschedule();
    return settingsView(db, id);
  }));

  router.get("/health", perm("/health", "GET"), handle(async () => {
    const db = deps.getDb();
    return runHealthCheck(db, await getEffectiveInstanceId(db));
  }));
  router.get("/table-stats", perm("/table-stats", "GET"), handle(async () => getTableStats(deps.getDb())));

  // Deletes old bookkeeping that is no longer needed (see syncPrune.ts). dryRun counts only.
  router.post("/prune", perm("/prune", "POST"), handle(async (req) => {
    const dryRun = req.body?.dryRun;
    if (dryRun !== undefined && typeof dryRun !== "boolean") throw new SyncRequestError(400, "dryRun must be true or false.");
    return pruneSyncData(deps.getDb(), { dryRun: dryRun === true });
  }));

  // A ship checks that the office can be reached and accepts its key. Changes nothing.
  router.post("/test-connection", perm("/test-connection", "POST"), handle(async (req) => testConnection(deps.getDb(), req.body ?? {})));

  // "Sync Now": a ship runs cycles until nothing is waiting, or the cap. The office
  // has nothing to trigger: ships call it.
  router.post("/trigger", perm("/trigger", "POST"), handle(async () => {
    const id = await getEffectiveInstanceId(deps.getDb());
    if (!isShipInstance(id)) throw new SyncRequestError(409, "Only a ship can start a sync; the office answers ships.");
    const result = await (deps.runSyncNow ?? (() => syncNow({ db: deps.getDb() })))();
    return result;
  }));

  // History and problems: read-only lists, paged, filtered by whitelisted values.
  router.get("/batches", perm("/batches", "GET"), handle(async (req) =>
    listBatches(deps.getDb(), parsePaging(req.query), { status: req.query.status })));
  // Static path before any :param path.
  router.get("/conflicts/summary", perm("/conflicts/summary", "GET"), handle(async () => conflictSummary(deps.getDb())));
  router.get("/conflicts", perm("/conflicts", "GET"), handle(async (req) =>
    listConflicts(deps.getDb(), parsePaging(req.query), {
      resolution: req.query.resolution, table: req.query.table, from: req.query.from, to: req.query.to,
    })));
  router.get("/pending-logs", perm("/pending-logs", "GET"), handle(async (req) =>
    listPendingLogs(deps.getDb(), parsePaging(req.query), { instanceId: await getEffectiveInstanceId(deps.getDb()), table: req.query.table })));
  router.get("/failed-rows", perm("/failed-rows", "GET"), handle(async (req) =>
    listFailedRowsPaged(deps.getDb(), parsePaging(req.query), { table: req.query.table })));

  router.get("/ships", perm("/ships", "GET"), handle(async () => ({ ships: await listShips(deps.getDb()) })));
  router.get("/fleet-overview", perm("/fleet-overview", "GET"), handle(async () => {
    await office();
    return getFleetOverview(deps.getDb());
  }));
  router.post("/ships", perm("/ships", "POST"), handle(async (req) => registerShip(deps.getDb(), req.body ?? {})));
  router.post("/ships/:instanceId/rotate-key", perm("/ships/:instanceId/rotate-key", "POST"), handle(async (req) => rotateShipKey(deps.getDb(), req.params.instanceId)));
  router.post("/ships/:instanceId/deactivate", perm("/ships/:instanceId/deactivate", "POST"), handle(async (req) => setShipActiveState(deps.getDb(), req.params.instanceId, false)));
  router.post("/ships/:instanceId/activate", perm("/ships/:instanceId/activate", "POST"), handle(async (req) => setShipActiveState(deps.getDb(), req.params.instanceId, true)));
  // Provisioning. Static paths first; the bundle route carries the ship's key in the body
  // (it is checked against the stored hash) and answers with the file itself.
  const office = async () => {
    if (isShipInstance(await getEffectiveInstanceId(deps.getDb()))) {
      throw new SyncRequestError(409, "Provisioning is done on the office, not on a ship.");
    }
  };
  router.get("/shore-url", perm("/shore-url", "GET"), handle(async () => ({ shoreUrl: await getPublicShoreUrl(deps.getDb()) })));
  router.put("/shore-url", perm("/shore-url", "PUT"), handle(async (req) => {
    await office();
    return { shoreUrl: await savePublicShoreUrl(deps.getDb(), req.body?.shoreUrl) };
  }));
  router.get("/ships/:instanceId/provision-preview", perm("/ships/:instanceId/provision-preview", "GET"), handle(async (req) => {
    await office();
    return previewShipBundle(deps.getDb(), req.params.instanceId);
  }));
  router.post("/ships/:instanceId/bundle", perm("/ships/:instanceId/bundle", "POST"), handle(async (req, res) => {
    await office();
    const out = await createShipBundle(deps.getDb(), req.params.instanceId, req.body?.apiKey);
    res.setHeader("Content-Type", "application/gzip");
    res.setHeader("Content-Disposition", `attachment; filename="${out.fileName}"`);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Bundle-Rows", String(out.totalRows));
    res.send(out.file);
  }));
  router.get("/provision/vessels", perm("/provision/vessels", "GET"), handle(async () => {
    await office();
    return { vessels: await listProvisionVessels(deps.getDb()) };
  }));
  router.get("/provision/preview", perm("/provision/preview", "GET"), handle(async (req) => {
    await office();
    return previewVesselBundle(deps.getDb(), req.query.vesselUuid);
  }));
  router.post("/provision/bundle", perm("/provision/bundle", "POST"), handle(async (req, res) => {
    await office();
    const out = await provisionShipForVessel(deps.getDb(), req.body?.vesselUuid);
    res.setHeader("Content-Type", "application/gzip");
    res.setHeader("Content-Disposition", `attachment; filename="${out.fileName}"`);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Bundle-Rows", String(out.totalRows));
    res.setHeader("X-Ship-Id", out.instanceId);
    res.setHeader("X-Ship-Created", out.created ? "1" : "0");
    res.setHeader("X-New-Key", out.newKey ? "1" : "0");
    res.send(out.file);
  }));
  // The file comes as raw bytes (it is gzip), up to 50 MB. A re-import is safe; "replace=1"
  // allows switching an API key or vessel that is already set.
  router.post("/provision/import", perm("/provision/import", "POST"), express.raw({ type: () => true, limit: "50mb" }), handle(async (req) => {
    const file = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    return importBundleFile(deps.getDb(), file, { replaceExisting: req.query.replace === "1" });
  }));
  return router;
}
