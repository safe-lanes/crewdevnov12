// Real ships through a MULTI-COMPANY office (review item 3, Step 2.5).
//
// verify-sync-multitenancy.ts simulates the ship side over HTTP. This script uses REAL ships: two ship
// containers (the same code as the office, started as ships) that are provisioned from a file, run their own
// sync engine and talk to ONE office that serves two companies.
//
// What it builds (all scratch, your running lab is not touched):
//   office  : the real server on the host (MASTER_DATABASE_URL set = multi-company), databases
//             mcl_<run>_main, _master, _alpha, _beta. alpha and beta are COPIES of the development database
//             (so there are real vessels, crew and Rest Hours data); sync state is cleared in the copies.
//   ship A  : container, own Postgres, vessel "Gas Mia", registered in company alpha
//   ship B  : container, own Postgres, vessel "Aqua Venture", registered in company beta
//
// What it checks: provisioning file per company, import on each ship, first cycle, a Rest Hours row made on
// each ship arrives in ITS company's database only, an office comment made in each company arrives at ITS ship
// only, repeat cycles are quiet, and each company database has only its own ship's batches.
//
// Needs: Docker, PostgreSQL client tools (pg_dump, pg_restore; set PG_BIN or have them on PATH), and
//   MC_SOURCE_DATABASE_URL = the development database to copy (read only; the server must allow CREATE DATABASE).
// Ports used: office 5071 (not 5060/5061: fetch refuses those ports), ships 5201 and 5202, ship databases 5441 and 5442 (override: MC_OFFICE_PORT, ...).
// Time: about 8 to 15 minutes the first time (image build). Cleans up everything unless MC_KEEP=1.
//
// Run:  npm run verify:real-ship-multicompany      (exit code 0 = all checks passed)

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_URL = process.env.MC_SOURCE_DATABASE_URL;
if (!SOURCE_URL) {
  console.error("Set MC_SOURCE_DATABASE_URL to the development database to copy (the server must allow CREATE DATABASE).");
  process.exit(2);
}
const KEEP = process.env.MC_KEEP === "1";
const OFFICE_PORT = Number(process.env.MC_OFFICE_PORT ?? 5071);
const PORT = { a: Number(process.env.MC_SHIP_A_PORT ?? 5201), b: Number(process.env.MC_SHIP_B_PORT ?? 5202) };
const DBPORT = { a: Number(process.env.MC_SHIP_A_DB_PORT ?? 5441), b: Number(process.env.MC_SHIP_B_DB_PORT ?? 5442) };
// The scratch office databases live in their OWN Postgres container, so the development server is only read (pg_dump).
const SCRATCH_PORT = Number(process.env.MC_SCRATCH_DB_PORT ?? 5450);
const scratchUrl = (db: string) => `postgres://postgres:postgres@localhost:${SCRATCH_PORT}/${db}`;

const RUN = `mcl_${Date.now().toString(36)}`;
const NAME = { main: `${RUN}_main`, master: `${RUN}_master`, alpha: `${RUN}_alpha`, beta: `${RUN}_beta` } as const;
const COMPANY = {
  alpha: { tuid: NAME.alpha, domain: "alpha.test", company: "Alpha Lines", office: "OFFICE-ALPHA", vessel: "Gas Mia", key: "a" as const },
  beta: { tuid: NAME.beta, domain: "beta.test", company: "Beta Shipping", office: "OFFICE-BETA", vessel: "Aqua Venture", key: "b" as const },
};
const WORK = mkdtempSync(path.join(os.tmpdir(), "mclab-"));
const FILES = path.join(WORK, "files");
mkdirSync(FILES);
const COMPOSE = path.join(WORK, "docker-compose.yml");
const LOG_DIR = path.join(WORK, "office-sync-log");
const PROJECT = "mclab";

const src = new URL(SOURCE_URL);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const newPool = (url: string) => {
  const p = new pg.Pool({ connectionString: url, max: 3 });
  p.on("error", () => undefined);
  return p;
};
const q = async (pool: pg.Pool, text: string, params: unknown[] = []): Promise<any[]> => (await pool.query(text, params)).rows;

let failed = 0;
let total = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || extra === undefined ? "" : "  -> " + JSON.stringify(extra)}`);
}
const step = (s: string) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- tools
function pgBin(tool: string): string {
  const dirs = [process.env.PG_BIN, "C:/Program Files/PostgreSQL/17/bin", "C:/Program Files/PostgreSQL/16/bin"].filter(Boolean) as string[];
  for (const d of dirs) {
    const p = path.join(d, process.platform === "win32" ? `${tool}.exe` : tool);
    if (existsSync(p)) return p;
  }
  return tool; // on PATH
}
function run(cmd: string, args: string[], opts: { env?: Record<string, string>; cwd?: string; quiet?: boolean } = {}) {
  const r = spawnSync(cmd, args, { cwd: opts.cwd ?? ROOT, env: { ...process.env, ...(opts.env ?? {}) }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (!opts.quiet && r.status !== 0) console.log(`   ${cmd} ${args.slice(0, 3).join(" ")} ... exit ${r.status}\n${(r.stderr || r.stdout || "").slice(-1500)}`);
  return r;
}
const compose = (...args: string[]) => run("docker", ["compose", "-p", PROJECT, "-f", COMPOSE, ...args]);

function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, () => s.close(() => resolve(true)));
  });
}

// ---------------------------------------------------------------- HTTP
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const devToken = (payload: unknown) => `${b64({ alg: "none", typ: "JWT" })}.${b64(payload)}.devsig`;
const OFFICE_TOKEN = devToken({ id: 2, domain: "dev", userType: "Office", role: "Sail Admin", roleId: "" });
const shipToken = (vesselUuid: string) => devToken({ id: 7, domain: "dev", userType: "Ship", role: "Vessel Admin", roleId: "", vessels: [vesselUuid] });

async function http(base: string, method: string, urlPath: string, headers: Record<string, string> = {}, body?: unknown, raw = false) {
  const res = await fetch(base + urlPath, {
    method,
    signal: AbortSignal.timeout(180000),
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (raw) return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()), json: null as any };
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, headers: res.headers, buf: null as any, json, text };
}
const OFFICE = `http://localhost:${OFFICE_PORT}`;
const office = (tuid: string, method: string, p: string, body?: unknown) =>
  http(OFFICE, method, p, { Authorization: `Bearer ${OFFICE_TOKEN}`, "x-tenant-id": tuid }, body);

// ---------------------------------------------------------------- office server
let server: ChildProcess | null = null;
let serverLog = "";
function startOffice(): ChildProcess {
  const tsxCli = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
  const child = spawn(process.execPath, [tsxCli, "--env-file-if-exists=.env", "server/index.ts"], {
    cwd: ROOT,
    env: {
      ...process.env, NODE_ENV: "development", PORT: String(OFFICE_PORT), TZ: "UTC", AUTH_BYPASS: "true",
      DATABASE_URL: scratchUrl(NAME.main), MASTER_DATABASE_URL: scratchUrl(NAME.master),
      SYNC_LOG_DIR: LOG_DIR,
    },
    stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32", windowsHide: true,
  });
  child.stdout?.on("data", (d) => { serverLog += d.toString(); });
  child.stderr?.on("data", (d) => { serverLog += d.toString(); });
  return child;
}
function stopOffice() {
  if (!server || server.exitCode !== null || !server.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
  else { try { process.kill(-server.pid, "SIGTERM"); } catch { server.kill("SIGTERM"); } }
}
async function waitHealth(base: string, label: string, ms: number, child?: ChildProcess) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (child && child.exitCode !== null) throw new Error(`${label} stopped during start-up (exit ${child.exitCode})`);
    try { if ((await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(5000) })).status === 200) return; } catch { /* not yet */ }
    await sleep(2000);
  }
  throw new Error(`${label} was not ready in time`);
}

// ---------------------------------------------------------------- main flow
const P: Record<string, pg.Pool> = {};
const ship: Record<"a" | "b", { id: string; vesselUuid: string; db: pg.Pool; port: number; token: string; file: string }> = {} as any;

async function buildOfficeWorld() {
  step("1. Scratch databases: master, main, and two company copies of the development database");
  const admin = new pg.Client({ connectionString: scratchUrl("postgres") });
  await admin.connect();
  for (const n of Object.values(NAME)) await admin.query(`CREATE DATABASE "${n}"`);
  for (const n of Object.values(NAME)) await admin.query(`ALTER DATABASE "${n}" SET timezone TO 'UTC'`);
  await admin.end();

  const dump = path.join(WORK, "source.dump");
  const env = { PGPASSWORD: decodeURIComponent(src.password) };
  const conn = ["-h", src.hostname, "-p", src.port || "5432", "-U", decodeURIComponent(src.username)];
  const scratchConn = ["-h", "localhost", "-p", String(SCRATCH_PORT), "-U", "postgres"];
  const d = run(pgBin("pg_dump"), [...conn, "-Fc", "--no-owner", "--no-privileges", "-f", dump, src.pathname.slice(1)], { env });
  check("development database dumped (read only)", d.status === 0 && existsSync(dump));
  for (const c of [COMPANY.alpha, COMPANY.beta]) {
    const r = run(pgBin("pg_restore"), [...scratchConn, "--no-owner", "--no-privileges", "-d", c.tuid, dump], { env: { PGPASSWORD: "postgres" }, quiet: true });
    // pg_restore exits 1 on harmless warnings (extensions, comments); the data check below decides.
    P[c.tuid] = newPool(scratchUrl(c.tuid));
    const n = (await q(P[c.tuid], "select count(*)::int c from master_vessels"))[0].c;
    check(`company ${c.company}: copy restored (${n} vessels)`, n > 0 && (r.status === 0 || n > 0), { exit: r.status });
  }
  P.master = newPool(scratchUrl(NAME.master));
  await q(P.master, readFileSync(path.join(ROOT, "migrations", "master", "0001_create_tenants_table.sql"), "utf8"));
  for (const c of [COMPANY.alpha, COMPANY.beta]) await q(P.master, "INSERT INTO tenants (tuid, domain, company_name) VALUES ($1, $2, $3)", [c.tuid, c.domain, c.company]);

  for (const c of [COMPANY.alpha, COMPANY.beta]) {
    const pool = P[c.tuid];
    // The copies must not carry the development ships or its sync state: each company starts with no ship.
    await q(pool, "DELETE FROM sync_ships");
    for (const t of ["sync_batches", "sync_table_checkpoints", "sync_conflict_log", "sync_failed_rows", "sync_row_aliases"]) {
      await q(pool, `DELETE FROM ${t}`).catch(() => undefined);
    }
    await q(pool, "INSERT INTO sync_settings (key, value) VALUES ('instance_id', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [c.office]);
    await q(pool, "INSERT INTO sync_settings (key, value) VALUES ('public_shore_url', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [`http://host.docker.internal:${OFFICE_PORT}`]);
  }
}

async function startOfficeServer() {
  step("2. The real office server in multi-company mode");
  mkdirSync(LOG_DIR, { recursive: true });
  server = startOffice();
  await waitHealth(OFFICE, "the office server", 900000, server);
  check("office server started in multi-company mode (Multi-tenant mode: ENABLED)", serverLog.includes("Multi-tenant mode: ENABLED"), serverLog.slice(-300));
  const noKey = await http(OFFICE, "GET", "/api/sync/ping");
  check("the sync door without credentials answers 401", noKey.status === 401, { s: noKey.status });
}

async function provisionShips() {
  step("3. Provisioning file per company (the first download registers the ship and writes the master row)");
  for (const c of [COMPANY.alpha, COMPANY.beta]) {
    const vessel = (await q(P[c.tuid], "select vessel_uuid from master_vessels where vessel = $1 and is_deleted is not true", [c.vessel]))[0];
    if (!vessel) throw new Error(`vessel ${c.vessel} not found in the copy`);
    const setUrl = await office(c.tuid, "PUT", "/api/v2/sync/shore-url", { shoreUrl: `http://host.docker.internal:${OFFICE_PORT}` });
    check(`${c.company}: office address set`, setUrl.status === 200, { s: setUrl.status, e: setUrl.json?.error });
    const dl = await http(OFFICE, "POST", "/api/v2/sync/provision/bundle", { Authorization: `Bearer ${OFFICE_TOKEN}`, "x-tenant-id": c.tuid }, { vesselUuid: vessel.vessel_uuid }, true);
    const shipId = dl.headers.get("x-ship-id") ?? "";
    check(`${c.company}: file for ${c.vessel} downloaded, ship ${shipId}`, dl.status === 200 && !!shipId && dl.buf.length > 1000, { s: dl.status, n: dl.buf?.length, e: dl.buf?.toString("utf8").slice(0, 200) });
    const file = `${c.key}.json.gz`;
    writeFileSync(path.join(FILES, file), dl.buf);
    ship[c.key] = { id: shipId, vesselUuid: vessel.vessel_uuid, db: null as any, port: PORT[c.key], token: shipToken(vessel.vessel_uuid), file };
  }
  const m = Object.fromEntries((await q(P.master, "select instance_id, domain from tenant_instances")).map((r) => [r.instance_id, r.domain]));
  check("master table: each ship maps to its own company", m[ship.a.id] === COMPANY.alpha.domain && m[ship.b.id] === COMPANY.beta.domain, m);
  check("the two ships have different ids", !!ship.a.id && ship.a.id !== ship.b.id);
}

function composeText(withShips: boolean): string {
  const officeDb = `
  db-office:
    image: postgres:17
    environment: { POSTGRES_PASSWORD: postgres, TZ: UTC, PGTZ: UTC }
    command: ["postgres", "-c", "timezone=UTC", "-c", "log_timezone=UTC", "-c", "max_connections=300"]
    ports: ["${SCRATCH_PORT}:5432"]
    healthcheck: { test: ["CMD-SHELL", "pg_isready -U postgres"], interval: 3s, timeout: 3s, retries: 40 }`;
  const dbSvc = (k: "a" | "b") => `
  db-${k}:
    image: postgres:17
    environment: { POSTGRES_PASSWORD: postgres, POSTGRES_DB: crew_ship, TZ: UTC, PGTZ: UTC }
    command: ["postgres", "-c", "timezone=UTC", "-c", "log_timezone=UTC"]
    ports: ["${DBPORT[k]}:5432"]
    healthcheck: { test: ["CMD-SHELL", "pg_isready -U postgres -d crew_ship"], interval: 5s, timeout: 3s, retries: 30 }`;
  const appSvc = (k: "a" | "b") => `
  ship-${k}:
    image: mclab-ship:latest
${k === "a" ? `    build: { context: "${ROOT.replace(/\\/g, "/")}", dockerfile: Dockerfile.ship }\n` : ""}    depends_on: { db-${k}: { condition: service_healthy } }
    environment:
      TZ: UTC
      NODE_ENV: development
      PORT: "5000"
      DATABASE_URL: postgres://postgres:postgres@db-${k}:5432/crew_ship
      SYNC_INSTANCE_ID: ${ship[k].id}
      SHIP_BOOTSTRAP_ADMIN_ID: "7"
      AUTH_BYPASS: "true"
      VITE_AUTH_BYPASS: "true"
      SESSION_SECRET: mclab-secret
      SYNC_FIRST_RUN_DELAY_MS: "3600000"
    stop_grace_period: 30s
    ports: ["${PORT[k]}:5000"]
    extra_hosts: ["host.docker.internal:host-gateway"]
    volumes: ["${FILES.replace(/\\/g, "/")}:/files:ro"]`;
  return `name: ${PROJECT}\nservices:${officeDb}${withShips ? dbSvc("a") + dbSvc("b") + appSvc("a") + appSvc("b") : ""}\n`;
}

async function startShips() {
  step("4. Two real ship containers: build the image, start, import the provisioning file");
  writeFileSync(COMPOSE, composeText(true));
  const b = compose("build", "ship-a");
  check("ship image built from the current code", b.status === 0);
  const up = compose("up", "-d", "db-a", "db-b", "ship-a", "ship-b");
  check("ship containers started", up.status === 0);
  for (const k of ["a", "b"] as const) await waitHealth(`http://localhost:${PORT[k]}`, `ship ${k}`, 420000);
  for (const k of ["a", "b"] as const) {
    ship[k].db = newPool(`postgres://postgres:postgres@localhost:${DBPORT[k]}/crew_ship`);
    const imp = compose("exec", "-T", `ship-${k}`, "node", "--import", "tsx", "scripts/import-ship-bundle.ts", `/files/${ship[k].file}`);
    check(`ship ${k.toUpperCase()}: provisioning file imported`, imp.status === 0 && /Imported for/.test(imp.stdout), { out: (imp.stdout + imp.stderr).slice(-300) });
    const s = Object.fromEntries((await q(ship[k].db, "select key, value from sync_settings where key in ('instance_id','vessel_uuid','shore_url')")).map((r) => [r.key, r.value]));
    check(`ship ${k.toUpperCase()}: settings are its own (id, vessel, office address)`,
      s.instance_id === ship[k].id && s.vessel_uuid === ship[k].vesselUuid && /host\.docker\.internal/.test(String(s.shore_url ?? "")), s);
  }
  compose("restart", "ship-a", "ship-b");
  for (const k of ["a", "b"] as const) await waitHealth(`http://localhost:${PORT[k]}`, `ship ${k}`, 240000);
}

async function syncNow(k: "a" | "b") {
  for (let i = 0; i < 4; i++) {
    const r = await http(`http://localhost:${PORT[k]}`, "POST", "/api/v2/sync/trigger", { Authorization: `Bearer ${ship[k].token}` }, {});
    if (r.status === 200) return r;
    await sleep(3000);
    if (i === 3) return r;
  }
  throw new Error("unreachable");
}
const lastBatch = async (db: pg.Pool) => (await q(db, "select status, records_pushed, records_pulled from sync_batches order by started_at desc limit 1"))[0];

async function scenarios() {
  const A = COMPANY.alpha, B = COMPANY.beta;
  const co = { a: P[A.tuid], b: P[B.tuid] };

  step("5. First cycle on each real ship");
  for (const k of ["a", "b"] as const) {
    const r = await syncNow(k);
    const batch = await lastBatch(ship[k].db);
    const failedRows = (await q(ship[k].db, "select count(*)::int c from sync_failed_rows"))[0].c;
    check(`ship ${k.toUpperCase()}: Sync now answered 200 with no errors`, r.status === 200 && (r.json?.errors?.length ?? 0) === 0, { s: r.status, j: r.json ?? r.text?.slice(0, 200) });
    check(`ship ${k.toUpperCase()}: last batch completed, ${batch?.records_pulled ?? "?"} rows pulled, 0 failed rows`, batch?.status === "completed" && failedRows === 0, { batch, failedRows });
  }
  const batches = {
    alphaOwn: (await q(co.a, "select count(*)::int c from sync_batches where instance_id = $1 and status = 'completed'", [ship.a.id]))[0].c,
    alphaForeign: (await q(co.a, "select count(*)::int c from sync_batches where instance_id = $1", [ship.b.id]))[0].c,
    betaOwn: (await q(co.b, "select count(*)::int c from sync_batches where instance_id = $1 and status = 'completed'", [ship.b.id]))[0].c,
    betaForeign: (await q(co.b, "select count(*)::int c from sync_batches where instance_id = $1", [ship.a.id]))[0].c,
  };
  check("each company database has its own ship's completed batch and none of the other ship's",
    batches.alphaOwn > 0 && batches.betaOwn > 0 && batches.alphaForeign === 0 && batches.betaForeign === 0, batches);

  step("6. Ship to office: a Rest Hours row made on each real ship");
  const made: Record<"a" | "b", string> = { a: "", b: "" };
  for (const k of ["a", "b"] as const) {
    const r = await http(`http://localhost:${PORT[k]}`, "POST", "/api/v2/rest-hours/fixed-tasks", { Authorization: `Bearer ${ship[k].token}` },
      { crewMemberId: `MCLAB-${k}`, vesselId: ship[k].vesselUuid, rank: "Master", name: `MCLAB ${k.toUpperCase()} ${RUN}`, monthYear: "2026-12", seaHours: "8", portHours: "0" });
    made[k] = r.json?.fixedTaskUuid ?? "";
    check(`ship ${k.toUpperCase()}: fixed task created through its own API`, (r.status === 200 || r.status === 201) && !!made[k], { s: r.status, j: r.json });
    await syncNow(k);
  }
  const has = async (pool: pg.Pool, uuid: string) => (await q(pool, "select count(*)::int c from rh_fixed_tasks_v2 where fixed_task_uuid = $1", [uuid]))[0].c;
  check("ship A's row is in company alpha under the same id, and not in beta", (await has(co.a, made.a)) === 1 && (await has(co.b, made.a)) === 0, { a: await has(co.a, made.a), b: await has(co.b, made.a) });
  check("ship B's row is in company beta under the same id, and not in alpha", (await has(co.b, made.b)) === 1 && (await has(co.a, made.b)) === 0, { a: await has(co.a, made.b), b: await has(co.b, made.b) });
  const content = (await q(co.a, "select name, vessel_id from rh_fixed_tasks_v2 where fixed_task_uuid = $1", [made.a]))[0];
  check("the row arrived with identical content", content?.name === `MCLAB A ${RUN}` && content?.vessel_id === ship.a.vesselUuid, content);

  step("7. Office to ship: an office comment made in each company");
  const oc: Record<"a" | "b", string> = { a: "", b: "" };
  for (const [k, c] of [["a", A], ["b", B]] as const) {
    const r = await office(c.tuid, "POST", "/api/v2/rest-hours/office-comments", { vesselId: ship[k].vesselUuid, monthValue: "2026-12" });
    oc[k] = r.json?.officeCommentUuid ?? "";
    check(`company ${c.company}: office comment created for ${c.vessel}`, (r.status === 200 || r.status === 201) && !!oc[k], { s: r.status, j: r.json });
  }
  for (const k of ["a", "b"] as const) await syncNow(k);
  const hasC = async (pool: pg.Pool, uuid: string) => (await q(pool, "select count(*)::int c from rh_office_violation_comments_v2 where office_comment_uuid = $1", [uuid]))[0].c;
  check("ship A received company alpha's comment and not beta's", (await hasC(ship.a.db, oc.a)) === 1 && (await hasC(ship.a.db, oc.b)) === 0, { own: await hasC(ship.a.db, oc.a), other: await hasC(ship.a.db, oc.b) });
  check("ship B received company beta's comment and not alpha's", (await hasC(ship.b.db, oc.b)) === 1 && (await hasC(ship.b.db, oc.a)) === 0, { own: await hasC(ship.b.db, oc.b), other: await hasC(ship.b.db, oc.a) });

  step("8. Repeat cycles are quiet and nothing crossed");
  for (const k of ["a", "b"] as const) {
    const r = await syncNow(k);
    const failedRows = (await q(ship[k].db, "select count(*)::int c from sync_failed_rows"))[0].c;
    check(`ship ${k.toUpperCase()}: another cycle ok, 0 failed rows`, r.status === 200 && (r.json?.errors?.length ?? 0) === 0 && failedRows === 0, { s: r.status, failedRows });
  }
  const marks = {
    alphaHasB: (await q(co.a, "select count(*)::int c from rh_fixed_tasks_v2 where name like $1", [`MCLAB B %`]))[0].c,
    betaHasA: (await q(co.b, "select count(*)::int c from rh_fixed_tasks_v2 where name like $1", [`MCLAB A %`]))[0].c,
  };
  check("no row of one ship exists in the other company's database", marks.alphaHasB === 0 && marks.betaHasA === 0, marks);
  const ships = {
    alpha: (await q(co.a, "select instance_id from sync_ships order by 1")).map((r) => r.instance_id),
    beta: (await q(co.b, "select instance_id from sync_ships order by 1")).map((r) => r.instance_id),
  };
  check("each company registry lists only its own ship", JSON.stringify(ships.alpha) === JSON.stringify([ship.a.id]) && JSON.stringify(ships.beta) === JSON.stringify([ship.b.id]), ships);
}

async function cleanup() {
  if (KEEP) { console.log(`\nMC_KEEP=1: left running. Office :${OFFICE_PORT}, ships :${PORT.a} / :${PORT.b}, work folder ${WORK}, databases ${Object.values(NAME).join(", ")}. Compose: docker compose -p ${PROJECT} -f "${COMPOSE}" down -v`); return; }
  console.log("\nCleaning up ...");
  stopOffice();
  await sleep(1500);
  for (const p of Object.values(P)) await p.end().catch(() => undefined);
  for (const k of ["a", "b"] as const) if (ship[k]?.db) await ship[k].db.end().catch(() => undefined);
  if (existsSync(COMPOSE)) compose("down", "-v", "--remove-orphans");
  try { rmSync(WORK, { recursive: true, force: true }); } catch { /* ignore */ }
}

async function main() {
  const busy: string[] = [];
  for (const p of [OFFICE_PORT, PORT.a, PORT.b, DBPORT.a, DBPORT.b, SCRATCH_PORT]) if (!(await portFree(p))) busy.push(String(p));
  if (busy.length) { console.error(`Ports in use: ${busy.join(", ")}. Free them or set MC_OFFICE_PORT, MC_SHIP_A_PORT, MC_SHIP_B_PORT, MC_SHIP_A_DB_PORT, MC_SHIP_B_DB_PORT.`); process.exit(2); }
  if (run("docker", ["info"], { quiet: true }).status !== 0) { console.error("Docker is not running."); process.exit(2); }
  console.log(`Run ${RUN}; work folder ${WORK}`);
  try {
    step("0. A throwaway Postgres container for the scratch office databases (the development server is only read)");
    writeFileSync(COMPOSE, composeText(false));
    const upDb = compose("up", "-d", "--wait", "db-office");
    check("scratch Postgres container is up", upDb.status === 0);
    if (upDb.status !== 0) throw new Error("the scratch Postgres container did not start");
    await buildOfficeWorld();
    await startOfficeServer();
    await provisionShips();
    await startShips();
    await scenarios();
  } catch (err: any) {
    failed++;
    console.log(`\nFAIL  the run stopped: ${err?.message ?? err}`);
    console.log("--- last office log lines ---\n" + serverLog.split("\n").slice(-25).join("\n"));
  } finally {
    await cleanup();
  }
  console.log(`\n${total - failed}/${total} checks passed${failed ? ` (${failed} FAILED)` : ""}`);
  process.exit(failed ? 1 : 0);
}

void main();
