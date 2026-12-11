// Re-runnable entry points for the sync proofs (review item 3).
//
//   node scripts/run-sync-proof.mjs office          office side: real office server, scratch databases,
//                                                   ships simulated over HTTP   (verify-sync-multitenancy.ts)
//   node scripts/run-sync-proof.mjs ship            real ship containers talking to a real office
//                                                   (verify-real-ship-multicompany.ts)
//   node scripts/run-sync-proof.mjs unit            the fast unit tests, no database and no Docker
//   node scripts/run-sync-proof.mjs all             unit, then office, then ship; stops at the first failure
//   add --check to any of them to run only the preflight (what is missing on this machine)
//
// npm: test:sync, verify:sync:office, verify:sync:ship, verify:sync:all.
//
// This is a thin wrapper: it checks what the proof needs, runs it, and prints ONE summary line per step
// (PASS / FAIL / NOT RUN, with the time). It never reports a step as passed that did not run.
//
// Needs, by step:
//   unit    nothing (Node and the repo's dependencies)
//   office  SYNC_PROOF_PG_URL = a Postgres server where scratch databases may be created and dropped, e.g.
//             SYNC_PROOF_PG_URL=postgres://postgres:postgres@localhost:5433/postgres      (about 2 to 4 minutes)
//   ship    Docker running; MC_SOURCE_DATABASE_URL = the development database to copy (read only);
//           pg_dump and pg_restore on PATH or in PG_BIN                                    (about 8 to 15 minutes)
//
// Exit code: 0 all steps passed, 1 a step failed, 2 a step could not start (something it needs is missing).

import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIN = process.platform === "win32";
const npx = WIN ? "npx.cmd" : "npx";

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const target = args.find((a) => !a.startsWith("--")) ?? "";

// ------------------------------------------------------------------ preflight

function onPath(cmd, versionArgs = ["--version"]) {
  const r = spawnSync(cmd, versionArgs, { encoding: "utf8", shell: false });
  return !r.error && r.status === 0;
}

function pgTool(name) {
  const dirs = [process.env.PG_BIN, "C:/Program Files/PostgreSQL/17/bin", "C:/Program Files/PostgreSQL/16/bin"].filter(Boolean);
  for (const d of dirs) if (existsSync(path.join(d, WIN ? `${name}.exe` : name))) return true;
  return onPath(name);
}

async function canConnect(url) {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await client.query("SELECT 1");
    return null;
  } catch (err) {
    return String(err?.message ?? err);
  } finally {
    await client.end().catch(() => {});
  }
}

// Returns a list of problems; empty means the step can start.
const preflight = {
  async unit() {
    return existsSync(path.join(ROOT, "node_modules", "vitest")) ? [] : ["dependencies are not installed (run npm install)"];
  },
  async office() {
    const url = process.env.SYNC_PROOF_PG_URL;
    if (!url) {
      return ["SYNC_PROOF_PG_URL is not set (a Postgres server where scratch databases may be created), e.g. postgres://postgres:postgres@localhost:5433/postgres"];
    }
    const err = await canConnect(url);
    return err ? [`SYNC_PROOF_PG_URL does not answer: ${err}`] : [];
  },
  async ship() {
    const problems = [];
    if (!onPath("docker", ["info"])) problems.push("Docker is not installed or not running (docker info failed)");
    if (!process.env.MC_SOURCE_DATABASE_URL) problems.push("MC_SOURCE_DATABASE_URL is not set (the development database to copy, read only)");
    if (!pgTool("pg_dump") || !pgTool("pg_restore")) problems.push("pg_dump / pg_restore not found (put them on PATH or set PG_BIN)");
    if (!existsSync(path.join(ROOT, "Dockerfile.ship"))) problems.push("Dockerfile.ship is missing");
    return problems;
  },
};

const steps = {
  unit: { label: "unit tests (sync)", cmd: npx, args: ["vitest", "run", "--config", "vitest.isolated.config.ts", "tests/unit/sync-"] },
  office: { label: "office proof (verify-sync-multitenancy)", cmd: npx, args: ["tsx", "scripts/verify-sync-multitenancy.ts"] },
  ship: { label: "ship proof (verify-real-ship-multicompany)", cmd: npx, args: ["tsx", "scripts/verify-real-ship-multicompany.ts"] },
};

// ------------------------------------------------------------------ run

function run(step) {
  return new Promise((resolve) => {
    const child = spawn(step.cmd, step.args, { cwd: ROOT, stdio: "inherit", shell: WIN, env: process.env });
    child.on("error", () => resolve(2));
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

async function runStep(name) {
  const step = steps[name];
  const problems = await preflight[name]();
  if (problems.length > 0) {
    console.log(`\nNOT RUN  ${step.label}`);
    for (const p of problems) console.log(`         - ${p}`);
    return { name, status: "NOT RUN", code: 2 };
  }
  if (checkOnly) {
    console.log(`READY    ${step.label}`);
    return { name, status: "READY", code: 0 };
  }
  console.log(`\n=== ${step.label} ===`);
  const started = Date.now();
  const code = await run(step);
  const secs = Math.round((Date.now() - started) / 1000);
  const status = code === 0 ? "PASS" : "FAIL";
  console.log(`\n${status.padEnd(8)} ${step.label} (${secs}s, exit ${code})`);
  return { name, status, code: code === 0 ? 0 : 1 };
}

const plan = { unit: ["unit"], office: ["office"], ship: ["ship"], all: ["unit", "office", "ship"] }[target];
if (!plan) {
  console.error("Usage: node scripts/run-sync-proof.mjs <unit|office|ship|all> [--check]");
  process.exit(2);
}

const results = [];
for (const name of plan) {
  const r = await runStep(name);
  results.push(r);
  if (r.code !== 0) break; // stop at the first failure or missing prerequisite
}
for (const name of plan.slice(results.length)) results.push({ name, status: "NOT RUN", code: 2, skipped: true });

console.log("\n--- summary ---");
for (const r of results) console.log(`${r.status.padEnd(8)} ${steps[r.name].label}${r.skipped ? " (earlier step did not pass)" : ""}`);
process.exit(Math.max(...results.map((r) => r.code)));
