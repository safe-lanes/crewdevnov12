// First-time setup of a blank ship, before anyone can log in (SYN-prov).
//
//   GET  /api/ship-setup/state    what this server is and whether it can be set up now
//   POST /api/ship-setup/import   load a provisioning file (raw bytes)
//
// A new ship has no users and no roles until its first provisioning file is
// imported, so the normal screen (Sync, behind a login) cannot be used for it. These
// two routes take no login and work ONLY while the ship is blank: it is a ship, it
// holds no API key and it has no users. Once it is set up they refuse, and later
// imports need a Vessel Admin on the Sync page. The route lives outside /api/v2, so
// no JWT is asked for.

import express, { Router, type Request, type RequestHandler, type Response } from "express";
import { getBaseDb } from "../db";
import { tenantConnectionManager } from "../../utils/tenantConnectionManager";
import { importBundleFile, isShipBlank } from "./provisioning";
import { getEffectiveInstanceId, isShipInstance } from "./syncRole";
import { SyncRequestError, type Db } from "./syncService";

interface Deps {
  getDb: () => Db;
  // A multi-company office has no single database and is never a ship (test seam).
  multiCompany?: () => boolean;
}

const defaultDeps = (): Deps => ({ getDb: () => getBaseDb() as unknown as Db, multiCompany: () => tenantConnectionManager.isMultiTenantEnabled });

const NOT_A_SHIP: SetupState = {
  role: "office", instanceId: null, canSetup: false,
  message: "This is an office that serves several companies. A provisioning file is imported on the ship.",
};

export interface SetupState {
  role: "ship" | "office" | "unknown";
  instanceId: string | null;
  canSetup: boolean;
  message: string;
}

export async function getSetupState(db: Db): Promise<SetupState> {
  let id: string;
  try {
    id = await getEffectiveInstanceId(db);
  } catch {
    return {
      role: "unknown", instanceId: null, canSetup: false,
      message: "This server has no sync instance id. Set SYNC_INSTANCE_ID=SHIP-<NAME> in the ship's .env and restart it.",
    };
  }
  if (!isShipInstance(id)) {
    return { role: "office", instanceId: id, canSetup: false, message: "This is the office. A provisioning file is imported on the ship." };
  }
  if (!(await isShipBlank(db))) {
    return {
      role: "ship", instanceId: id, canSetup: false,
      message: "This ship is already set up. Sign in as a Vessel Admin and open Sync to import a new file.",
    };
  }
  return { role: "ship", instanceId: id, canSetup: true, message: "This ship is new. Choose the provisioning file made by the office." };
}

function handle(fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return async (req, res) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out);
    } catch (err: any) {
      if (err instanceof SyncRequestError) return void res.status(err.status).json({ error: err.message });
      console.error(`[ShipSetup] ${req.method} ${req.path} failed:`, err?.message ?? err);
      res.status(500).json({ error: "setup_error" });
    }
  };
}

export function createShipSetupRouter(deps: Deps = defaultDeps()): Router {
  const router = Router();

  router.get("/state", handle(async () => (deps.multiCompany?.() ? NOT_A_SHIP : getSetupState(deps.getDb()))));

  router.post("/import", express.raw({ type: () => true, limit: "50mb" }), handle(async (req, res) => {
    if (deps.multiCompany?.()) return void res.status(403).json({ error: NOT_A_SHIP.message });
    const db = deps.getDb();
    const state = await getSetupState(db);
    if (!state.canSetup) return void res.status(403).json({ error: state.message });
    const file = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    return importBundleFile(db, file);
  }));

  return router;
}
