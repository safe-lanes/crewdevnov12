// Two-company proof for the sync on a multi-company office (correction guide Step 2.5).
//
// What it does, on throwaway databases that it creates and drops itself:
//   1. creates a main database, a master database and three company databases (alpha, beta, gamma),
//   2. starts the REAL office server (server/index.ts) with MASTER_DATABASE_URL set,
//   3. registers one ship in each of two companies and drives each ship's calls over HTTP
//      (initiate, push, pull, complete: the calls and headers a ship sends),
//   4. counts rows in both company databases to show that nothing of one company reached the other,
//      that an unknown ship and a wrong key are refused before any company database is opened,
//      that a ship cannot use another ship's batch, and that a ship id belongs to one company,
//   5. checks the provisioning-file path, a company with no office instance id of its own (while the
//      server process has SYNC_INSTANCE_ID set), change capture per company (also under concurrent
//      writes), the ship-id registration when two companies ask for the same id at the same moment, and the
//      daily prune when one company's database stops answering (its time limit, the others still pruned, and
//      batches that never ended closed), and the sync log and the drift check per company (a company reads only
//      its own log lines and scans only its own database).
//   6. checks that the tables of a pull are applied in the order that the real foreign keys need: every foreign key
//      between registered tables has its parent first, and a pull that carries a new person, a new assignment and a
//      plan row pointing at that assignment applies with no failed row (and fails on the foreign key under the numbers of 0292).
//
// What it does NOT show: a real office and ship pair. The ship's own sync engine is not used; the ship
// side is simulated over HTTP. A full data cycle with a real ship through a multi-company office is still
// to be run.
//
// Needs: a PostgreSQL server where it may create and drop databases, given as SYNC_PROOF_PG_URL, for example
//   SYNC_PROOF_PG_URL=postgres://postgres:postgres@localhost:5433/postgres
// It only touches databases named "syncproof_<run>_..." that it created in this run, and it never reads
// DATABASE_URL (the server it starts gets the scratch databases only).
//
// Run:  npm run verify:sync-multitenancy        (about 2 to 4 minutes; exit code 0 = all checks passed, 1 = a check failed)

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import pg from "pg";

const { Pool } = pg;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ADMIN_URL = process.env.SYNC_PROOF_PG_URL;
if (!ADMIN_URL) {
  console.error(
    "Set SYNC_PROOF_PG_URL to a PostgreSQL server where this script may create and drop scratch databases,\n" +
      "for example: SYNC_PROOF_PG_URL=postgres://postgres:postgres@localhost:5433/postgres",
  );
  process.exit(2);
}

const RUN = `syncproof_${Date.now().toString(36)}`;
const NAME = {
  main: `${RUN}_main`,
  master: `${RUN}_master`,
  alpha: `${RUN}_alpha`,
  beta: `${RUN}_beta`,
  gamma: `${RUN}_gamma`,
} as const;
const COMPANIES = [
  { key: "alpha", domain: "alpha.test", company: "Alpha Lines" },
  { key: "beta", domain: "beta.test", company: "Beta Shipping" },
  { key: "gamma", domain: "gamma.test", company: "Gamma Lines" },
] as const;
const dbUrl = (name: string) => {
  const u = new URL(ADMIN_URL);
  u.pathname = `/${name}`;
  return u.toString();
};
const SECRET = "sync-proof-secret-0123456789abcdef";
// The server's sync log goes to a temporary folder (section 13), never to the real .private/sync-logs.
const LOG_DIR = mkdtempSync(path.join(os.tmpdir(), "syncproof-log-"));
// This process runs server code too (sections 10 to 13): its log lines must not go to the real folder either.
process.env.SYNC_LOG_DIR = LOG_DIR;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const newPool = (url: string) => {
  const pool = new Pool({ connectionString: url });
  pool.on("error", () => { /* a dropped scratch database ends its idle connections; nothing to report */ });
  return pool;
};
const P = {
  admin: newPool(ADMIN_URL),
  master: newPool(dbUrl(NAME.master)),
  alpha: newPool(dbUrl(NAME.alpha)),
  beta: newPool(dbUrl(NAME.beta)),
  gamma: newPool(dbUrl(NAME.gamma)),
};
const q = async (pool: pg.Pool, text: string, params: unknown[] = []): Promise<any[]> => (await pool.query(text, params)).rows;

let failed = 0;
let total = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || extra === undefined ? "" : "  -> " + JSON.stringify(extra)}`);
}

// ---------------------------------------------------------------- the office server (a real child process)
let server: ChildProcess | null = null;
let serverLog = "";
let manager: any = null;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

function startServer(port: number): ChildProcess {
  const tsxCli = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
  const child = spawn(process.execPath, [tsxCli, "--env-file-if-exists=.env", "server/index.ts"], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: "development",
      PORT: String(port),
      TZ: "UTC",
      AUTH_BYPASS: "true",
      DATABASE_URL: dbUrl(NAME.main),
      MASTER_DATABASE_URL: dbUrl(NAME.master),
      SYNC_KEY_ENCRYPTION_SECRET: SECRET,
      // Set on purpose: a multi-company office must NOT use it as any company's own id.
      SYNC_INSTANCE_ID: "OFFICE-FROM-ENV",
      // Section 13: the sync log folder, and the first health line and drift scan a few seconds after start.
      SYNC_LOG_DIR: LOG_DIR,
      SYNC_HEALTH_FIRST_RUN_MS: "1500",
      SYNC_DRIFT_FIRST_RUN_MS: "3000",
    },
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
    windowsHide: true,
  });
  child.stdout?.on("data", (d) => { serverLog += d.toString(); });
  child.stderr?.on("data", (d) => { serverLog += d.toString(); });
  return child;
}

function stopServer() {
  if (!server || server.exitCode !== null || !server.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try { process.kill(-server.pid, "SIGTERM"); } catch { server.kill("SIGTERM"); }
  }
}

async function waitReady(port: number, child: ChildProcess, timeoutMs: number) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (child.exitCode !== null) throw new Error(`the office server stopped during start-up (exit code ${child.exitCode})`);
    try {
      const r = await fetch(`http://localhost:${port}/api/health`);
      if (r.status === 200) return;
    } catch { /* not listening yet */ }
    await sleep(1000);
  }
  throw new Error("the office server was not ready in time");
}

// ---------------------------------------------------------------- HTTP helpers
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const devToken = (payload: unknown) => `${b64({ alg: "none", typ: "JWT" })}.${b64(payload)}.devsig`;
const OFFICE_TOKEN = devToken({ id: 2, domain: "dev", userType: "Office", role: "Sail Admin", roleId: "" });
let BASE = "";

async function http(method: string, urlPath: string, opts: { headers?: Record<string, string>; body?: unknown } = {}) {
  const res = await fetch(BASE + urlPath, {
    method,
    headers: { ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}), ...(opts.headers ?? {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}
const admin = (tuid: string, method: string, urlPath: string, body?: unknown) =>
  http(method, urlPath, { headers: { Authorization: `Bearer ${OFFICE_TOKEN}`, "x-tenant-id": tuid }, body });
const ship = (id: string, key: string, method: string, urlPath: string, body?: unknown, extra: Record<string, string> = {}) =>
  http(method, urlPath, { headers: { "X-Sync-Instance-Id": id, "X-Sync-Api-Key": key, ...extra }, body });

const VA = "aaaaaaaa-0000-4000-8000-00000000000a";
const VA2 = "aaaaaaaa-0000-4000-8000-00000000000b";
const VA3 = "aaaaaaaa-0000-4000-8000-00000000000c";
const VB = "bbbbbbbb-0000-4000-8000-00000000000a";
const VB2 = "bbbbbbbb-0000-4000-8000-00000000000b";
const VG = "cccccccc-0000-4000-8000-00000000000a";

// ---------------------------------------------------------------- set-up: databases, master, companies
async function prepare() {
  console.log(`Scratch databases: ${Object.values(NAME).join(", ")}`);
  for (const name of Object.values(NAME)) await P.admin.query(`CREATE DATABASE "${name}"`);
  await P.master.query(readFileSync(path.join(ROOT, "migrations", "master", "0001_create_tenants_table.sql"), "utf8"));
  for (const c of COMPANIES) {
    await P.master.query("INSERT INTO tenants (tuid, domain, company_name) VALUES ($1, $2, $3)", [NAME[c.key], c.domain, c.company]);
  }

  // The real tenant manager, in this process, on the scratch master: it creates tenant_instances and migrates
  // each company database the first time that company is opened (the same code path the server uses).
  process.env.DATABASE_URL = dbUrl(NAME.main);
  process.env.MASTER_DATABASE_URL = dbUrl(NAME.master);
  process.env.SYNC_KEY_ENCRYPTION_SECRET = SECRET;
  delete process.env.SYNC_INSTANCE_ID;
  if (process.env.DATABASE_URL !== dbUrl(NAME.main)) throw new Error("refusing to go on: DATABASE_URL is not the scratch main database");
  manager = (await import("../server/utils/tenantConnectionManager")).tenantConnectionManager;
  await manager.init();
  if (!manager.isMultiTenantEnabled) throw new Error("the tenant manager did not switch to multi-company mode");
  console.log("Migrating the three company databases (this takes a while)...");
  await Promise.all(COMPANIES.map((c) => manager.runInTenantContext(NAME[c.key], async () => undefined)));

  // Seeds. The menu and role ids are generated per database: look them up in THIS one.
  for (const [pool, office, vessels] of [
    [P.alpha, "OFFICE-ALPHA", [[VA, "MV ALPHA ONE"], [VA2, "MV ALPHA TWO"]]],
    [P.beta, "OFFICE-BETA", [[VB, "MV BETA ONE"]]],
  ] as const) {
    const menu = (await q(pool, "select muid from adm_menumaster_ac where lower(name) = 'sync'"))[0].muid;
    const sailAdmin = (await q(pool, "select ruid from adm_rolemaster_ac where assigned_role = 'Sail Admin'"))[0].ruid;
    await q(pool, "DELETE FROM adm_roleaccess_ac WHERE menu_id = $1 AND role_id = $2", [menu, sailAdmin]);
    await q(pool, "DELETE FROM master_users WHERE id = 2");
    await q(pool, "INSERT INTO sync_settings (key, value) VALUES ('instance_id', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [office]);
    await q(pool, "INSERT INTO master_users (id, fullname, firstname, display_name, user_type, role) VALUES (2, 'Proof Admin', 'Proof', 'Proof Admin', 'Office', 'Sail Admin')");
    await q(pool, "INSERT INTO adm_roleaccess_ac (rauid, canview, cancreate, canedit, candelete, menu_id, role_id) VALUES (gen_random_uuid()::text, true, true, true, false, $1, $2)", [menu, sailAdmin]);
    for (const [uuid, vname] of vessels) await q(pool, "INSERT INTO master_vessels (vessel_uuid, vessel, imo_number) VALUES ($1, $2, '0000000')", [uuid, vname]);
  }
  // Company gamma gets NO instance id of its own on purpose (section 8).
}

// ---------------------------------------------------------------- the checks
async function runChecks() {
  const T = { alpha: NAME.alpha, beta: NAME.beta, gamma: NAME.gamma };

  // ---------------- 1. registry (guide 2.1)
  console.log("\n== 1. master table and ship registry (2.1)");
  const closed = await http("GET", "/api/sync/ping");
  check("the sync door without credentials answers 401", closed.status === 401, closed);

  const regA = await admin(T.alpha, "POST", "/api/v2/sync/ships", { instanceId: "SHIP-ALPHA", vesselUuid: VA });
  const regA2 = await admin(T.alpha, "POST", "/api/v2/sync/ships", { instanceId: "SHIP-ALPHA2", vesselUuid: VA2 });
  const regB = await admin(T.beta, "POST", "/api/v2/sync/ships", { instanceId: "SHIP-BETA", vesselUuid: VB });
  check("ship registered in company alpha (200, key returned once)", regA.status === 200 && !!regA.json?.apiKey, { s: regA.status, e: regA.json?.error });
  check("second ship registered in company alpha", regA2.status === 200 && !!regA2.json?.apiKey, { s: regA2.status, e: regA2.json?.error });
  check("ship registered in company beta", regB.status === 200 && !!regB.json?.apiKey, { s: regB.status, e: regB.json?.error });
  let KA = regA.json?.apiKey as string;
  const KA2 = regA2.json?.apiKey as string;
  const KB = regB.json?.apiKey as string;

  const m = Object.fromEntries((await q(P.master, "select instance_id, vessel_id, domain, sync_api_key from tenant_instances")).map((r) => [r.instance_id, r]));
  check("master table: SHIP-ALPHA and SHIP-ALPHA2 -> alpha.test, SHIP-BETA -> beta.test",
    m["SHIP-ALPHA"]?.domain === "alpha.test" && m["SHIP-ALPHA2"]?.domain === "alpha.test" && m["SHIP-BETA"]?.domain === "beta.test",
    Object.values(m).map((r: any) => [r.instance_id, r.domain]));
  check("master table keeps the vessel id of each ship", m["SHIP-ALPHA"]?.vessel_id === VA && m["SHIP-BETA"]?.vessel_id === VB);
  check("master key is stored encrypted (enc:v1:), never the key itself",
    String(m["SHIP-ALPHA"]?.sync_api_key).startsWith("enc:v1:") && m["SHIP-ALPHA"]?.sync_api_key !== KA && String(m["SHIP-BETA"]?.sync_api_key).startsWith("enc:v1:"));

  const keyBefore = m["SHIP-ALPHA"]?.sync_api_key;
  const dup = await admin(T.beta, "POST", "/api/v2/sync/ships", { instanceId: "SHIP-ALPHA", vesselUuid: VB });
  check("company beta cannot register an id that company alpha holds (409)", dup.status === 409, { s: dup.status, e: dup.json?.error });
  check("... and nothing was written in beta for it", (await q(P.beta, "select count(*)::int c from sync_ships where instance_id = 'SHIP-ALPHA'"))[0].c === 0);
  const mAfter = (await q(P.master, "select domain, sync_api_key from tenant_instances where instance_id = 'SHIP-ALPHA'"))[0];
  check("... and the master row of SHIP-ALPHA is untouched (still alpha, same key)", mAfter.domain === "alpha.test" && mAfter.sync_api_key === keyBefore);

  // ---------------- 2. the protocol, one ship per company (guide 2.2)
  console.log("\n== 2. protocol per company (2.2)");
  const pingA = await ship("SHIP-ALPHA", KA, "GET", "/api/sync/ping");
  const pingB = await ship("SHIP-BETA", KB, "GET", "/api/sync/ping");
  check("ping: ship alpha is answered by OFFICE-ALPHA, with its own vessel", pingA.status === 200 && pingA.json?.shoreInstanceId === "OFFICE-ALPHA" && pingA.json?.vesselUuid === VA, pingA.json);
  check("ping: ship beta is answered by OFFICE-BETA, with its own vessel", pingB.status === 200 && pingB.json?.shoreInstanceId === "OFFICE-BETA" && pingB.json?.vesselUuid === VB, pingB.json);

  // office-side data, one comment per company for its vessel (the one-way pull)
  const cA = randomUUID();
  const cB = randomUUID();
  await q(P.alpha, "INSERT INTO rh_office_violation_comments_v2 (office_comment_uuid, vessel_id, month_value) VALUES ($1, $2, '2026-12')", [cA, VA]);
  await q(P.beta, "INSERT INTO rh_office_violation_comments_v2 (office_comment_uuid, vessel_id, month_value) VALUES ($1, $2, '2026-12')", [cB, VB]);

  async function cycle(id: string, key: string, vessel: string, extra: Record<string, string> = {}) {
    const init = await ship(id, key, "POST", "/api/sync/initiate", {}, extra);
    const batchId = init.json?.batchId;
    const rowUuid = randomUUID();
    const push = await ship(id, key, "POST", "/api/sync/push", {
      batchId,
      fieldLogs: [],
      rows: { rh_fixed_tasks_v2: [{ fixed_task_uuid: rowUuid, crew_member_id: "CM-" + id, vessel_id: vessel, rank: "Master", name: "Proof " + id, month_year: "2026-12", sea_hours: "8", port_hours: "0", is_deleted: false, updated_at: new Date().toISOString() }] },
    }, extra);
    const pull = await ship(id, key, "POST", "/api/sync/pull", { batchId }, extra);
    const done = await ship(id, key, "POST", "/api/sync/complete", { batchId, pushed: 1, pulled: 1 }, extra);
    return { init, batchId, rowUuid, push, pull, done };
  }
  const cyA = await cycle("SHIP-ALPHA", KA, VA);
  const cyB = await cycle("SHIP-BETA", KB, VB);
  check("ship alpha: initiate, push, pull and complete all answered 200",
    [cyA.init, cyA.push, cyA.pull, cyA.done].every((r) => r.status === 200), [cyA.init, cyA.push, cyA.pull, cyA.done].map((r) => [r.status, r.json?.error]));
  check("ship beta: initiate, push, pull and complete all answered 200",
    [cyB.init, cyB.push, cyB.pull, cyB.done].every((r) => r.status === 200), [cyB.init, cyB.push, cyB.pull, cyB.done].map((r) => [r.status, r.json?.error]));
  check("ship alpha's batch completed", cyA.done.json?.status === "completed", cyA.done.json);
  check("push applied without a row error (alpha, beta)", (cyA.push.json?.rowErrors ?? []).length === 0 && (cyB.push.json?.rowErrors ?? []).length === 0, [cyA.push.json, cyB.push.json]);

  const pulledUuids = (c: { pull: { json: any } }) => (c.pull.json?.rows?.rh_office_violation_comments_v2 ?? []).map((r: any) => r.office_comment_uuid);
  check("pull: ship alpha receives alpha's comment and nothing from beta", JSON.stringify(pulledUuids(cyA)) === JSON.stringify([cA]), pulledUuids(cyA));
  check("pull: ship beta receives beta's comment and nothing from alpha", JSON.stringify(pulledUuids(cyB)) === JSON.stringify([cB]), pulledUuids(cyB));

  // ---------------- 3. rows in both databases
  console.log("\n== 3. rows counted in both company databases");
  const rowsIn = async (pool: pg.Pool, uuid: string) => (await q(pool, "select count(*)::int c from rh_fixed_tasks_v2 where fixed_task_uuid = $1", [uuid]))[0].c;
  check("ship alpha's pushed row is in alpha, not in beta", (await rowsIn(P.alpha, cyA.rowUuid)) === 1 && (await rowsIn(P.beta, cyA.rowUuid)) === 0);
  check("ship beta's pushed row is in beta, not in alpha", (await rowsIn(P.beta, cyB.rowUuid)) === 1 && (await rowsIn(P.alpha, cyB.rowUuid)) === 0);
  const batchIn = async (pool: pg.Pool, id: string) => (await q(pool, "select count(*)::int c from sync_batches where batch_id = $1", [id]))[0].c;
  check("ship alpha's batch exists in alpha only", (await batchIn(P.alpha, cyA.batchId)) === 1 && (await batchIn(P.beta, cyA.batchId)) === 0);
  check("ship beta's batch exists in beta only", (await batchIn(P.beta, cyB.batchId)) === 1 && (await batchIn(P.alpha, cyB.batchId)) === 0);

  // a header naming the other company changes nothing
  const trick = await cycle("SHIP-ALPHA", KA, VA, { "x-tenant-id": T.beta });
  check("ship alpha naming company beta in a header is still served by alpha",
    trick.init.status === 200 && (await batchIn(P.alpha, trick.batchId)) === 1 && (await batchIn(P.beta, trick.batchId)) === 0, [trick.init.status]);

  // ---------------- 4. refusals
  console.log("\n== 4. refusals");
  const refusals: Array<[string, { status: number; json: any }]> = [
    ["unknown ship", await ship("SHIP-NOPE", "x".repeat(40), "GET", "/api/sync/ping")],
    ["wrong key", await ship("SHIP-ALPHA", "wrong-key", "GET", "/api/sync/ping")],
    ["alpha's key on beta's ship id", await ship("SHIP-BETA", KA, "GET", "/api/sync/ping")],
    ["beta's key on alpha's ship id", await ship("SHIP-ALPHA", KB, "GET", "/api/sync/ping")],
    ["no key", await http("GET", "/api/sync/ping", { headers: { "X-Sync-Instance-Id": "SHIP-ALPHA" } })],
    ["no instance id", await http("GET", "/api/sync/ping", { headers: { "X-Sync-Api-Key": KA } })],
  ];
  for (const [name, r] of refusals) {
    check(`${name}: 401 with the same body`, r.status === 401 && JSON.stringify(r.json) === JSON.stringify({ error: "unauthorized" }), { s: r.status, b: r.json });
  }

  // Batches belong to the ship that opened them (cross-company and same-company)
  const bBatch = cyB.batchId;
  const steal = await ship("SHIP-ALPHA", KA, "POST", "/api/sync/push", { batchId: bBatch, fieldLogs: [], rows: {} });
  const stealPull = await ship("SHIP-ALPHA", KA, "POST", "/api/sync/pull", { batchId: bBatch });
  const stealDone = await ship("SHIP-ALPHA", KA, "POST", "/api/sync/complete", { batchId: bBatch });
  check("ship alpha cannot push, pull or complete ship beta's batch (404 each)", [steal, stealPull, stealDone].every((r) => r.status === 404), [steal, stealPull, stealDone].map((r) => [r.status, r.json?.error]));
  const a2 = await ship("SHIP-ALPHA2", KA2, "POST", "/api/sync/initiate", {});
  const sameCo = await ship("SHIP-ALPHA", KA, "POST", "/api/sync/push", { batchId: a2.json?.batchId, fieldLogs: [], rows: {} });
  check("inside one company, ship alpha cannot use ship alpha2's batch either (404)", a2.status === 200 && sameCo.status === 404, [a2.status, sameCo.status]);
  check("beta's batch was not changed by the attempts (completed once)",
    (await q(P.beta, "select status from sync_batches where batch_id = $1", [bBatch]))[0]?.status === "completed");

  // Deactivation is seen by the guard through the company's own sync_ships
  await admin(T.alpha, "POST", "/api/v2/sync/ships/SHIP-ALPHA2/deactivate");
  const inactive = await ship("SHIP-ALPHA2", KA2, "GET", "/api/sync/ping");
  check("a deactivated ship is refused (401) although the master table still has its key", inactive.status === 401, { s: inactive.status });
  await admin(T.alpha, "POST", "/api/v2/sync/ships/SHIP-ALPHA2/activate");
  check("... and served again once activated", (await ship("SHIP-ALPHA2", KA2, "GET", "/api/sync/ping")).status === 200);

  // Key rotation reaches the master table
  const rot = await admin(T.alpha, "POST", "/api/v2/sync/ships/SHIP-ALPHA/rotate-key");
  const oldKey = await ship("SHIP-ALPHA", KA, "GET", "/api/sync/ping");
  KA = rot.json?.apiKey;
  const newKey = await ship("SHIP-ALPHA", KA, "GET", "/api/sync/ping");
  check("rotate key: old key refused (401), new key accepted (200)", rot.status === 200 && oldKey.status === 401 && newKey.status === 200, [rot.status, oldKey.status, newKey.status]);

  // ---------------- 5. a refused request does not need the company's sync tables
  console.log("\n== 5. refused requests do not need the company's sync tables");
  // Lock the two tables that a request which reached the company database would read: sync_ships (machine auth)
  // and sync_settings (the office id). A request that needs them has to wait for the lock; a request that is
  // refused at the front door is answered at once. (Counting transactions or table scans does not work: the
  // server runs background jobs in every company, for example the stored-copy worker every 15 seconds.)
  const lockConn = await P.beta.connect();
  try {
    await lockConn.query("SET lock_timeout = '10s'");
    await lockConn.query("BEGIN");
    await lockConn.query("LOCK TABLE sync_ships, sync_settings IN ACCESS EXCLUSIVE MODE");
    const started = Date.now();
    const answers: Array<{ status: number }> = [];
    for (let i = 0; i < 15; i++) {
      answers.push(await ship("SHIP-BETA", "wrong-" + i, "POST", "/api/sync/initiate", {}));
      answers.push(await ship("SHIP-NOPE", "wrong-" + i, "POST", "/api/sync/initiate", {}));
    }
    const took = Date.now() - started;
    check("30 refused requests for/against company beta are answered 401 at once while its sync tables are locked",
      answers.length === 30 && answers.every((r) => r.status === 401) && took < 5000, { took, statuses: [...new Set(answers.map((r) => r.status))] });
    // Positive control: a valid request needs the tables, so it must wait while they are locked.
    const waited = await Promise.race([
      ship("SHIP-BETA", KB, "GET", "/api/sync/ping").then((r) => "answered " + r.status),
      sleep(3000).then(() => "still waiting"),
    ]);
    check("positive control: a valid request for beta waits while the lock is held", waited === "still waiting", { waited });
  } finally {
    await lockConn.query("ROLLBACK").catch(() => undefined);
    lockConn.release();
  }
  const released = await ship("SHIP-BETA", KB, "GET", "/api/sync/ping");
  check("... and once the lock is released, valid requests for beta are answered again (200)", released.status === 200, { s: released.status });

  // ---------------- 6. admin routes and ship-setup (guide 2.4)
  console.log("\n== 6. office screens and routes (2.4)");
  const shipsA = await admin(T.alpha, "GET", "/api/v2/sync/ships");
  const shipsB = await admin(T.beta, "GET", "/api/v2/sync/ships");
  const idsOf = (r: { json: any }) => (r.json?.ships ?? []).map((s: any) => s.instanceId).sort();
  check("admin ship list of company alpha shows alpha's ships only", JSON.stringify(idsOf(shipsA)) === JSON.stringify(["SHIP-ALPHA", "SHIP-ALPHA2"]), { s: shipsA.status, ids: idsOf(shipsA) });
  check("admin ship list of company beta shows beta's ship only", JSON.stringify(idsOf(shipsB)) === JSON.stringify(["SHIP-BETA"]), { s: shipsB.status, ids: idsOf(shipsB) });
  const stA = await admin(T.alpha, "GET", "/api/v2/sync/status");
  const stB = await admin(T.beta, "GET", "/api/v2/sync/status");
  check("status of each company reports its own office id (cache is per company)", stA.json?.instanceId === "OFFICE-ALPHA" && stB.json?.instanceId === "OFFICE-BETA", [stA.status, stA.json?.instanceId, stB.status, stB.json?.instanceId]);
  const setup = await http("GET", "/api/ship-setup/state");
  check("ship-setup state on a multi-company office: 'office', cannot set up (no 500)", setup.status === 200 && setup.json?.role === "office" && setup.json?.canSetup === false, setup);
  const imp = await http("POST", "/api/ship-setup/import", { headers: { "Content-Type": "application/octet-stream" } });
  check("ship-setup import on a multi-company office: clean 403, no 500", imp.status === 403, { s: imp.status, t: imp.text.slice(0, 120) });
  const prune = await admin(T.alpha, "POST", "/api/v2/sync/prune", { dryRun: true });
  check("prune of company alpha runs (200) in its own context", prune.status === 200, { s: prune.status, e: prune.json?.error });

  // ---------------- 7. the provisioning file (guide 2.1)
  console.log("\n== 7. provisioning file: the first download registers the ship and writes the master row");
  async function download(tuid: string, vesselUuid: string) {
    const res = await fetch(BASE + "/api/v2/sync/provision/bundle", {
      method: "POST",
      headers: { Authorization: `Bearer ${OFFICE_TOKEN}`, "x-tenant-id": tuid, "Content-Type": "application/json" },
      body: JSON.stringify({ vesselUuid }),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    let manifest: any = null;
    if (res.status === 200) { try { manifest = JSON.parse(gunzipSync(buf).toString("utf8")).manifest; } catch { /* not a bundle */ } }
    let err: any = null;
    if (res.status !== 200) { try { err = JSON.parse(buf.toString("utf8")); } catch { /* not json */ } }
    return { status: res.status, shipId: res.headers.get("x-ship-id"), created: res.headers.get("x-ship-created"), newKey: res.headers.get("x-new-key"), manifest, err };
  }
  for (const tuid of [T.alpha, T.beta]) await admin(tuid, "PUT", "/api/v2/sync/shore-url", { shoreUrl: BASE });
  await q(P.alpha, "INSERT INTO master_vessels (vessel_uuid, vessel, imo_number) VALUES ($1, 'MV ATLANTIC STAR', '0000000')", [VA3]);
  await q(P.beta, "INSERT INTO master_vessels (vessel_uuid, vessel, imo_number) VALUES ($1, 'MV ATLANTIC STAR', '0000000')", [VB2]);
  const d1 = await download(T.alpha, VA3);
  check("first download in alpha: 200, the ship is created, its key is in the file", d1.status === 200 && d1.created === "1" && !!d1.manifest?.apiKey && d1.shipId === "SHIP-MVATLANTICSTAR", { s: d1.status, id: d1.shipId, c: d1.created, e: d1.err });
  const mrow = (await q(P.master, "select domain, vessel_id, sync_api_key from tenant_instances where instance_id = $1", [d1.shipId]))[0];
  check("... and the master table now maps that ship to alpha, with its key encrypted", mrow?.domain === "alpha.test" && mrow?.vessel_id === VA3 && String(mrow?.sync_api_key).startsWith("enc:v1:"), mrow && { d: mrow.domain });
  const pingFile = await ship(d1.shipId ?? "", d1.manifest?.apiKey ?? "", "GET", "/api/sync/ping");
  check("... and the ship can use the key from the file at once (200, answered by OFFICE-ALPHA)", pingFile.status === 200 && pingFile.json?.shoreInstanceId === "OFFICE-ALPHA", pingFile);
  const d2 = await download(T.alpha, VA3);
  check("second download: the same key again (no new key)", d2.status === 200 && d2.created === "0" && d2.newKey === "0" && d2.manifest?.apiKey === d1.manifest?.apiKey, { c: d2.created, n: d2.newKey });
  const dBeta = await download(T.beta, VB2);
  console.log(`OBSERVED  a vessel with the same name in company beta: download answers ${dBeta.status}${dBeta.err ? " " + JSON.stringify(dBeta.err) : ""}`);
  check("a second company's vessel with the same name is refused (409), nothing written in beta, alpha's master row untouched",
    dBeta.status === 409
      && (await q(P.beta, "select count(*)::int c from sync_ships where instance_id = 'SHIP-MVATLANTICSTAR'"))[0].c === 0
      && (await q(P.master, "select domain from tenant_instances where instance_id = 'SHIP-MVATLANTICSTAR'"))[0].domain === "alpha.test", { s: dBeta.status });
  const manual = await admin(T.beta, "POST", "/api/v2/sync/ships", { instanceId: "SHIP-MVATLANTICSTAR-B", vesselUuid: VB2 });
  check("... the workaround works: beta registers that vessel by hand under another id (200)", manual.status === 200, { s: manual.status, e: manual.json?.error });

  // ---------------- 8. a company with no id of its own while the server process has SYNC_INSTANCE_ID set (guide 2.3)
  console.log("\n== 8. company with no instance id of its own, while the server process has SYNC_INSTANCE_ID set");
  const KG = "gamma-proof-key-0123456789";
  await q(P.gamma, "INSERT INTO master_vessels (vessel_uuid, vessel, imo_number) VALUES ($1, 'MV GAMMA ONE', '0000000')", [VG]);
  await q(P.gamma, "INSERT INTO sync_ships (instance_id, vessel_uuid, api_key_hash) VALUES ('SHIP-GAMMA', $1, $2)", [VG, createHash("sha256").update(KG, "utf8").digest("hex")]);
  await q(P.master, "INSERT INTO tenant_instances (instance_id, vessel_id, domain, sync_api_key) VALUES ('SHIP-GAMMA', $1, 'gamma.test', $2)", [VG, KG]); // a clear legacy value is read as it is
  const gOwn = (await q(P.gamma, "select count(*)::int c from sync_settings where key = 'instance_id'"))[0].c;
  const gPing = await ship("SHIP-GAMMA", KG, "GET", "/api/sync/ping");
  const gInit = await ship("SHIP-GAMMA", KG, "POST", "/api/sync/initiate", {});
  check("company gamma has no instance id of its own (precondition)", gOwn === 0);
  check("its ship, with a valid key, is NOT served under the process variable: 503 sync_not_configured", gPing.status === 503 && gPing.json?.error === "sync_not_configured" && gInit.status === 503, { ping: [gPing.status, gPing.json], init: gInit.status });
  check("... and no batch was opened in gamma", (await q(P.gamma, "select count(*)::int c from sync_batches"))[0].c === 0);
  check("start-up log: says SYNC_INSTANCE_ID is set but not used on a multi-company office", /NOTE: SYNC_INSTANCE_ID is set, but a multi-company office does not use it/.test(serverLog));
  check("start-up log: names company gamma as having NO instance id, and does not name alpha or beta",
    serverLog.includes(`company '${T.gamma}' has NO sync instance id`)
      && !serverLog.includes(`company '${T.alpha}' has NO sync instance id`)
      && !serverLog.includes(`company '${T.beta}' has NO sync instance id`));

  // ---------------- 9. final counts: nothing of one company in the other
  console.log("\n== 9. final counts");
  const count = async (pool: pg.Pool, sqlText: string, params: unknown[]) => (await q(pool, sqlText, params))[0].c as number;
  const alpha = {
    ships: (await q(P.alpha, "select instance_id from sync_ships")).map((r) => r.instance_id as string).sort(),
    batchShips: (await q(P.alpha, "select distinct instance_id from sync_batches order by 1")).map((r) => r.instance_id),
    foreignVessel: await count(P.alpha, "select count(*)::int c from rh_fixed_tasks_v2 where vessel_id = $1", [VB]),
    foreignComment: await count(P.alpha, "select count(*)::int c from rh_office_violation_comments_v2 where vessel_id = $1", [VB]),
  };
  const beta = {
    ships: (await q(P.beta, "select instance_id from sync_ships")).map((r) => r.instance_id as string).sort(),
    batchShips: (await q(P.beta, "select distinct instance_id from sync_batches order by 1")).map((r) => r.instance_id),
    foreignVessel: await count(P.beta, "select count(*)::int c from rh_fixed_tasks_v2 where vessel_id in ($1, $2)", [VA, VA2]),
    foreignComment: await count(P.beta, "select count(*)::int c from rh_office_violation_comments_v2 where vessel_id in ($1, $2)", [VA, VA2]),
  };
  check("alpha database holds only alpha's ships, batches and rows",
    JSON.stringify(alpha.ships) === JSON.stringify(["SHIP-ALPHA", "SHIP-ALPHA2", "SHIP-MVATLANTICSTAR"])
      && alpha.batchShips.every((s: string) => s.startsWith("SHIP-ALPHA")) && alpha.foreignVessel === 0 && alpha.foreignComment === 0, alpha);
  check("beta database holds only beta's ships, batches and rows",
    JSON.stringify(beta.ships) === JSON.stringify(["SHIP-BETA", "SHIP-MVATLANTICSTAR-B"])
      && beta.batchShips.every((s: string) => s === "SHIP-BETA") && beta.foreignVessel === 0 && beta.foreignComment === 0, beta);
}

// ---------------------------------------------------------------- change capture per company, in this process (guide 2.3)
async function runCaptureChecks() {
  console.log("\n== 10. change capture per company (2.3), real tenant manager, sink and getBaseDb in this process");
  const { setChangeSink, captureChange } = await import("../server/v2/sync/changeCapture");
  const { tenantTolerantSink } = await import("../server/v2/sync/initSyncCapture");
  const { getBaseDb } = await import("../server/v2/db");
  const { resetInstanceIdCache } = await import("../server/v2/sync/syncRole");

  const pool: Record<string, pg.Pool> = { [NAME.alpha]: P.alpha, [NAME.beta]: P.beta };
  const vesselOf: Record<string, string> = { [NAME.alpha]: VA, [NAME.beta]: VB };
  setChangeSink(tenantTolerantSink); // what initSyncCapture does at start-up on a multi-company office: no database touched

  async function captureIn(tuid: string): Promise<string> {
    const uuid = randomUUID();
    await manager.runInTenantContext(tuid, async () => {
      const db: any = getBaseDb();
      await db.transaction(async (tx: any) => {
        await captureChange(tx, { table: "rh_vessel_records_v2", rowUuid: uuid, oldRow: null, newRow: { rhVesselUuid: uuid, vesselId: vesselOf[tuid], vesselReviewStatus: "open" }, actorUuid: null });
      });
    });
    return uuid;
  }
  const logOf = (tuid: string, uuid: string) => q(pool[tuid], "select instance_id, vessel_id, field_name from sync_field_log where row_uuid = $1", [uuid]);

  const ua = await captureIn(NAME.alpha);
  const ub = await captureIn(NAME.beta);
  const la = await logOf(NAME.alpha, ua);
  const lb = await logOf(NAME.beta, ub);
  check("alpha's write is logged in alpha, stamped OFFICE-ALPHA, with alpha's vessel", la.length > 0 && la.every((r) => r.instance_id === "OFFICE-ALPHA" && r.vessel_id === VA), la);
  check("beta's write is logged in beta, stamped OFFICE-BETA, with beta's vessel", lb.length > 0 && lb.every((r) => r.instance_id === "OFFICE-BETA" && r.vessel_id === VB), lb);
  check("neither log is in the other company's database", (await logOf(NAME.beta, ua)).length === 0 && (await logOf(NAME.alpha, ub)).length === 0);

  // Both companies write at the same time: the first company's id must never reach the other.
  const many = await Promise.all(Array.from({ length: 40 }, (_, i) => {
    const tuid = i % 2 === 0 ? NAME.alpha : NAME.beta;
    return captureIn(tuid).then((u) => [tuid, u] as const);
  }));
  let wrong = 0;
  for (const [tuid, uuid] of many) {
    const rows = await logOf(tuid, uuid);
    const want = tuid === NAME.alpha ? "OFFICE-ALPHA" : "OFFICE-BETA";
    if (rows.length === 0 || rows.some((r) => r.instance_id !== want)) wrong++;
    if ((await logOf(tuid === NAME.alpha ? NAME.beta : NAME.alpha, uuid)).length !== 0) wrong++;
  }
  check("40 interleaved writes of both companies: every log in its own database with its own office id", wrong === 0, { wrong });
  const ids = await Promise.all([NAME.alpha, NAME.beta].map((t) => q(pool[t], "select distinct instance_id from sync_field_log order by 1")));
  check("each database's field log holds only its own office id",
    JSON.stringify(ids[0].map((r) => r.instance_id)) === '["OFFICE-ALPHA"]' && JSON.stringify(ids[1].map((r) => r.instance_id)) === '["OFFICE-BETA"]', ids);

  // A company with no instance id of its own: the write must succeed and log nothing (refuse to log when missing).
  await q(P.beta, "DELETE FROM sync_settings WHERE key = 'instance_id'");
  resetInstanceIdCache();
  const warn = console.error;
  const seen: string[] = [];
  console.error = (...a: unknown[]) => { seen.push(a.map(String).join(" ")); };
  let threw = false;
  let ug = "";
  try { ug = await captureIn(NAME.beta); } catch { threw = true; }
  console.error = warn;
  check("business write of a company with no instance id is NOT failed", !threw);
  check("... nothing is logged for it", !threw && (await logOf(NAME.beta, ug)).length === 0);
  // The sink shortens a company id to its first 8 characters in its warning.
  check("... and the sink says so, naming the company", seen.some((l) => l.includes(`Change capture skipped for company '${NAME.beta.slice(0, 8)}...`)), seen);

  // The environment variable of the PROCESS must not stand in for the company's own id.
  process.env.SYNC_INSTANCE_ID = "OFFICE-FROM-ENV";
  resetInstanceIdCache();
  let envStamped: string[] = [];
  try {
    const ue = await captureIn(NAME.beta);
    envStamped = (await logOf(NAME.beta, ue)).map((r) => r.instance_id);
  } catch { /* a refused write would also be a failure of the rule, checked below by the stamp */ }
  check("a company without its own id does NOT borrow the process variable SYNC_INSTANCE_ID", envStamped.length === 0, { stampedWith: [...new Set(envStamped)] });
  delete process.env.SYNC_INSTANCE_ID;
  await q(P.beta, "INSERT INTO sync_settings (key, value) VALUES ('instance_id', 'OFFICE-BETA') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value");
  resetInstanceIdCache();
}

// ---------------------------------------------------------------- one ship id, two companies, same moment (guide 2.1), in this process
async function runRegistrationRace() {
  console.log("\n== 11. a ship id belongs to ONE company, also when two companies ask at the same moment (2.1)");
  const { TenantInstanceTakenError } = await import("../server/utils/tenantConnectionManager");
  const N = 40;
  let clean = 0;
  for (let i = 0; i < N; i++) {
    const id = `SHIP-RACE-${i}`;
    const res = await Promise.allSettled([
      manager.upsertTenantInstance(id, null, "alpha.test", "enc:v1:aaa:bbb:ccc"),
      manager.upsertTenantInstance(id, null, "beta.test", "enc:v1:ddd:eee:fff"),
    ]);
    const won = res.map((r) => r.status === "fulfilled");
    const taken = res.map((r) => r.status === "rejected" && r.reason instanceof TenantInstanceTakenError);
    const row = (await q(P.master, "select domain, sync_api_key from tenant_instances where instance_id = $1", [id]))[0];
    const winner = won[0] ? 0 : won[1] ? 1 : -1;
    const domains = ["alpha.test", "beta.test"];
    const keys = ["enc:v1:aaa:bbb:ccc", "enc:v1:ddd:eee:fff"];
    if (won.filter(Boolean).length === 1 && taken[1 - winner] && row?.domain === domains[winner] && row?.sync_api_key === keys[winner]) clean++;
  }
  check(`${N} simultaneous registrations of one fresh ship id by two companies: exactly one wins every time, and its company and key are what is stored`, clean === N, { clean, of: N });
}

// ---------------------------------------------------------------- the daily prune and a company that stops answering (guide 2.4), in this process
async function runPruneTimeLimit() {
  console.log("\n== 12. daily prune: a company whose database stops answering does not hold up the others (2.4)");
  const { SyncPruneScheduler } = await import("../server/v2/sync/syncPrune");

  // One old, already-synced change-log row per company: exactly what a prune deletes.
  const seedOld = async (pool: pg.Pool, office: string) => {
    const uuid = randomUUID();
    await q(pool, "INSERT INTO sync_field_log (instance_id, table_name, row_uuid, field_name, op, is_synced, changed_at) VALUES ($1, 'rh_vessel_records_v2', $2, 'vessel_review_status', 'I', true, now() - interval '200 days')", [office, uuid]);
    return uuid;
  };
  const rowsLeft = async (pool: pg.Pool, uuid: string) => (await q(pool, "select count(*)::int c from sync_field_log where row_uuid = $1", [uuid]))[0].c as number;
  const ua = await seedOld(P.alpha, "OFFICE-ALPHA");
  const ub = await seedOld(P.beta, "OFFICE-BETA");
  const ug = await seedOld(P.gamma, "OFFICE-GAMMA");
  // A batch an office opened for a ship that never got its 'complete': housekeeping closes it after 6 hours. One old one per
  // company, and a recent one in alpha that must be left alone.
  const staleIn = async (pool: pg.Pool, ship: string, age: string) =>
    (await q(pool, `INSERT INTO sync_batches (instance_id, status, started_at) VALUES ($1, 'started', now() - interval '${age}') RETURNING batch_id`, [ship]))[0].batch_id as string;
  const batchOf = async (pool: pg.Pool, id: string) => (await q(pool, "select status, error_message from sync_batches where batch_id = $1", [id]))[0];
  const sa = await staleIn(P.alpha, "SHIP-ALPHA", "8 hours");
  const sb = await staleIn(P.beta, "SHIP-BETA", "8 hours");
  const sg = await staleIn(P.gamma, "SHIP-GAMMA", "8 hours");
  const recent = await staleIn(P.alpha, "SHIP-ALPHA", "5 minutes");

  const scheduler = new SyncPruneScheduler(undefined, 2000); // 2 seconds per company for the proof (the default is 30 minutes)
  const warn = console.error;
  const seen: string[] = [];
  const lockConn = await P.beta.connect();
  let first: any;
  let second: any;
  let tookFirst = 0;
  let tookSecond = 0;
  let alphaGone = false;
  let gammaGone = false;
  try {
    // Beta's prune cannot get at its change log: its DELETE waits for this lock, like a database that stopped answering.
    await lockConn.query("SET lock_timeout = '10s'");
    await lockConn.query("BEGIN");
    await lockConn.query("LOCK TABLE sync_field_log IN ACCESS EXCLUSIVE MODE");
    console.error = (...a: unknown[]) => { seen.push(a.map(String).join(" ")); };
    let t0 = Date.now();
    first = await scheduler.runOnce();
    tookFirst = Date.now() - t0;
    alphaGone = (await rowsLeft(P.alpha, ua)) === 0;
    gammaGone = (await rowsLeft(P.gamma, ug)) === 0;
    t0 = Date.now();
    second = await scheduler.runOnce(); // beta is still stuck: it is not started again
    tookSecond = Date.now() - t0;
  } finally {
    console.error = warn;
    await lockConn.query("ROLLBACK").catch(() => undefined); // beta's database answers again
    lockConn.release();
  }
  check("pass 1 does not hang: it gives up on beta after the time limit and prunes the other companies",
    first !== null && tookFirst < 15000 && first.fieldLogs === 2 && alphaGone && gammaGone, { tookFirst, fieldLogs: first?.fieldLogs, alphaGone, gammaGone });
  const closedA = await batchOf(P.alpha, sa);
  const closedG = await batchOf(P.gamma, sg);
  check("pass 1 also closes the batches that never ended (older than 6 hours) as failed, 'Interrupted', and leaves a recent one alone",
    closedA.status === "failed" && /^Interrupted:/.test(closedA.error_message) && closedG.status === "failed" && (await batchOf(P.alpha, recent)).status === "started",
    { alpha: closedA, gamma: closedG });
  check("... but not beta's yet: its database was stuck", (await batchOf(P.beta, sb)).status === "started");
  check("... and the log says beta did not finish in time", seen.some((l) => /still running after 2 s/.test(l)), seen);
  check("pass 2 does not start beta again while its first run is still stuck, and returns at once",
    second !== null && tookSecond < 1500 && seen.some((l) => /the previous run has not ended yet/.test(l)), { tookSecond });

  await Promise.all([...((scheduler as any).busy as Map<string, Promise<unknown>>).values()]); // beta's own run ends now
  check("once beta's database answers again its first run finishes by itself (the old row is deleted)", (await rowsLeft(P.beta, ub)) === 0);
  check("... and beta's old batch is closed too", (await batchOf(P.beta, sb)).status === "failed");
  const ub2 = await seedOld(P.beta, "OFFICE-BETA");
  const third = await scheduler.runOnce();
  check("the next pass prunes beta again", third !== null && third.fieldLogs === 1 && (await rowsLeft(P.beta, ub2)) === 0, { fieldLogs: third?.fieldLogs });
}


// ---------------------------------------------------------------- the sync log and the drift check per company (Step 9), real server
async function runOpsChecks() {
  console.log("\n== 13. sync log and drift check per company (Step 9): the real server, two companies");
  const { capturedInsert } = await import("../server/v2/sync/capturedWrite");
  const { rhNcReportsV2 } = await import("../shared/v2/rest-hours/schema");
  const T = { alpha: NAME.alpha, beta: NAME.beta };
  const tag = (t: string) => `[SyncDiag] [company ${t}] `;

  // The server wrote its own lines: the scheduled health check and the scheduled drift scan, each company inside its own context.
  const day = new Date().toISOString().slice(0, 10);
  const raw = readFileSync(path.join(LOG_DIR, `sync-diag-${day}.log`), "utf8");
  check("the server's log file has a HEALTH line for each company, tagged with it", raw.includes(`${tag(T.alpha)}HEALTH `) && raw.includes(`${tag(T.beta)}HEALTH `));
  check("... and a DRIFT SCAN line for each company", raw.includes(`${tag(T.alpha)}DRIFT SCAN`) && raw.includes(`${tag(T.beta)}DRIFT SCAN`));

  // Reading it through the API: a company gets only its own lines.
  const list = await admin(T.alpha, "GET", "/api/v2/sync/diag-logs");
  check("the list of log files shows the days and no folder or sizes on a multi-company office",
    list.status === 200 && list.json?.directory === undefined && list.json?.logs?.length > 0 && list.json.logs[0].sizeBytes === undefined, list.json);
  const readA = await admin(T.alpha, "GET", "/api/v2/sync/diag-log");
  const readB = await admin(T.beta, "GET", "/api/v2/sync/diag-log");
  check("alpha reads only alpha's lines", readA.status === 200 && readA.text.includes(tag(T.alpha)) && !readA.text.includes(T.beta), readA.text.slice(0, 300));
  check("beta reads only beta's lines", readB.status === 200 && readB.text.includes(tag(T.beta)) && !readB.text.includes(T.alpha), readB.text.slice(0, 300));
  check("the file itself holds both (the filter is what separates them)", raw.includes(T.alpha) && raw.includes(T.beta));
  check("a date that is not a date is refused", (await admin(T.alpha, "GET", "/api/v2/sync/diag-log?date=..%2Fsecret")).status === 400);
  check("a day with no log answers 404", (await admin(T.alpha, "GET", "/api/v2/sync/diag-log?date=2001-01-01")).status === 404);

  // Drift: a real change through capture in alpha, then a write that skips capture.
  const U = randomUUID();
  await manager.runInTenantContext(T.alpha, async () => {
    await capturedInsert(null, rhNcReportsV2, "ncReportUuid", {
      ncReportUuid: U, crewMemberId: "CM1", vesselId: VA, rank: "OS", monthValue: "2026-12",
      identifiedRootCause: "cause", preventiveAction: "p1", status: "Open",
    }, "user-1");
  });
  await q(P.alpha, "UPDATE sync_field_log SET changed_at = changed_at - interval '10 minutes' WHERE row_uuid = $1", [U]); // past the 5-minute settle
  const clean = await admin(T.alpha, "POST", "/api/v2/sync/drift/scan", {});
  check("alpha: a row written through capture shows no drift", clean.status === 200 && clean.json.findingsTotal === 0 && clean.json.rowsCompared >= 1, clean.json);
  await q(P.alpha, "UPDATE rh_nc_reports_v2 SET preventive_action = 'sneaky' WHERE nc_report_uuid = $1", [U]);
  const dirty = await admin(T.alpha, "POST", "/api/v2/sync/drift/scan", {});
  check("alpha: a write that skipped capture is found",
    dirty.json?.findingsTotal === 1 && dirty.json.findings[0].fieldName === "preventive_action" && dirty.json.findings[0].actual === "sneaky", dirty.json);
  const betaScan = await admin(T.beta, "POST", "/api/v2/sync/drift/scan", {});
  check("beta: the same scan finds nothing (it reads only beta's database)", betaScan.status === 200 && betaScan.json.findingsTotal === 0, betaScan.json);
  const driftA = await admin(T.alpha, "GET", "/api/v2/sync/drift");
  const driftB = await admin(T.beta, "GET", "/api/v2/sync/drift");
  const storedA = Number((await q(P.alpha, "select count(*)::int n from sync_drift_findings"))[0].n);
  const storedB = Number((await q(P.beta, "select count(*)::int n from sync_drift_findings"))[0].n);
  check("alpha's finding is stored in alpha's database only", driftA.json?.open === 1 && driftB.json?.open === 0 && storedA === 1 && storedB === 0, { driftA: driftA.json?.open, driftB: driftB.json?.open, storedA, storedB });
  check("a bad scan request is refused with 400", (await admin(T.alpha, "POST", "/api/v2/sync/drift/scan", { dryRun: "yes" })).status === 400);

  // Those scans are in the log, each with its own company.
  const after = await admin(T.alpha, "GET", "/api/v2/sync/diag-log");
  const afterB = await admin(T.beta, "GET", "/api/v2/sync/diag-log");
  check("alpha's log shows its scan that found 1 field; beta's log does not", /DRIFT SCAN: 1 finding\(s\)/.test(after.text) && !/DRIFT SCAN: 1 finding\(s\)/.test(afterB.text));
}

// ---------------------------------------------------------------- apply order against the real foreign keys (Step 5), in this process
async function runOrderChecks() {
  console.log("\n== 14. apply order against the real foreign keys (Step 5): company alpha, built from the migrations");

  // (a) every foreign key between two registered tables has its parent applied first.
  const cfg = await q(P.alpha, "SELECT table_name, apply_order FROM sync_table_config");
  const order = new Map<string, number>(cfg.map((r) => [r.table_name as string, Number(r.apply_order)]));
  const fks = await q(P.alpha, `SELECT con.conname, child.relname AS child, parent.relname AS parent
      FROM pg_constraint con JOIN pg_class child ON child.oid = con.conrelid JOIN pg_class parent ON parent.oid = con.confrelid
     WHERE con.contype = 'f' AND child.relname = ANY($1) AND parent.relname = ANY($1) AND child.relname <> parent.relname`, [[...order.keys()]]);
  const wrong = fks.filter((f) => !(order.get(f.parent)! < order.get(f.child)!)).map((f) => `${f.child} -> ${f.parent} (${f.conname})`);
  check(`every foreign key between registered tables has its parent applied first (${fks.length} found)`, fks.length >= 2 && wrong.length === 0, { found: fks.length, wrong });

  // (b) the ship's pull loop (inApplyOrder, then applyWholeRows, one transaction) on one chunk from the office: a new person,
  // a new assignment and a plan row that points at that assignment. The office may list them in any order.
  const { getDb } = await import("../server/v2/db");
  const { inApplyOrder } = await import("../server/v2/sync/applyOrder");
  const { applyWholeRows, enableTriggerBypass } = await import("../server/v2/sync/syncApplier");
  const { getTableSyncConfig, resetSyncConfigCache } = await import("../server/v2/sync/syncConfig");
  const VESSEL = randomUUID(), PLAN = randomUUID(), ASSIGN = randomUUID(), CREW = randomUUID();
  await q(P.alpha, "INSERT INTO master_vessels (vessel_uuid) VALUES ($1)", [VESSEL]); // a ship has its vessel from the provisioning file
  const pull = () => manager.runInTenantContext(NAME.alpha, async () => {
    const at = new Date().toISOString();
    const rows: Record<string, any[]> = {
      vessel_planning_v2: [{ plan_uuid: PLAN, vessel_uuid: VESSEL, rank_id: "R1", rank: "Master", crew_assign_uuid: ASSIGN, updated_at: at }],
      crew_assignments: [{ assign_uuid: ASSIGN, crew_uuid: CREW, vessel_uuid: VESSEL, assignment_type: "Planned", updated_at: at }],
      crew_members_v2: [{ crew_uuid: CREW, emp_no: "ORD100", updated_at: at }],
    };
    const ctx = { receiverInstanceId: "SHIP-ORDER", senderInstanceId: "OFFICE-ORDER", batchId: randomUUID(), vesselScope: VESSEL };
    const out = { applied: {} as Record<string, number>, failed: [] as string[], listed: [] as string[] };
    await getDb().transaction(async (tx: any) => {
      await enableTriggerBypass(tx);
      for (const [table, list] of await inApplyOrder(tx, Object.entries(rows))) {
        const c = await getTableSyncConfig(tx, table);
        const r = await applyWholeRows(tx, table, list, ctx, { insertOnly: c?.category === "BOTH_EDITABLE" });
        out.listed.push(table);
        out.applied[table] = r.counts.applied;
        for (const e of r.errors) out.failed.push(e.error);
      }
    });
    return out;
  });
  const clear = async () => {
    await q(P.alpha, "DELETE FROM vessel_planning_v2 WHERE plan_uuid = $1", [PLAN]);
    await q(P.alpha, "DELETE FROM crew_assignments WHERE assign_uuid = $1", [ASSIGN]);
    await q(P.alpha, "DELETE FROM crew_members_v2 WHERE crew_uuid = $1", [CREW]);
  };

  // The numbers 0292 set (plans first): the plan row must fail on its foreign key, so this check can fail.
  await q(P.alpha, "UPDATE sync_table_config SET apply_order = 10 WHERE table_name = 'vessel_planning_v2'");
  await q(P.alpha, "UPDATE sync_table_config SET apply_order = 20 WHERE table_name = 'vessel_planning_attachments_v2'");
  resetSyncConfigCache();
  const before = await pull();
  check("with the numbers of 0292 (plans before assignments) the plan row fails on its foreign key",
    before.failed.length === 1 && /fk_vessel_planning_crew_assignment/.test(before.failed[0]) && before.applied.vessel_planning_v2 === 0, before);
  await clear();

  // Migration 0295, the file itself, run twice (safe to run again).
  const fix = readFileSync(path.join(ROOT, "migrations", "0295_sync_apply_order_planning_after_assignments.sql"), "utf8");
  await P.alpha.query(fix);
  await P.alpha.query(fix);
  resetSyncConfigCache();
  const nums = Object.fromEntries((await q(P.alpha, "SELECT table_name, apply_order FROM sync_table_config WHERE table_name IN ('crew_members_v2','crew_assignments','vessel_planning_v2','vessel_planning_attachments_v2')")).map((r) => [r.table_name, Number(r.apply_order)]));
  check("0295 (run twice) puts the numbers at people 10, assignments 20, plans 30, plan attachments 40",
    nums.crew_members_v2 === 10 && nums.crew_assignments === 20 && nums.vessel_planning_v2 === 30 && nums.vessel_planning_attachments_v2 === 40, nums);
  const after = await pull();
  check("with 0295 the same pull applies people, assignments, then the plan, and nothing fails",
    after.listed.join(">") === "crew_members_v2>crew_assignments>vessel_planning_v2" && after.failed.length === 0 &&
    after.applied.crew_members_v2 === 1 && after.applied.crew_assignments === 1 && after.applied.vessel_planning_v2 === 1, after);
  const stored = Number((await q(P.alpha, "SELECT count(*)::int n FROM vessel_planning_v2 WHERE plan_uuid = $1 AND crew_assign_uuid = $2", [PLAN, ASSIGN]))[0].n);
  check("the plan row is stored and points at its assignment", stored === 1, stored);
  await clear();
  await q(P.alpha, "DELETE FROM master_vessels WHERE vessel_uuid = $1", [VESSEL]);
}

// ---------------------------------------------------------------- run, then always clean up
async function cleanup() {
  stopServer();
  try { rmSync(LOG_DIR, { recursive: true, force: true }); } catch { /* the folder is temporary */ }
  await sleep(1500);
  try { await manager?.closeAll(); } catch { /* already closed */ }
  for (const pool of [P.master, P.alpha, P.beta, P.gamma]) await pool.end().catch(() => undefined);
  // Connections of server modules that were imported in this process (the main database) are still open: end them with the database.
  process.on("uncaughtException", () => { /* a connection ended by DROP DATABASE; nothing to report */ });
  for (const name of Object.values(NAME)) {
    await P.admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()", [name]).catch(() => undefined);
    await P.admin.query(`DROP DATABASE IF EXISTS "${name}"`).catch((e) => console.error(`could not drop ${name}: ${e.message}`));
  }
  await P.admin.end().catch(() => undefined);
}

async function main() {
  let crashed = false;
  try {
    await prepare();
    const port = await freePort();
    BASE = `http://localhost:${port}`;
    console.log(`Starting the office server on port ${port} (multi-company, SYNC_INSTANCE_ID set on purpose)...`);
    server = startServer(port);
    await waitReady(port, server, 5 * 60 * 1000);
    await runChecks();
    await runCaptureChecks();
    await runRegistrationRace();
    await runPruneTimeLimit();
    await runOpsChecks();
    await runOrderChecks();
  } catch (err: any) {
    crashed = true;
    console.error(`\nThe proof stopped early: ${err?.stack || err}`);
  }
  if (crashed || failed > 0) {
    const tail = serverLog.split(/\r?\n/).slice(-60).join("\n");
    console.error(`\n--- last lines of the office server log ---\n${tail}\n--- end ---`);
  }
  await cleanup();
  console.log(`\n${total - failed}/${total} checks passed${failed ? `, ${failed} FAILED` : ""}${crashed ? " (the run stopped early)" : ""}`);
  process.exit(crashed ? 3 : failed ? 1 : 0);
}

process.on("SIGINT", () => { void cleanup().finally(() => process.exit(130)); });
void main();
