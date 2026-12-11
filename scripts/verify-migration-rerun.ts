// Proof that my 30 migration files (0289-0318) are safe to run a second time (review item 4, Step 11).
//
// What it does, on a scratch database that it creates and drops itself:
//   1. applies the whole migrations folder to an empty database with the real runner (runMigrationsForTenant),
//   2. takes a fingerprint: row count and a hash of every row of every table (timestamps left out), plus a hash of
//      the structure (columns, indexes, constraints, triggers, functions),
//   3. runs each of the 30 files a SECOND time, in order, the way the runner does (one transaction per file),
//   4. takes the fingerprint again and compares.
//
// A file passes when the second run raises no error AND changes nothing. A file whose second run stops with an
// "already exists" error is reported separately: the runner swallows that error and rolls the file back, so
// nothing changes, but the file is not repeatable as written.
//
// Needs: a PostgreSQL server where it may create and drop databases, given as MIGRATION_PROOF_PG_URL, e.g.
//   MIGRATION_PROOF_PG_URL=postgres://postgres:postgres@localhost:5432/postgres
// It only touches the database "migproof_<time>" that it creates, and never reads DATABASE_URL.
//
// Run:  npm run verify:migration-rerun      (exit code 0 = all 30 passed, 1 = a file failed or changed something)

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { runMigrationsForTenant } from "../server/migrationRunner";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATIONS = path.join(ROOT, "migrations");
const ADMIN_URL = process.env.MIGRATION_PROOF_PG_URL;
if (!ADMIN_URL) {
  console.error("Set MIGRATION_PROOF_PG_URL to a PostgreSQL server where this script may create and drop a scratch database,\nfor example: MIGRATION_PROOF_PG_URL=postgres://postgres:postgres@localhost:5432/postgres");
  process.exit(2);
}

// My files: everything in the folder that origin/crew_dev does not have. The list is taken from git so that it
// cannot drift from the real renumbering; set OWN_MIGRATIONS=a.sql,b.sql to override (no git needed).
function ownFiles(): string[] {
  if (process.env.OWN_MIGRATIONS) return process.env.OWN_MIGRATIONS.split(",").map((s) => s.trim()).filter(Boolean);
  const git = (...a: string[]) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" });
  // Top-level files only (migrations/master/ is a separate chain).
  const top = (out: string) => out.split("\n").map((s) => s.trim()).filter((s) => /^migrations\/\d{4}_[^/]+\.sql$/.test(s)).map((s) => path.basename(s));
  const theirs = new Set(top(git("ls-tree", "--name-only", process.env.BASE_REF ?? "origin/crew_dev", "migrations/")));
  const mine = top(git("ls-files", "migrations/"));
  return mine.filter((f) => !theirs.has(f)).sort();
}

const results: Array<{ file: string; outcome: "ok" | "already-exists" | "error"; detail?: string }> = [];
let failed = false;

function url(db: string): string {
  const u = new URL(ADMIN_URL!);
  u.pathname = `/${db}`;
  return u.toString();
}

async function fingerprint(c: pg.Client) {
  const tables = (await c.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations' ORDER BY 1`)).rows.map((r) => r.tablename as string);
  const rows = new Map<string, { n: number; h: string }>();
  for (const t of tables) {
    // Row hash without timestamp columns (triggers legitimately move updated_at), ordered so it does not depend on row order.
    const r = await c.query(
      `SELECT count(*)::int AS n,
              coalesce(md5(string_agg(j, '|' ORDER BY j)), '') AS h
         FROM (SELECT (to_jsonb(zz_row) - 'updated_at' - 'created_at' - 'applied_at')::text AS j FROM "${t}" zz_row) s`,
    );
    rows.set(t, r.rows[0]);
  }
  const structure = await c.query(`
    SELECT md5(string_agg(s, E'\\n' ORDER BY s)) AS h, count(*)::int AS n FROM (
      SELECT 'col ' || table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable || ' ' || coalesce(column_default, '') AS s
        FROM information_schema.columns WHERE table_schema = 'public' AND table_name <> 'schema_migrations'
      UNION ALL SELECT 'idx ' || indexdef FROM pg_indexes WHERE schemaname = 'public'
      UNION ALL SELECT 'con ' || conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid)
        FROM pg_constraint WHERE connamespace = 'public'::regnamespace
      UNION ALL SELECT 'trg ' || pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal
      UNION ALL SELECT 'fn ' || pg_get_functiondef(p.oid) FROM pg_proc p WHERE pronamespace = 'public'::regnamespace AND prokind = 'f'
    ) q`);
  return { rows, structure: structure.rows[0] as { h: string; n: number } };
}

async function main() {
  const files = ownFiles();
  if (files.length === 0) throw new Error("No own migration files found (is origin/crew_dev fetched?).");
  const dbName = `migproof_${Date.now()}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${dbName}"`);
  const c = new pg.Client({ connectionString: url(dbName) });
  try {
    console.log(`Scratch database ${dbName}; ${files.length} own files: ${files[0]} ... ${files[files.length - 1]}`);
    console.log("1. Applying the whole migrations folder to an empty database ...");
    await runMigrationsForTenant(url(dbName), "migproof");
    await c.connect();
    const applied = (await c.query(`SELECT count(*)::int AS n FROM schema_migrations`)).rows[0].n;
    console.log(`   ${applied} migrations recorded.`);

    console.log("2. Fingerprint before ...");
    const before = await fingerprint(c);

    console.log("3. Running each own file a second time ...");
    for (const f of files) {
      const sql = readFileSync(path.join(MIGRATIONS, f), "utf8");
      try {
        await c.query("BEGIN");
        await c.query("SELECT set_config('sail.permission_upgrade', 'true', true)");
        await c.query(sql);
        await c.query("COMMIT");
        results.push({ file: f, outcome: "ok" });
      } catch (err: any) {
        await c.query("ROLLBACK").catch(() => undefined);
        if (["42P07", "42710", "42P16", "42723"].includes(err?.code)) results.push({ file: f, outcome: "already-exists", detail: `${err.code} ${err.message}` });
        else results.push({ file: f, outcome: "error", detail: `${err?.code ?? ""} ${err?.message ?? err}` });
      }
    }

    console.log("4. Fingerprint after, compared ...");
    const after = await fingerprint(c);
    const changed: string[] = [];
    for (const [t, b] of before.rows) {
      const a = after.rows.get(t);
      if (!a) changed.push(`${t}: table gone`);
      else if (a.n !== b.n) changed.push(`${t}: rows ${b.n} -> ${a.n}`);
      else if (a.h !== b.h) changed.push(`${t}: row contents changed (${b.n} rows)`);
    }
    for (const t of after.rows.keys()) if (!before.rows.has(t)) changed.push(`${t}: new table`);
    if (before.structure.h !== after.structure.h) changed.push(`structure changed (${before.structure.n} -> ${after.structure.n} items)`);

    console.log("");
    for (const r of results) console.log(`${r.outcome === "ok" ? "PASS" : r.outcome === "already-exists" ? "WARN" : "FAIL"}  ${r.file}${r.detail ? `  [${r.detail.slice(0, 160)}]` : ""}`);
    const errors = results.filter((r) => r.outcome === "error").length;
    const warns = results.filter((r) => r.outcome === "already-exists").length;
    console.log("");
    console.log(`Second run: ${results.length - errors - warns} passed, ${warns} 'already exists' (rolled back by the runner), ${errors} failed.`);
    if (changed.length === 0) console.log("Nothing changed in any table, index, constraint, trigger or function.");
    else { console.log("CHANGED by the second run:"); for (const x of changed) console.log(`  - ${x}`); }
    // Control: the comparison must be able to fail. Add one table and one row on purpose and expect both to be seen.
    await c.query(`CREATE TABLE zz_migproof_control (x int)`);
    await c.query(`INSERT INTO zz_migproof_control VALUES (1)`);
    const control = await fingerprint(c);
    const seesTable = control.rows.has("zz_migproof_control") && !after.rows.has("zz_migproof_control");
    const seesStructure = control.structure.h !== after.structure.h;
    console.log(`Control (a deliberate new table and row): ${seesTable && seesStructure ? "seen by the comparison, as it must be" : "NOT SEEN: the comparison is blind"}`);
    failed = errors > 0 || warns > 0 || changed.length > 0 || !(seesTable && seesStructure);
  } finally {
    await c.end().catch(() => undefined);
    await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${dbName}' AND pid <> pg_backend_pid()`).catch(() => undefined);
    await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`).catch((e) => console.error(`Could not drop ${dbName}: ${e.message}`));
    await admin.end().catch(() => undefined);
  }
}

main().then(() => process.exit(failed ? 1 : 0), (err) => { console.error(err); process.exit(1); });
