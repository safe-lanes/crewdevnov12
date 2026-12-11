import express from "express";
import request from "supertest";
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "../helpers/syncFakeDb";
import {
  API_KEY_HEADER,
  INSTANCE_HEADER,
  authenticateShip,
  generateApiKey,
  hashApiKey,
  syncMachineAuth,
} from "../../server/v2/sync/syncAuth";
import { syncTenantContext, type TenantGate } from "../../server/v2/sync/syncTenant";
import { TenantInactiveError, TenantNotFoundError, TenantDatabaseError } from "../../server/utils/tenantConnectionManager";

// Machine authentication: a ship sends two headers, the office checks them against sync_ships (and, on a
// multi-company office, against the master table first). Every failure must look the same from outside.

vi.mock("../../server/v2/db", () => ({ getDb: () => ({}) }));

const KEY = "the-ship-key";
const shipRow = (over: Record<string, unknown> = {}) => ({
  instance_id: "SHIP-GASMIA", vessel_uuid: "v-gasmia", is_active: true, last_seen_at: null,
  created_at: new Date("2026-01-01T00:00:00Z"), api_key_hash: hashApiKey(KEY), api_key: KEY, ...over,
});
const dbWith = (row: Record<string, unknown> | null) =>
  new FakeDb().on("FROM sync_ships WHERE instance_id", row ? [row] : []);

describe("keys", () => {
  it("hashApiKey is the sha256 hex of the key, the same every time", () => {
    expect(hashApiKey("abc")).toBe(createHash("sha256").update("abc", "utf8").digest("hex"));
    expect(hashApiKey("abc")).toBe(hashApiKey("abc"));
    expect(hashApiKey("abc")).not.toBe(hashApiKey("abd"));
    expect(hashApiKey("abc")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("generateApiKey gives 32 random bytes, URL-safe, never the same twice", () => {
    const keys = new Set(Array.from({ length: 50 }, () => generateApiKey()));
    expect(keys.size).toBe(50);
    for (const k of keys) expect(k).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("the header names are the lower-case names a ship sends", () => {
    expect(INSTANCE_HEADER).toBe("x-sync-instance-id");
    expect(API_KEY_HEADER).toBe("x-sync-api-key");
  });
});

describe("authenticateShip", () => {
  it("returns the ship's id and its ONE vessel when instance, key and state are right", async () => {
    expect(await authenticateShip(dbWith(shipRow()), "SHIP-GASMIA", KEY)).toEqual({ instanceId: "SHIP-GASMIA", vesselUuid: "v-gasmia" });
  });

  it("trims the headers", async () => {
    expect(await authenticateShip(dbWith(shipRow()), "  SHIP-GASMIA ", ` ${KEY}\n`)).not.toBeNull();
  });

  it.each([
    ["no instance id", undefined, KEY],
    ["an empty instance id", "  ", KEY],
    ["no key", "SHIP-GASMIA", undefined],
    ["an empty key (not configured is never valid)", "SHIP-GASMIA", "   "],
    ["an id that is not a ship (the office id)", "OFFICE-A", KEY],
  ])("refuses %s without reading the database", async (_n, id, key) => {
    const db = dbWith(shipRow());
    expect(await authenticateShip(db, id, key)).toBeNull();
    expect(db.calls).toHaveLength(0);
  });

  it("refuses a wrong key, also one of another length or differing in one character", async () => {
    const db = dbWith(shipRow());
    expect(await authenticateShip(db, "SHIP-GASMIA", "wrong")).toBeNull();
    expect(await authenticateShip(db, "SHIP-GASMIA", KEY + "x")).toBeNull();
    expect(await authenticateShip(db, "SHIP-GASMIA", KEY.replace("-", "_"))).toBeNull();
  });

  it("refuses an unknown ship", async () => {
    expect(await authenticateShip(dbWith(null), "SHIP-NOBODY", KEY)).toBeNull();
  });

  it("refuses an inactive ship even with the right key", async () => {
    expect(await authenticateShip(dbWith(shipRow({ is_active: false })), "SHIP-GASMIA", KEY)).toBeNull();
  });

  it("a ship with no stored hash cannot be matched by the hash of an empty or odd key", async () => {
    expect(await authenticateShip(dbWith(shipRow({ api_key_hash: "" })), "SHIP-GASMIA", KEY)).toBeNull();
  });

  it("an unknown ship still costs a comparison against a hash (the answer time does not say which ids exist)", async () => {
    // Not a timing measurement: a source check that the unknown-ship branch compares as well.
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("server/v2/sync/syncAuth.ts", "utf8");
    expect(src).toMatch(/ship\?\.apiKeyHash \?\? hashApiKey\("no-such-ship"\)/);
    expect(src).toMatch(/timingSafeEqual/);
  });
});

describe("syncMachineAuth (Express middleware)", () => {
  function app(db: { execute: (q: any) => Promise<any> } | (() => never)) {
    const a = express();
    a.use(syncMachineAuth(() => (typeof db === "function" ? db() : db)));
    a.get("/p", (req, res) => res.json({ ship: req.syncShip ?? null }));
    return a;
  }
  const call = (a: express.Express, headers: Record<string, string> = {}) => request(a).get("/p").set(headers);

  it("lets a registered ship through and binds the request to its vessel (never to a vessel named by the caller)", async () => {
    const db = dbWith(shipRow()).on("UPDATE sync_ships SET last_seen_at", []);
    const res = await call(app(db), { [INSTANCE_HEADER]: "SHIP-GASMIA", [API_KEY_HEADER]: KEY });
    expect(res.status).toBe(200);
    expect(res.body.ship).toEqual({ instanceId: "SHIP-GASMIA", vesselUuid: "v-gasmia" });
  });

  it("a failed last-seen stamp does not fail the call", async () => {
    const db = dbWith(shipRow()).on("UPDATE sync_ships SET last_seen_at", () => { throw new Error("read-only"); });
    const res = await call(app(db), { [INSTANCE_HEADER]: "SHIP-GASMIA", [API_KEY_HEADER]: KEY });
    expect(res.status).toBe(200);
  });

  it("every kind of failure gives the same 401 and body, so the caller cannot tell them apart", async () => {
    const cases: Array<[string, express.Express, Record<string, string>]> = [
      ["no headers", app(dbWith(shipRow())), {}],
      ["unknown ship", app(dbWith(null)), { [INSTANCE_HEADER]: "SHIP-NOBODY", [API_KEY_HEADER]: KEY }],
      ["wrong key", app(dbWith(shipRow())), { [INSTANCE_HEADER]: "SHIP-GASMIA", [API_KEY_HEADER]: "wrong" }],
      ["inactive ship", app(dbWith(shipRow({ is_active: false }))), { [INSTANCE_HEADER]: "SHIP-GASMIA", [API_KEY_HEADER]: KEY }],
      ["not a ship id", app(dbWith(shipRow())), { [INSTANCE_HEADER]: "OFFICE-A", [API_KEY_HEADER]: KEY }],
    ];
    const answers = [];
    for (const [, a, headers] of cases) {
      const res = await call(a, headers);
      answers.push({ status: res.status, body: res.body, type: res.headers["content-type"] });
    }
    for (const a of answers) expect(a).toEqual({ status: 401, body: { error: "unauthorized" }, type: answers[0].type });
  });

  it("a database failure is a 500, not an accidental pass and not a 401 that would send the ship to re-register", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call(app(() => { throw new Error("db down"); }), { [INSTANCE_HEADER]: "SHIP-GASMIA", [API_KEY_HEADER]: KEY });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "sync_auth_error" });
  });
});

describe("syncTenantContext (the multi-company front door)", () => {
  interface Entry { domain: string; syncApiKey: string | null }
  function gate(over: Partial<TenantGate> & { entry?: Entry | null } = {}) {
    const events: string[] = [];
    const g: TenantGate = {
      isMultiTenantEnabled: true,
      resolveInstanceDomain: vi.fn(async () => (over.entry === undefined ? { domain: "alpha.test", syncApiKey: KEY } : over.entry)),
      resolveTenant: vi.fn(async () => ({ tuid: "tenant-alpha" })),
      runInTenantContext: vi.fn(async (_t: string, cb: () => any) => { events.push("context-open"); const r = await cb(); events.push("context-closed"); return r; }) as any,
      ...over,
    } as TenantGate;
    return { g, events };
  }
  function app(g: TenantGate, events: string[] = []) {
    const a = express();
    a.use(syncTenantContext(g));
    a.get("/p", (_req, res) => { events.push("handler"); res.json({ ok: true }); });
    return a;
  }
  const headers = { [INSTANCE_HEADER]: "SHIP-GASMIA", [API_KEY_HEADER]: KEY };

  beforeEach(() => vi.restoreAllMocks());

  it("a single-company install is not touched: no lookup, the request goes on", async () => {
    const { g } = gate({ isMultiTenantEnabled: false });
    const res = await request(app(g)).get("/p");
    expect(res.status).toBe(200);
    expect(g.resolveInstanceDomain).not.toHaveBeenCalled();
  });

  it("finds the ship's company in the master table, checks the key there, and runs the handler inside that company", async () => {
    const { g, events } = gate();
    const res = await request(app(g, events)).get("/p").set(headers);
    expect(res.status).toBe(200);
    expect(g.resolveInstanceDomain).toHaveBeenCalledWith("SHIP-GASMIA");
    expect(g.resolveTenant).toHaveBeenCalledWith("alpha.test");
    expect(g.runInTenantContext).toHaveBeenCalledWith("tenant-alpha", expect.any(Function), "alpha.test");
    await vi.waitFor(() => expect(events).toEqual(["context-open", "handler", "context-closed"]));
  });

  it.each([
    ["no headers", {}, undefined],
    ["no key", { [INSTANCE_HEADER]: "SHIP-GASMIA" }, undefined],
    ["no instance id", { [API_KEY_HEADER]: KEY }, undefined],
    ["an unknown ship", headers, null],
    ["a wrong key", { ...headers, [API_KEY_HEADER]: "wrong" }, undefined],
    ["a ship with no key on record", headers, { domain: "alpha.test", syncApiKey: null }],
  ] as const)("%s: 401 and no company database is opened", async (_n, h, entry) => {
    const { g } = gate({ entry: entry as Entry | null | undefined });
    const res = await request(app(g)).get("/p").set({ ...h });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "unauthorized" });
    expect(g.resolveTenant).not.toHaveBeenCalled();
    expect(g.runInTenantContext).not.toHaveBeenCalled();
  });

  it("a removed or inactive company answers like a wrong key", async () => {
    for (const err of [new TenantNotFoundError("alpha.test"), new TenantInactiveError("alpha.test")]) {
      const { g } = gate({ resolveTenant: vi.fn(async () => { throw err; }) });
      const res = await request(app(g)).get("/p").set(headers);
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: "unauthorized" });
    }
  });

  it("a company database that does not answer is 503; any other failure is 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const down = gate({ resolveTenant: vi.fn(async () => { throw new TenantDatabaseError("alpha.test", "refused"); }) });
    expect((await request(app(down.g)).get("/p").set(headers)).status).toBe(503);
    const odd = gate({ resolveTenant: vi.fn(async () => { throw new Error("boom"); }) });
    const res = await request(app(odd.g)).get("/p").set(headers);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "sync_tenant_error" });
  });
});
