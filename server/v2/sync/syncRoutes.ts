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

import { Router, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { requirePermission } from "../../middleware/requirePermission";
import { getActor } from "../accounts/controllers/_auth";
import { getBaseDb } from "../db";
import { rhPostApply } from "./rhPostApply";
import { autoSyncScheduler, parseSchedulerSettings, type AutoSyncScheduler } from "./autoSyncScheduler";
import { listBatches, listConflicts, listFailedRowsPaged, listPendingLogs, parsePaging } from "./syncHistory";
import { getSyncSettings, setSetting } from "./syncRepository";
import { getEngineState, syncNow, type DrainResult } from "./syncEngine";
import { syncMachineAuth } from "./syncAuth";
import { listShips } from "./syncRepository";
import { getEffectiveInstanceId, isShipInstance } from "./syncRole";
import {
  SyncRequestError, complete, getStatus, initiate, preparePull, receivePush, registerShip,
  rotateShipKey, setShipActiveState, type Db, type PostApply,
} from "./syncService";

export const PROTOCOL_PATHS = ["/api/sync/initiate", "/api/sync/push", "/api/sync/pull", "/api/sync/complete"] as const;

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
  { method: "PUT", path: "/settings", menu: "Sync", action: "edit", ship: true },
  // History and problems (read-only). A ship reads its own side; the office reads its own.
  { method: "GET", path: "/batches", menu: "Sync", action: "view", ship: true },
  { method: "GET", path: "/conflicts", menu: "Sync", action: "view", ship: true },
  { method: "GET", path: "/pending-logs", menu: "Sync", action: "view", ship: true },
  { method: "GET", path: "/failed-rows", menu: "Sync", action: "view", ship: true },
  { method: "GET", path: "/ships", menu: "Sync", action: "view" },
  { method: "POST", path: "/ships", menu: "Sync", action: "create" },
  { method: "POST", path: "/ships/:instanceId/rotate-key", menu: "Sync", action: "edit" },
  { method: "POST", path: "/ships/:instanceId/deactivate", menu: "Sync", action: "edit" },
  { method: "POST", path: "/ships/:instanceId/activate", menu: "Sync", action: "edit" },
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

  // The automatic timer's settings. Validated; unknown keys are refused. Saved, then the
  // timer looks at them again at once (it reads them at every tick anyway).
  router.put("/settings", perm("/settings", "PUT"), handle(async (req) => {
    const db = deps.getDb();
    const id = await getEffectiveInstanceId(db);
    if (!isShipInstance(id)) throw new SyncRequestError(409, "Automatic sync runs on ships only; the office answers ships.");
    const input = parseSchedulerSettings(req.body);
    if (input.autoSyncEnabled !== undefined) await setSetting(db, "auto_sync_enabled", String(input.autoSyncEnabled));
    if (input.intervalMinutes !== undefined) await setSetting(db, "sync_interval_minutes", String(input.intervalMinutes));
    const scheduler = deps.scheduler ?? autoSyncScheduler;
    scheduler.reschedule();
    const s = await getSyncSettings(db);
    return { autoSyncEnabled: s.autoSyncEnabled, intervalMinutes: s.intervalMinutes, scheduler: scheduler.state() };
  }));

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
  router.get("/conflicts", perm("/conflicts", "GET"), handle(async (req) =>
    listConflicts(deps.getDb(), parsePaging(req.query), { resolution: req.query.resolution, table: req.query.table })));
  router.get("/pending-logs", perm("/pending-logs", "GET"), handle(async (req) =>
    listPendingLogs(deps.getDb(), parsePaging(req.query), { instanceId: await getEffectiveInstanceId(deps.getDb()), table: req.query.table })));
  router.get("/failed-rows", perm("/failed-rows", "GET"), handle(async (req) =>
    listFailedRowsPaged(deps.getDb(), parsePaging(req.query), { table: req.query.table })));

  router.get("/ships", perm("/ships", "GET"), handle(async () => ({ ships: await listShips(deps.getDb()) })));
  router.post("/ships", perm("/ships", "POST"), handle(async (req) => registerShip(deps.getDb(), req.body ?? {})));
  router.post("/ships/:instanceId/rotate-key", perm("/ships/:instanceId/rotate-key", "POST"), handle(async (req) => rotateShipKey(deps.getDb(), req.params.instanceId)));
  router.post("/ships/:instanceId/deactivate", perm("/ships/:instanceId/deactivate", "POST"), handle(async (req) => setShipActiveState(deps.getDb(), req.params.instanceId, false)));
  router.post("/ships/:instanceId/activate", perm("/ships/:instanceId/activate", "POST"), handle(async (req) => setShipActiveState(deps.getDb(), req.params.instanceId, true)));
  return router;
}
