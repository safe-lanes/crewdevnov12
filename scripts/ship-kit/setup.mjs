// First-time setup of a vessel PC (run by setup.bat), and the start-up check (run by start.bat / install-service.bat).
//
//   node setup.mjs                      ask the questions, make the database, write .env, install packages
//   node setup.mjs --check              only check that this folder is ready to start (no changes)
//   node setup.mjs --port               print the PORT from .env
//   node setup.mjs --answers=file.json  no questions: read the answers from a file (scripted installs, tests)
//                                       keys: pgHost pgPort pgUser pgPassword database shipId adminId jwtSecret port
//                                             force (overwrite .env) skipInstall
//
// Plain Node, no packages: it runs before `npm install`.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const dir = path.dirname(fileURLToPath(import.meta.url));
process.chdir(dir);
const args = process.argv.slice(2);
const envFile = path.join(dir, ".env");

class SetupError extends Error {}
const fail = (message) => { throw new SetupError(message); };

const SHIP_ID = /^SHIP-[A-Z0-9_-]{1,40}$/;
const PLACEHOLDER_IDS = new Set(["SHIP-VESSELNAME", "SHIP-UNKNOWN", "SHIP-CODE", "SHIP-YOURCODE"]);

function checkShipId(id) {
  if (!SHIP_ID.test(id)) fail(`Ship id "${id}" is not valid. Use SHIP- followed by capital letters, digits, - or _ (for example SHIP-GASMIA). It must be the id shown on the Office Provisioning page.`);
  if (PLACEHOLDER_IDS.has(id)) fail(`Ship id "${id}" is a placeholder. Use the real ship id from the Office Provisioning page.`);
}

// ---------------------------------------------------------------- start-up check
function checkFolder() {
  const problems = [];
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 22) problems.push(`Node.js ${process.versions.node} is too old: this kit needs Node.js 22 or newer.`);
  if (!existsSync(envFile)) problems.push("No .env file here. Run setup.bat first.");
  else {
    const env = parseEnv(readFileSync(envFile, "utf8"));
    try { checkShipId(env.SYNC_INSTANCE_ID || ""); } catch (e) { problems.push(`.env: ${e.message}`); }
    if (!env.DATABASE_URL) problems.push(".env: DATABASE_URL is empty.");
    if (!env.JWT_SECRET) problems.push(".env: JWT_SECRET is empty (it must be the same secret the SAIL parent app signs logins with).");
    if (env.AUTH_BYPASS === "true") problems.push(".env: AUTH_BYPASS=true must not be used on a vessel (production ignores it, so nobody could log in as intended). Remove it.");
    if (env.SHIP_BOOTSTRAP_ADMIN_ID && !/^[1-9]\d*$/.test(env.SHIP_BOOTSTRAP_ADMIN_ID)) problems.push(".env: SHIP_BOOTSTRAP_ADMIN_ID must be a whole number (the SAIL user id of the first admin).");
    if (env.PORT && !/^\d{2,5}$/.test(env.PORT)) problems.push(".env: PORT must be a number.");
  }
  if (!existsSync(path.join(dir, "dist", "index.js"))) problems.push("dist\\index.js is missing: the kit is incomplete. Copy the whole ship-deploy folder again.");
  if (!existsSync(path.join(dir, "dist", "public", "index.html"))) problems.push("dist\\public\\index.html is missing: the kit is incomplete.");
  // A missing migrations folder is silent in the app (it applies nothing and starts), so refuse here.
  const sql = existsSync(path.join(dir, "migrations")) ? readdirSync(path.join(dir, "migrations")).filter((f) => /^\d{4}_.+\.sql$/.test(f)) : [];
  if (sql.length === 0) problems.push("The migrations folder is missing or empty: the database would not be built. Copy the whole ship-deploy folder again.");
  if (!existsSync(path.join(dir, "node_modules"))) problems.push("Packages are not installed. Run setup.bat (needs internet once).");
  if (problems.length) fail(problems.join("\n  - "));
}

// ---------------------------------------------------------------- helpers for setup
function findPsql() {
  const probe = spawnSync("psql", ["--version"], { shell: true, encoding: "utf8" });
  if (probe.status === 0) return "psql";
  const base = "C:\\Program Files\\PostgreSQL";
  if (existsSync(base)) {
    const versions = readdirSync(base).filter((v) => existsSync(path.join(base, v, "bin", "psql.exe")))
      .sort((a, b) => Number(b) - Number(a));
    if (versions.length) return path.join(base, versions[0], "bin", "psql.exe");
  }
  return fail("PostgreSQL's psql was not found. Install PostgreSQL 17 (keep the postgres password), then run setup.bat again.");
}

function psql(bin, conn, db, sql) {
  const r = spawnSync(bin, ["-h", conn.host, "-p", conn.port, "-U", conn.user, "-d", db, "-v", "ON_ERROR_STOP=1", "-X", "-tA", "-c", sql], {
    encoding: "utf8", env: { ...process.env, PGPASSWORD: conn.password, PGCONNECT_TIMEOUT: "10" },
  });
  if (r.status !== 0) fail(`PostgreSQL said: ${(r.stderr || r.stdout || "no answer").trim()}`);
  return r.stdout.trim();
}

function envLine(key, value) {
  if (/["\\\r\n]/.test(value) || value !== value.trim()) fail(`${key} must not contain a double quote, a backslash, a line break or spaces at either end.`);
  return `${key}="${value}"`;
}

function makeAsker() {
  const muted = { on: false };
  const output = new Writable({ write(chunk, enc, cb) { if (!muted.on) process.stdout.write(chunk, enc); cb(); } });
  const rl = readline.createInterface({ input: process.stdin, output, terminal: Boolean(process.stdin.isTTY) });
  const ask = (question, { def = "", secret = false } = {}) => new Promise((resolve) => {
    process.stdout.write(`${question}${def ? ` [${def}]` : ""}: `);
    muted.on = secret;
    rl.question("", (answer) => {
      muted.on = false;
      if (secret) process.stdout.write("\n");
      resolve(answer.trim() || def);
    });
  });
  return { ask, close: () => rl.close() };
}

// ---------------------------------------------------------------- setup
async function setup() {
  const answersArg = args.find((a) => a.startsWith("--answers="));
  const scripted = answersArg ? JSON.parse(readFileSync(answersArg.slice("--answers=".length), "utf8").replace(/^\uFEFF/, "")) : null;
  const asker = scripted ? null : makeAsker();
  const get = async (key, question, opts) => (scripted ? String(scripted[key] ?? opts?.def ?? "") : asker.ask(question, opts));

  console.log("\n=== SAIL Crewing: vessel setup ===\n");
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 22) fail(`Node.js ${process.versions.node} is too old: install Node.js 22 (LTS) or newer.`);
  const bin = findPsql();
  console.log(`Node.js ${process.versions.node}, PostgreSQL tool: ${bin}\n`);

  if (existsSync(envFile) && !(scripted?.force)) {
    const again = scripted ? "n" : (await get("recreate", ".env already exists. Create it again? (y/N)", { def: "n" })).toLowerCase();
    if (again !== "y") {
      console.log("Keeping the existing .env. Checking packages only.");
      installPackages(scripted);
      checkFolder();
      console.log("\nReady. Run start.bat.");
      asker?.close();
      return;
    }
  }

  console.log("Answer the questions below. Press Enter to accept the value in [brackets].\n");
  const conn = {
    host: await get("pgHost", "PostgreSQL address", { def: "localhost" }),
    port: await get("pgPort", "PostgreSQL port", { def: "5432" }),
    user: await get("pgUser", "PostgreSQL user", { def: "postgres" }),
    password: await get("pgPassword", "PostgreSQL password (typing is hidden)", { secret: true }),
  };
  const database = await get("database", "Database name for this vessel", { def: "crew_ship" });
  const shipId = (await get("shipId", "Ship id from the Office Provisioning page (for example SHIP-GASMIA)")).toUpperCase();
  const adminId = await get("adminId", "SAIL user id of the first admin (the person who will load the starter file; a real Office user)");
  const jwtSecret = await get("jwtSecret", "JWT secret: the SAME one the SAIL parent app signs logins with (typing is hidden)", { secret: true });
  const port = await get("port", "Port for this app", { def: "5000" });
  asker?.close();

  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(database)) fail("Database name: use lowercase letters, digits and _ only (for example crew_ship).");
  checkShipId(shipId);
  if (!/^[1-9]\d*$/.test(adminId)) fail("The first admin id must be a whole number (the user's id in the SAIL app).");
  if (jwtSecret.length < 8) fail("The JWT secret is empty or too short: ask the SAIL team for the shared secret.");
  if (!/^\d{2,5}$/.test(port) || Number(port) > 65535) fail("Port must be a number such as 5000.");
  if (!/^\d{2,5}$/.test(conn.port)) fail("PostgreSQL port must be a number such as 5432.");

  console.log("\nChecking PostgreSQL...");
  psql(bin, conn, "postgres", "select 1");
  const exists = psql(bin, conn, "postgres", `select 1 from pg_database where datname = '${database}'`) === "1";
  if (exists) console.log(`Database ${database} already exists: using it.`);
  else { psql(bin, conn, "postgres", `CREATE DATABASE "${database}"`); console.log(`Database ${database} created.`); }
  // Sync refuses to run unless every database session is UTC. Set it on the database itself so it survives a restart.
  psql(bin, conn, "postgres", `ALTER DATABASE "${database}" SET timezone TO 'UTC'`);
  const zone = psql(bin, conn, database, "SHOW timezone");
  if (!/^(UTC|Etc\/UTC|GMT)$/i.test(zone)) fail(`The database time zone is "${zone}", not UTC.`);
  console.log("Database time zone: UTC.");

  const url = `postgres://${encodeURIComponent(conn.user)}:${encodeURIComponent(conn.password)}@${conn.host}:${conn.port}/${database}`;
  const lines = [
    "# SAIL Crewing: vessel settings. Written by setup.bat. Keep this file private: it holds passwords.",
    "# This vessel is a ship: no SYNC_SHORE_URL here (the office address comes from the provisioning file), and never AUTH_BYPASS.",
    envLine("DATABASE_URL", url),
    envLine("SYNC_INSTANCE_ID", shipId),
    envLine("SHIP_BOOTSTRAP_ADMIN_ID", adminId),
    envLine("JWT_SECRET", jwtSecret),
    envLine("PORT", port),
    envLine("NODE_ENV", "production"),
    envLine("TZ", "UTC"),
    "",
  ];
  writeFileSync(envFile, lines.join("\r\n"));
  // Read it back the way the app will (node --env-file) and make sure every value survived.
  const back = parseEnv(readFileSync(envFile, "utf8"));
  const expect = { DATABASE_URL: url, SYNC_INSTANCE_ID: shipId, SHIP_BOOTSTRAP_ADMIN_ID: adminId, JWT_SECRET: jwtSecret, PORT: port, NODE_ENV: "production", TZ: "UTC" };
  for (const [k, v] of Object.entries(expect)) if (back[k] !== v) fail(`.env was not read back correctly for ${k}. Remove odd characters from that answer and run setup again.`);
  console.log(".env written.");

  installPackages(scripted);
  checkFolder();
  console.log(`\nSetup finished.\n  1. Run start.bat (or install-service.bat to keep it running and start with Windows).\n  2. Open http://localhost:${port}/crewing/ship-setup (no login needed), choose the starter file from the Office and click Import.\n  3. Then open http://localhost:${port}/crewing/, sign in through the SAIL login, go to Sync, Dashboard: Test connection, then Sync now.\n`);
}

function installPackages(scripted) {
  if (scripted?.skipInstall) { console.log("Skipping package install (skipInstall)."); return; }
  if (existsSync(path.join(dir, "node_modules", ".package-lock.json"))) console.log("Packages already installed: checking them (needs internet only if something is missing)...");
  else console.log("Installing packages (needs internet once; a few minutes)...");
  const r = spawnSync("npm", ["install", "--omit=dev", "--no-audit", "--no-fund"], { cwd: dir, stdio: "inherit", shell: true });
  if (r.status !== 0) fail("npm install failed. Check the internet connection and run setup.bat again: it carries on where it stopped.");
}

try {
  if (args.includes("--port")) console.log(parseEnv(readFileSync(envFile, "utf8")).PORT || "5000");
  else if (args.includes("--check")) { checkFolder(); console.log("Ready to start."); }
  else await setup();
} catch (e) {
  if (!(e instanceof SetupError)) throw e;
  console.error(`\nPROBLEM:\n  - ${e.message}\n`);
  process.exit(1);
}
