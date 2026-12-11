import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb, pgError, type Call } from "../helpers/syncFakeDb";
import {
  BUNDLE_FORMAT_VERSION,
  BUNDLE_KIND,
  PROVISION_TABLES,
  buildBundle,
  checkImportTarget,
  createShipBundle,
  decodeBundle,
  encodeBundle,
  importBundle,
  isShipBlank,
  listProvisionVessels,
  provisionShipForVessel,
  shipIdFromVessel,
  validateBundle,
  validateShoreUrl,
  type ProvisioningBundle,
} from "../../server/v2/sync/provisioning";
import { BOOTSTRAP_ADMIN_KEY, ensureBootstrapAdmin, parseBootstrapAdminId, countRealUsers } from "../../server/v2/sync/shipBootstrap";
import { hashApiKey } from "../../server/v2/sync/syncAuth";
import { resetInstanceIdCache } from "../../server/v2/sync/syncRole";

// Provisioning: the office builds a file for one vessel, the ship imports it. Checked here with a scripted
// fake database: what is selected and written, what is refused, and the registration rules of the first
// download. A real file through real databases is run by npm run verify:sync:ship.

vi.mock("../../server/v2/db", () => ({ getDb: () => ({}) }));
vi.mock("../../server/v2/sync/syncDiag", () => ({ syncDiag: vi.fn() }));
const tenant = vi.hoisted(() => ({
  assertInstanceAvailable: vi.fn(async (_id: string) => {}),
  publishShipToMaster: vi.fn(async (_s: unknown) => {}),
}));
vi.mock("../../server/v2/sync/tenantInstances", () => tenant);

const VESSEL = "v1-gasmia";
const tableOf = (text: string) => /FROM "([^"]+)" t/.exec(text)?.[1] ?? "";

// What the office database holds for the vessel: by default one row per provisioning table.
function office(rowsByTable: Record<string, Record<string, unknown>[]> = {}, opts: { migration?: string } = {}): FakeDb {
  const db = new FakeDb();
  const rows = (t: string) =>
    rowsByTable[t] ??
    (t === "crew_members_v2" ? [{ id: 1, crew_uuid: "C-1" }] : t === "crew_assignments" ? [{ id: 1, vessel_uuid: VESSEL }] : [{ id: 1 }]);
  db.on("FROM master_vessels WHERE vessel_uuid::text = $1 LIMIT 1", [{ "?column?": 1 }]);
  db.on("FROM schema_migrations", [{ f: opts.migration ?? "0295_x.sql" }]);
  db.on("to_jsonb(t) AS j FROM", (c: Call) => {
    const list = rows(tableOf(c.text));
    return c.text.includes("count(*)") ? [{ c: list.length }] : list.map((j) => ({ j }));
  });
  return db;
}

const input = { instanceId: "ship-gasmia", vesselUuid: VESSEL, shoreUrl: "https://office.test/", apiKey: "k-1" };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("validateShoreUrl", () => {
  it("trims and drops trailing slashes", () => {
    expect(validateShoreUrl("  https://office.test/// ")).toBe("https://office.test");
    expect(validateShoreUrl("http://10.0.0.5:5000/")).toBe("http://10.0.0.5:5000");
  });

  it.each([[""], [undefined], ["office.test"], ["ftp://office.test"], ["javascript:alert(1)"]])("refuses %s", (v) => {
    expect(() => validateShoreUrl(v)).toThrow(expect.objectContaining({ status: 400 }));
  });
});

describe("ship ids", () => {
  it("SHIP- plus the letters and digits of the vessel name, upper case, 40 at most", () => {
    expect(shipIdFromVessel("Gas Mia", "u")).toBe("SHIP-GASMIA");
    expect(shipIdFromVessel("m.t. Ål-Fahd 2", "u")).toBe("SHIP-MTLFAHD2");
    expect(shipIdFromVessel("x".repeat(60), "u")).toBe(`SHIP-${"X".repeat(40)}`);
  });

  it("a vessel with no usable name gets the start of its uuid", () => {
    expect(shipIdFromVessel("***", "ab12-cd34-ef56")).toBe("SHIP-AB12CD34");
    expect(shipIdFromVessel(null, "ab12-cd34")).toBe("SHIP-AB12CD34");
  });

  it("two vessels with the same name never share an id: the second gets a piece of its uuid", async () => {
    const db = new FakeDb().on("FROM master_vessels v LEFT JOIN sync_ships", [
      { vessel_uuid: "aaaa-1111", name: "Gas Mia", instance_id: "SHIP-GASMIA", is_active: true, last_seen_at: null },
      { vessel_uuid: "bbbb-2222", name: "Gas Mia", instance_id: null, is_active: null, last_seen_at: null },
    ]);
    const list = await listProvisionVessels(db);
    expect(list.map((v) => [v.instanceId, v.registered])).toEqual([["SHIP-GASMIA", true], ["SHIP-GASMIA-BBBB", false]]);
  });
});

describe("buildBundle", () => {
  it("refuses a bad ship id, a missing vessel or key, a bad address and an unknown vessel, before reading any table", async () => {
    const db = office();
    await expect(buildBundle(db, { ...input, instanceId: "gasmia" })).rejects.toMatchObject({ status: 400, message: expect.stringContaining("SHIP-NAME") });
    await expect(buildBundle(db, { ...input, vesselUuid: " " })).rejects.toMatchObject({ status: 400 });
    await expect(buildBundle(db, { ...input, apiKey: "" })).rejects.toMatchObject({ status: 400 });
    await expect(buildBundle(db, { ...input, shoreUrl: "nope" })).rejects.toMatchObject({ status: 400 });
    expect(db.count("to_jsonb(t) AS j")).toBe(0);

    const none = new FakeDb(); // master_vessels answers nothing
    await expect(buildBundle(none, input)).rejects.toMatchObject({ status: 400, message: "That vessel does not exist." });
  });

  it("builds a manifest that matches the data: every table, counts, total, normalised id and address", async () => {
    const db = office({ master_countries: [{ id: 1 }, { id: 2 }, { id: 3 }] });
    const b = await buildBundle(db, { ...input, now: new Date("2026-12-11T10:00:00Z") });
    expect(b.manifest).toMatchObject({
      kind: BUNDLE_KIND, formatVersion: BUNDLE_FORMAT_VERSION, instanceId: "SHIP-GASMIA", vesselUuid: VESSEL,
      shoreUrl: "https://office.test", apiKey: "k-1", lastMigration: "0295_x.sql", generatedAt: "2026-12-11T10:00:00.000Z",
    });
    expect(b.data.map((d) => d.table)).toEqual(PROVISION_TABLES.map((t) => t.table));
    expect(b.manifest.tables.find((t) => t.table === "master_countries")!.rowCount).toBe(3);
    expect(b.manifest.totalRows).toBe(PROVISION_TABLES.length + 2);
  });

  it("selects by scope: fleet tables whole, assignments and crew only for this vessel", async () => {
    const db = office();
    await buildBundle(db, input);
    const select = (t: string) => db.where(`FROM "${t}" t`).find((c) => !c.text.includes("count(*)"))!;
    expect(select("master_countries").text).not.toContain("WHERE");
    expect(select("crew_assignments").text).toContain("t.vessel_uuid::text = $1");
    expect(select("crew_assignments").params).toEqual([VESSEL]);
    expect(select("crew_members_v2").text).toContain("FROM crew_assignments a WHERE a.vessel_uuid::text = $1");
  });

  it("counts every table again under the same filter: a table that changed while it was read stops the file (409)", async () => {
    const db = office();
    // the second look at master_ports finds 99 rows where the first read found 1
    db.onFirst("count(*)", (c: Call) => [{ c: tableOf(c.text) === "master_ports" ? 99 : 1 }]);
    await expect(buildBundle(db, input)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("master_ports") });
  });
});

describe("the file: encode, decode, validate", () => {
  let bundle: ProvisioningBundle;
  const clone = () => JSON.parse(JSON.stringify(bundle)) as ProvisioningBundle;

  beforeEach(async () => {
    bundle = await buildBundle(office(), input);
  });

  it("round trips through gzip, and a plain JSON file is accepted too", () => {
    const file = encodeBundle(bundle);
    expect(file[0]).toBe(0x1f);
    expect(file[1]).toBe(0x8b);
    expect(decodeBundle(file)).toEqual(bundle);
    expect(decodeBundle(JSON.stringify(bundle))).toEqual(bundle);
    expect(decodeBundle(Buffer.from(JSON.stringify(bundle)))).toEqual(bundle);
  });

  it("a damaged or non-JSON file is a clear 400", () => {
    const damaged = Buffer.concat([Buffer.from([0x1f, 0x8b]), Buffer.from("garbage")]);
    expect(() => decodeBundle(damaged)).toThrow(expect.objectContaining({ status: 400, message: expect.stringContaining("cannot be read") }));
    expect(() => decodeBundle("not json")).toThrow(expect.objectContaining({ message: expect.stringContaining("not valid JSON") }));
    expect(() => decodeBundle(gzipSync(Buffer.from("[1,2]")))).toThrow(expect.objectContaining({ status: 400 }));
  });

  it.each<[string, (b: any) => void, string]>([
    ["another kind of file", (b) => { b.manifest.kind = "something-else"; }, "not a ship provisioning file"],
    ["an unsupported format version", (b) => { b.manifest.formatVersion = 99; }, "format version 99"],
    ["a ship id that is not SHIP-NAME", (b) => { b.manifest.instanceId = "OFFICE-A"; }, "instanceId must look like SHIP-NAME"],
    ["no vessel", (b) => { b.manifest.vesselUuid = ""; }, "vesselUuid is missing"],
    ["no key", (b) => { b.manifest.apiKey = " "; }, "apiKey is missing"],
    ["a bad office address", (b) => { b.manifest.shoreUrl = "nope"; }, "shoreUrl is not a valid address"],
    ["no table list", (b) => { delete b.manifest.tables; }, "table list is missing"],
    ["a table that may not be written (users)", (b) => { b.data.push({ table: "users", rows: [] }); b.manifest.tables.push({ table: "users", rowCount: 0 }); }, "table 'users' is not allowed"],
    ["the same table twice", (b) => { b.data.push(b.data[0]); }, "appears twice"],
    ["a table missing", (b) => { b.data.pop(); b.manifest.tables.pop(); }, "is missing"],
    ["a row count that differs from the manifest", (b) => { b.manifest.tables[0].rowCount = 7; }, "does not match the manifest"],
    ["a row without an id", (b) => { b.data[0].rows[0] = { name: "x" }; }, "row without an id"],
    ["a row that is not an object", (b) => { b.data[0].rows[0] = 5; }, "not an object"],
    ["a crew row without crew_uuid", (b) => { b.data.find((d: any) => d.table === "crew_members_v2").rows[0].crew_uuid = ""; }, "without crew_uuid"],
    ["an assignment of another vessel", (b) => { b.data.find((d: any) => d.table === "crew_assignments").rows[0].vessel_uuid = "other"; }, "another vessel"],
  ])("refuses %s", (_name, mutate, message) => {
    const b = clone();
    mutate(b);
    expect(() => validateBundle(b)).toThrow(expect.objectContaining({ status: 400, message: expect.stringContaining(message) }));
  });

  it("accepts text and uuid row ids as well as numbers", () => {
    const b = clone();
    b.data[0].rows[0] = { id: "9f8e7d6c" };
    expect(() => validateBundle(b)).not.toThrow();
  });
});

describe("checkImportTarget (a file is imported only by the ship it is for)", () => {
  beforeEach(() => {
    resetInstanceIdCache();
    vi.stubEnv("SYNC_INSTANCE_ID", "");
  });
  const withInstance = (id?: string) => new FakeDb().on("key = 'instance_id'", id ? [{ value: id }] : []);

  it("a server with no instance id is told to set SYNC_INSTANCE_ID and restart", async () => {
    await expect(checkImportTarget(withInstance(), "SHIP-A")).rejects.toMatchObject({ status: 409, message: expect.stringContaining("SYNC_INSTANCE_ID=SHIP-A") });
  });

  it("the office refuses", async () => {
    await expect(checkImportTarget(withInstance("OFFICE-A"), "SHIP-A")).rejects.toMatchObject({ status: 409, message: expect.stringContaining("This is the office") });
  });

  it("a ship running as another id refuses (change capture would stamp the old id)", async () => {
    await expect(checkImportTarget(withInstance("SHIP-B"), "SHIP-A")).rejects.toMatchObject({
      status: 409, message: expect.stringContaining("running as SHIP-B, but the file is for SHIP-A"),
    });
  });

  it("the right ship passes", async () => {
    await expect(checkImportTarget(withInstance("SHIP-A"), "SHIP-A")).resolves.toBeUndefined();
  });
});

describe("importBundle (ship side, one transaction)", () => {
  let bundle: ProvisioningBundle;

  // The ship database: knows the table columns, counts what is in the file as present, and has its own state.
  function ship(opts: { migration?: string; settings?: Record<string, string>; presentShort?: string; noVessel?: boolean } = {}): FakeDb {
    const db = new FakeDb();
    db.on("FROM schema_migrations", [{ f: opts.migration ?? "0295_x.sql" }]);
    db.on("SELECT key, value FROM sync_settings", Object.entries(opts.settings ?? {}).map(([key, value]) => ({ key, value })));
    db.on("information_schema.columns", ["id", "crew_uuid", "vessel_uuid"].map((column_name) => ({ column_name })));
    db.on("SELECT count(*)::int AS c FROM", (c: Call) => {
      const t = /FROM "([^"]+)"/.exec(c.text)?.[1] ?? "";
      const n = bundle.data.find((d) => d.table === t)?.rows.length ?? 0;
      return [{ c: t === opts.presentShort ? n - 1 : n }];
    });
    db.on("SELECT 1 FROM master_vessels", opts.noVessel ? [] : [{ "?column?": 1 }]);
    return db;
  }
  const written = (db: FakeDb) => db.where("INSERT INTO sync_settings").map((c) => c.params as string[]);

  beforeEach(async () => {
    bundle = await buildBundle(office(), input);
  });

  it("loads every table in dependency order, then writes the connection settings last", async () => {
    const db = ship();
    const res = await importBundle(db as any, bundle);
    expect(res).toMatchObject({ instanceId: "SHIP-GASMIA", vesselUuid: VESSEL, totalRows: bundle.manifest.totalRows });
    const order = db.where(/^\s*INSERT INTO "/).map((c) => /INSERT INTO "([^"]+)"/.exec(c.text)![1]);
    expect(order).toEqual(PROVISION_TABLES.map((t) => t.table));
    expect(written(db)).toEqual([
      ["instance_id", "SHIP-GASMIA"], ["vessel_uuid", VESSEL], ["shore_url", "https://office.test"], ["sync_api_key", "k-1"],
    ]);
    // settings come after the last data insert
    const lastData = db.calls.map((c) => c.text).lastIndexOf(db.where(/^\s*INSERT INTO "/).at(-1)!.text);
    expect(db.calls.findIndex((c) => c.text.includes("INSERT INTO sync_settings"))).toBeGreaterThan(lastData);
  });

  it("shared reference tables are emptied of rows the office does not have; crew tables are not", async () => {
    const db = ship();
    await importBundle(db as any, bundle);
    const deleted = db.where(/DELETE FROM "/).map((c) => /DELETE FROM "([^"]+)"/.exec(c.text)![1]);
    expect(deleted).not.toContain("crew_members_v2");
    expect(deleted).not.toContain("crew_assignments");
    expect(deleted).toEqual(PROVISION_TABLES.filter((t) => t.scope === "all").map((t) => t.table).reverse());
  });

  it("a ship with older software than the office is refused before anything is written", async () => {
    const db = ship({ migration: "0290_old.sql" });
    await expect(importBundle(db as any, bundle)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("older than the office") });
    expect(db.count("INSERT INTO")).toBe(0);
  });

  it.each([
    ["another ship id", { instance_id: "SHIP-OTHER" }, "already 'SHIP-OTHER'"],
    ["another vessel", { vessel_uuid: "someone-else" }, "another vessel"],
    ["a different key", { sync_api_key: "old-key" }, "different API key"],
  ])("a ship that already has %s is not silently switched", async (_n, settings, message) => {
    const db = ship({ settings });
    await expect(importBundle(db as any, bundle)).rejects.toMatchObject({ status: 409, message: expect.stringContaining(message) });
    expect(db.count("INSERT INTO")).toBe(0);
    // ...unless the person ticks "replace"
    const again = ship({ settings });
    await expect(importBundle(again as any, bundle, { replaceExisting: true })).resolves.toBeDefined();
  });

  it("the same ship importing the same file again is fine (idempotent)", async () => {
    const settings = { instance_id: "SHIP-GASMIA", vessel_uuid: VESSEL, sync_api_key: "k-1" };
    await expect(importBundle(ship({ settings }) as any, bundle)).resolves.toBeDefined();
  });

  it("if a table is short after the import, it fails before the settings are written (nothing is saved)", async () => {
    const db = ship({ presentShort: "master_ports" });
    await expect(importBundle(db as any, bundle)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("Import check failed for master_ports") });
    expect(written(db)).toEqual([]);
  });

  it("a file whose vessel is not in the imported data fails the same way", async () => {
    const db = ship({ noVessel: true });
    await expect(importBundle(db as any, bundle)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("vessel of this file is not in the imported data") });
    expect(written(db)).toEqual([]);
  });

  it("a damaged bundle object is refused by the same validation as a file", async () => {
    const bad = JSON.parse(JSON.stringify(bundle));
    bad.data.pop();
    await expect(importBundle(ship() as any, bad)).rejects.toMatchObject({ status: 400 });
  });
});

describe("registering a ship at the first download (provisionShipForVessel)", () => {
  type ShipRow = { instance_id: string; vessel_uuid: string; is_active: boolean; api_key_hash: string; api_key: string | null };
  const row = (r: Partial<ShipRow> & { instance_id: string; vessel_uuid: string }): ShipRow => ({
    is_active: true, api_key_hash: "h", api_key: null, ...r,
  });

  // An office with a vessel, an office address, a table of ships, and the bundle data.
  function world(opts: { ships?: ShipRow[]; shoreUrl?: string | null; vessel?: boolean } = {}) {
    const ships = [...(opts.ships ?? [])];
    const db = office();
    const full = (r: ShipRow) => ({ ...r, last_seen_at: null, created_at: new Date("2026-01-01T00:00:00Z") });
    db.on(/SELECT vessel_uuid::text AS vessel_uuid, vessel FROM master_vessels/, opts.vessel === false ? [] : [{ vessel_uuid: VESSEL, vessel: "Gas Mia" }]);
    db.on(/FROM sync_settings WHERE key = \$1/, (c: Call) =>
      c.params[0] === "public_shore_url" && opts.shoreUrl !== null ? [{ value: opts.shoreUrl ?? "https://office.test/" }] : []);
    db.on("FROM sync_ships WHERE vessel_uuid", (c: Call) => ships.filter((s) => s.vessel_uuid === c.params[0]).map(full));
    db.on("FROM sync_ships WHERE instance_id", (c: Call) => ships.filter((s) => s.instance_id === c.params[0]).map(full));
    db.on("INSERT INTO sync_ships", (c: Call) => {
      ships.push(row({ instance_id: String(c.params[0]), vessel_uuid: String(c.params[1]), api_key_hash: String(c.params[2]), api_key: String(c.params[3]) }));
      return [];
    });
    db.on("UPDATE sync_ships SET api_key_hash", (c: Call) => {
      const s = ships.find((x) => x.instance_id === c.params[2]);
      if (!s) return [];
      s.api_key_hash = String(c.params[0]);
      s.api_key = String(c.params[1]);
      return [{ instance_id: s.instance_id }];
    });
    return { db, ships };
  }
  const keyIn = (file: Buffer) => decodeBundle(file).manifest.apiKey;

  it("needs the office address first", async () => {
    const { db } = world({ shoreUrl: null });
    await expect(provisionShipForVessel(db, VESSEL)).rejects.toMatchObject({ status: 400, message: expect.stringContaining("office address") });
  });

  it("an unknown or deleted vessel is a 404 and nothing is registered", async () => {
    const { db, ships } = world({ vessel: false });
    await expect(provisionShipForVessel(db, VESSEL)).rejects.toMatchObject({ status: 404 });
    await expect(provisionShipForVessel(db, " ")).rejects.toMatchObject({ status: 400 });
    expect(ships).toHaveLength(0);
  });

  it("the first download makes the ship (id from the vessel name) and its key, and the file carries that key", async () => {
    const { db, ships } = world();
    const out = await provisionShipForVessel(db, VESSEL);
    expect(out).toMatchObject({ created: true, newKey: true, instanceId: "SHIP-GASMIA", vesselUuid: VESSEL, fileName: "SHIP-GASMIA-provisioning.json.gz" });
    expect(ships).toHaveLength(1);
    const key = keyIn(out.file);
    expect(ships[0].api_key).toBe(key);
    expect(ships[0].api_key_hash).toBe(hashApiKey(key)); // the protocol checks the hash of the same key
    expect(tenant.assertInstanceAvailable).toHaveBeenCalledWith("SHIP-GASMIA");
    expect(tenant.publishShipToMaster).toHaveBeenCalledWith({ instanceId: "SHIP-GASMIA", vesselUuid: VESSEL, apiKey: key });
    // delivery restarts from nothing for a new file
    expect(db.where("DELETE FROM sync_table_checkpoints")[0].params).toEqual(["SHIP-GASMIA"]);
  });

  it("every later download carries the SAME key, so a ship that already runs is not broken", async () => {
    const { db, ships } = world();
    const first = await provisionShipForVessel(db, VESSEL);
    const again = await provisionShipForVessel(db, VESSEL);
    expect(again).toMatchObject({ created: false, newKey: false });
    expect(keyIn(again.file)).toBe(keyIn(first.file));
    expect(ships).toHaveLength(1);
    expect(db.count("INSERT INTO sync_ships")).toBe(1);
  });

  it("a ship registered before keys were kept gets a new key, once", async () => {
    const { db, ships } = world({ ships: [row({ instance_id: "SHIP-GASMIA", vessel_uuid: VESSEL, api_key: null })] });
    const out = await provisionShipForVessel(db, VESSEL);
    expect(out).toMatchObject({ created: false, newKey: true });
    expect(ships[0].api_key).toBe(keyIn(out.file));
    expect(ships[0].api_key_hash).toBe(hashApiKey(keyIn(out.file)));
    const next = await provisionShipForVessel(db, VESSEL);
    expect(next.newKey).toBe(false);
    expect(keyIn(next.file)).toBe(keyIn(out.file));
  });

  it("an inactive ship is not provisioned", async () => {
    const { db } = world({ ships: [row({ instance_id: "SHIP-GASMIA", vessel_uuid: VESSEL, api_key: "k", is_active: false })] });
    await expect(provisionShipForVessel(db, VESSEL)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("not active") });
    expect(db.count("DELETE FROM sync_table_checkpoints")).toBe(0);
  });

  it("another vessel with the same name already holds SHIP-GASMIA: this one gets a piece of its uuid added", async () => {
    const { db } = world({ ships: [row({ instance_id: "SHIP-GASMIA", vessel_uuid: "other-vessel", api_key: "k" })] });
    const out = await provisionShipForVessel(db, VESSEL);
    expect(out.instanceId).toBe("SHIP-GASMIA-V1GA"); // first four letters/digits of the vessel uuid
  });

  it("another company on the same office already holds the id: nothing is registered", async () => {
    tenant.assertInstanceAvailable.mockRejectedValueOnce(new Error("Ship id 'SHIP-GASMIA' is already registered for another company."));
    const { db } = world();
    await expect(provisionShipForVessel(db, VESSEL)).rejects.toThrow("another company");
    expect(db.count("INSERT INTO sync_ships")).toBe(0);
  });

  it("two people press Download together: the loser of the insert uses the winner's ship and key", async () => {
    const { db, ships } = world();
    db.onFirst("INSERT INTO sync_ships", () => {
      ships.push(row({ instance_id: "SHIP-GASMIA", vessel_uuid: VESSEL, api_key_hash: hashApiKey("winner-key"), api_key: "winner-key" }));
      throw pgError("23505", "Key (vessel_uuid)=(v1-gasmia) already exists.");
    });
    const out = await provisionShipForVessel(db, VESSEL);
    expect(out).toMatchObject({ created: false, newKey: false });
    expect(keyIn(out.file)).toBe("winner-key");
    expect(ships).toHaveLength(1);
  });
});

describe("createShipBundle (a file for a ship you hold the key of)", () => {
  const stored = (over: Record<string, unknown> = {}) => ({
    instance_id: "SHIP-GASMIA", vessel_uuid: VESSEL, is_active: true, last_seen_at: null, created_at: new Date(),
    api_key_hash: hashApiKey("k-1"), api_key: "k-1", ...over,
  });
  const db = (ship: Record<string, unknown> | null) => {
    const d = office();
    d.on("FROM sync_ships WHERE instance_id", ship ? [ship] : []);
    d.on(/FROM sync_settings WHERE key = \$1/, [{ value: "https://office.test" }]);
    return d;
  };

  it("makes the file when the key belongs to the ship, and restarts its delivery", async () => {
    const d = db(stored());
    const out = await createShipBundle(d, " ship-gasmia ", "k-1");
    expect(out).toMatchObject({ instanceId: "SHIP-GASMIA", fileName: "SHIP-GASMIA-provisioning.json.gz" });
    expect(d.count("DELETE FROM sync_table_checkpoints")).toBe(1);
  });

  it("refuses an unknown ship (404), an inactive one (409) and a key that is not the ship's (400)", async () => {
    await expect(createShipBundle(db(null), "SHIP-GASMIA", "k-1")).rejects.toMatchObject({ status: 404 });
    await expect(createShipBundle(db(stored({ is_active: false })), "SHIP-GASMIA", "k-1")).rejects.toMatchObject({ status: 409 });
    for (const key of ["wrong", "", undefined, null]) {
      const d = db(stored());
      await expect(createShipBundle(d, "SHIP-GASMIA", key)).rejects.toMatchObject({ status: 400, message: expect.stringContaining("does not belong") });
      expect(d.count("DELETE FROM sync_table_checkpoints")).toBe(0);
    }
  });
});

describe("a blank ship, and the first admin", () => {
  beforeEach(() => {
    resetInstanceIdCache();
    vi.stubEnv("SYNC_INSTANCE_ID", "");
  });

  const shipDb = (o: { instance?: string; apiKey?: string; users?: number; marked?: string; present?: boolean } = {}) => {
    const d = new FakeDb();
    d.on("key = 'instance_id'", o.instance ? [{ value: o.instance }] : []);
    d.on("SELECT key, value FROM sync_settings", o.apiKey ? [{ key: "sync_api_key", value: o.apiKey }] : []);
    d.on(/SELECT value FROM sync_settings WHERE key = \$1/, o.marked ? [{ value: o.marked }] : []);
    d.on("count(*)::int AS c FROM master_users", [{ c: o.users ?? 0 }]);
    d.on("SELECT 1 FROM master_users WHERE id", o.present ? [{ "?column?": 1 }] : []);
    return d;
  };

  describe("parseBootstrapAdminId", () => {
    it.each([["7", 7], [" 42 ", 42], ["2147483647", 2147483647]])("%j is %i", (raw, id) => expect(parseBootstrapAdminId(raw)).toBe(id));
    it.each([[""], [undefined], [null], ["0"], ["-3"], ["abc"], ["1.5"], ["007"], ["2147483648"], ["12345678901"]])("%j is not an id", (raw) =>
      expect(parseBootstrapAdminId(raw)).toBeNull());
  });

  describe("isShipBlank", () => {
    it("a ship with a key is set up", async () => expect(await isShipBlank(shipDb({ apiKey: "k" }))).toBe(false));
    it("no key and no users: blank", async () => expect(await isShipBlank(shipDb())).toBe(true));
    it("no key but a real user: not blank (somebody can log in)", async () => expect(await isShipBlank(shipDb({ users: 1 }))).toBe(false));
  });

  describe("countRealUsers", () => {
    it("leaves out the bootstrap row (by its marked id)", async () => {
      const d = shipDb({ marked: "7", users: 2 });
      expect(await countRealUsers(d)).toBe(2);
      expect(d.where("count(*)::int AS c FROM master_users")[0].params).toEqual(["7"]);
    });
  });

  describe("ensureBootstrapAdmin", () => {
    const env = (v?: string) => ({ SHIP_BOOTSTRAP_ADMIN_ID: v });

    it("does nothing when the variable is missing, empty or not a positive whole number", async () => {
      const d = shipDb({ instance: "SHIP-A" });
      expect(await ensureBootstrapAdmin(d, env(undefined))).toEqual({ created: false, reason: "not_configured" });
      expect(await ensureBootstrapAdmin(d, env("  "))).toEqual({ created: false, reason: "not_configured" });
      expect(await ensureBootstrapAdmin(d, env("abc"))).toEqual({ created: false, reason: "invalid_id" });
      expect(d.count("INSERT INTO")).toBe(0);
    });

    it("never on the office, and never on a server with no instance id", async () => {
      expect(await ensureBootstrapAdmin(shipDb({ instance: "OFFICE-A" }), env("7"))).toEqual({ created: false, reason: "not_a_ship" });
      resetInstanceIdCache();
      expect(await ensureBootstrapAdmin(shipDb(), env("7"))).toEqual({ created: false, reason: "not_a_ship" });
    });

    it("never on a ship that is set up (has a key, or has its own users)", async () => {
      expect(await ensureBootstrapAdmin(shipDb({ instance: "SHIP-A", apiKey: "k" }), env("7"))).toEqual({ created: false, reason: "already_set_up" });
      resetInstanceIdCache();
      expect(await ensureBootstrapAdmin(shipDb({ instance: "SHIP-A", users: 3 }), env("7"))).toEqual({ created: false, reason: "already_set_up" });
    });

    it("leaves a row that is already there alone", async () => {
      const d = shipDb({ instance: "SHIP-A", present: true });
      expect(await ensureBootstrapAdmin(d, env("7"))).toEqual({ created: false, reason: "already_present" });
      expect(d.count("INSERT INTO master_users")).toBe(0);
    });

    it("on a blank ship: one Vessel Admin row, and the id is marked so the ship still counts as blank", async () => {
      const d = shipDb({ instance: "SHIP-A" });
      expect(await ensureBootstrapAdmin(d, env("7"))).toEqual({ created: true, id: 7 });
      const insert = d.where("INSERT INTO master_users")[0];
      expect(insert.params).toEqual([7, "Ship", "Vessel Admin"]);
      expect(d.where("INSERT INTO sync_settings")[0].params).toEqual([BOOTSTRAP_ADMIN_KEY, "7"]);
    });
  });
});
