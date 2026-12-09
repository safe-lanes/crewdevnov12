// Front door of the sync protocol on a multi-company office (G5). Same design as Technical's
// syncTenantGuard: the office is the only authority on which company a ship belongs to.
//
// /api/sync/* takes no browser login, so the tenant middleware skips it. The ship sends only
// X-Sync-Instance-Id and X-Sync-Api-Key, never a company. In this order:
//
//   1. look the ship up in the MASTER table tenant_instances (instance id -> company, key);
//   2. check the key there, BEFORE any company database is opened;
//   3. open that company and run the rest of the request inside its context, kept open until
//      the response has finished (if it ended when next() returned, later awaits in the
//      handler would lose the company).
//
// An unknown ship, a missing key and a wrong key all answer the same 401, and none of them
// touches a company database. The ship's row in that company's sync_ships (active, one vessel,
// batch belongs to the ship) is still checked afterwards by syncMachineAuth and the service.
//
// Single-company install (no master database): nothing here runs.
import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import {
  TenantDatabaseError,
  TenantInactiveError,
  TenantNotFoundError,
  tenantConnectionManager,
} from "../../utils/tenantConnectionManager";
import { decryptApiKey } from "./syncKeyCrypto";

export const INSTANCE_HEADER = "x-sync-instance-id";
export const KEY_HEADER = "x-sync-api-key";

export interface TenantGate {
  isMultiTenantEnabled: boolean;
  resolveInstanceDomain(instanceId: string): Promise<{ domain: string; syncApiKey: string | null } | null>;
  resolveTenant(domain: string): Promise<{ tuid: string }>;
  runInTenantContext<T>(tuid: string, callback: () => T | Promise<T>, domain?: string): Promise<T>;
}

const sha = (v: string) => createHash("sha256").update(v, "utf8").digest();

// The master row holds the key encrypted (a clear legacy value is read as it is). Both sides are
// hashed first so the compare is constant-time whatever the lengths.
export function keyMatchesMaster(stored: string | null, presented: string): boolean {
  if (!stored || !presented) return false;
  const clear = decryptApiKey(stored);
  return timingSafeEqual(sha(clear), sha(presented));
}

const deny = (res: Response) => res.status(401).json({ error: "unauthorized" });

export function syncTenantContext(manager: TenantGate = tenantConnectionManager): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!manager.isMultiTenantEnabled) return next();

    const instanceId = (req.header(INSTANCE_HEADER) ?? "").trim();
    const apiKey = (req.header(KEY_HEADER) ?? "").trim();
    if (!instanceId || !apiKey) return void deny(res);

    manager
      .resolveInstanceDomain(instanceId)
      .then(async (entry) => {
        // Unknown ship: never route to a default company.
        if (!entry) return void deny(res);
        // Key at master level, before any company database is opened.
        let ok = false;
        try {
          ok = keyMatchesMaster(entry.syncApiKey, apiKey);
        } catch (err: any) {
          console.error(`[Sync] master key of '${instanceId}' cannot be read: ${err?.message ?? err}`);
        }
        if (!ok) return void deny(res);

        const tenant = await manager.resolveTenant(entry.domain);
        await manager.runInTenantContext(
          tenant.tuid,
          () =>
            new Promise<void>((resolve, reject) => {
              res.on("finish", resolve);
              res.on("close", resolve);
              res.on("error", reject);
              next();
            }),
          entry.domain,
        );
      })
      .catch((err) => {
        if (res.headersSent) return;
        // An inactive or removed company answers like a wrong key: the caller learns nothing.
        if (err instanceof TenantNotFoundError || err instanceof TenantInactiveError) return void deny(res);
        if (err instanceof TenantDatabaseError) return void res.status(503).json({ error: "tenant_database_unavailable" });
        console.error("[Sync] tenant resolution failed:", err?.message ?? err);
        res.status(500).json({ error: "sync_tenant_error" });
      });
  };
}
