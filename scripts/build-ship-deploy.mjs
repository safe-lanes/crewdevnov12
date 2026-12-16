// Builds the ship deploy kit: one folder (and a zip) a vessel engineer unpacks on the vessel PC.
//
//   VITE_PARENT_LOGIN_URL=http://<local sail address> npm run build:ship
//   npm run build:ship -- --login-url=http://<local sail address> [--no-zip] [--skip-build]
//
// The kit holds the production build (dist/index.js + dist/public), the SQL migrations, the fonts the PDF code reads,
// a production-only package.json and lockfile, and the setup / start / service scripts from scripts/ship-kit.
// Packages are installed on the ship (npm install --omit=dev), so nothing here is a node_modules copy.
//
// Why a script and not xcopy: the build must fail loudly on the things that would otherwise only show up on a vessel
// (no login address baked in, a dev-only package imported at start-up, a lockfile that points at a Replit-only proxy).

import { spawnSync } from "node:child_process";
import {
  cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "ship-deploy");
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

function fail(message) {
  console.error(`\nERROR: ${message}\n`);
  process.exit(1);
}

function run(command, commandArgs, env = {}) {
  const r = spawnSync(command, commandArgs, { cwd: root, stdio: "inherit", shell: true, env: { ...process.env, ...env } });
  if (r.status !== 0) fail(`"${command} ${commandArgs.join(" ")}" failed (exit ${r.status}).`);
}

// 1. The login address is baked into the client at build time (vite.config.ts authEnvGuard stops a production build without it).
const loginUrl = (option("login-url") || process.env.VITE_PARENT_LOGIN_URL || "").trim();
if (!loginUrl) {
  fail(
    "VITE_PARENT_LOGIN_URL is not set.\n" +
    "It is the address of the SAIL parent-app login that vessel browsers are sent to, and it is built into the page, so one kit holds one address.\n" +
    "Run:  set VITE_PARENT_LOGIN_URL=http://<address>   then   npm run build:ship\n" +
    "or:   npm run build:ship -- --login-url=http://<address>",
  );
}
if (!/^https?:\/\/\S+$/i.test(loginUrl)) fail(`VITE_PARENT_LOGIN_URL must start with http:// or https:// (got "${loginUrl}").`);

const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const dependencies = new Set(Object.keys(pkg.dependencies || {}));
const devDependencies = new Set(Object.keys(pkg.devDependencies || {}));

// 2. Build the client and the server bundle. NODE_ENV=production makes the client use the /crewing/ base path the server serves.
if (!flag("skip-build")) {
  console.log("[1/5] Building the application (npm run build)...");
  // VITE_AUTH_BYPASS is forced off: a developer .env often has it on, Vite would bake it into the page, and the page would
  // then send no SAIL token at all (the real login would never be used). A process variable beats .env in Vite.
  run("npm", ["run", "build"], { NODE_ENV: "production", VITE_PARENT_LOGIN_URL: loginUrl, VITE_AUTH_BYPASS: "false" });
} else {
  console.log("[1/5] Skipping the build (--skip-build): using the existing dist/.");
}
const bundle = path.join(root, "dist", "index.js");
if (!existsSync(bundle)) fail("dist/index.js was not produced.");
if (!existsSync(path.join(root, "dist", "public", "index.html"))) fail("dist/public/index.html was not produced.");

// 3. A package imported at the top of the bundle must be installed by `npm install --omit=dev`. Dynamic import() calls are
//    allowed to name dev-only packages (they only run in development).
console.log("[2/5] Checking the bundle imports only production packages...");
const bundleText = readFileSync(bundle, "utf8");
const staticImports = new Set();
for (const m of bundleText.matchAll(/^\s*(?:import|export)\s[^"'\n]*?from\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm)) {
  staticImports.add(m[1] || m[2]);
}
const builtins = new Set([...builtinModules, ...builtinModules.map((b) => `node:${b}`)]);
const packageName = (spec) => (spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]);
const devOnly = [];
const undeclared = [];
for (const spec of staticImports) {
  if (spec.startsWith(".") || spec.startsWith("/") || builtins.has(spec) || spec.startsWith("node:")) continue;
  const name = packageName(spec);
  if (dependencies.has(name)) continue;
  (devDependencies.has(name) ? devOnly : undeclared).push(name);
}
if (devOnly.length) {
  fail(
    `dist/index.js imports packages that are only devDependencies: ${[...new Set(devOnly)].join(", ")}.\n` +
    "A ship installs production packages only, so it would crash at start. Load them with a dynamic import() or move them to dependencies.",
  );
}
if (undeclared.length) {
  console.warn(`WARNING: imported but not listed in package.json dependencies (works only if another production package installs them): ${[...new Set(undeclared)].join(", ")}`);
}
if (/@replit\//.test([...staticImports].join("\n"))) fail("dist/index.js imports a @replit/* package.");

// 4. Assemble the kit folder.
console.log("[3/5] Assembling ship-deploy/ ...");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(path.join(root, "dist"), path.join(out, "dist"), { recursive: true });

// Only the migration files the runner would read (/^\d{4}_.+\.sql$/ in migrationRunner.ts). A missing folder makes the runner
// apply nothing without an error, so start.bat also refuses to start without it.
const migrationsOut = path.join(out, "migrations");
mkdirSync(migrationsOut);
const sqlFiles = readdirSync(path.join(root, "migrations")).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
for (const f of sqlFiles) cpSync(path.join(root, "migrations", f), path.join(migrationsOut, f));
const newestMigration = sqlFiles[sqlFiles.length - 1] || "";

// The PDF code reads its fonts relative to the working directory (server/assets/fonts).
cpSync(path.join(root, "server", "assets", "fonts"), path.join(out, "server", "assets", "fonts"), { recursive: true });

// Production-only package.json: no devDependencies, no dev scripts. `start` loads .env the Node 22 way, which keeps
// quotes and spaces intact (a batch-file .env parser does not).
const shipPkg = {
  name: "sail-crewing-ship",
  version: pkg.version,
  type: pkg.type,
  private: true,
  engines: { node: ">=22" },
  scripts: { start: "node --env-file=.env dist/index.js" },
  dependencies: pkg.dependencies,
  ...(pkg.overrides ? { overrides: pkg.overrides } : {}),
};
writeFileSync(path.join(out, "package.json"), JSON.stringify(shipPkg, null, 2) + "\n");

// Some lockfile entries (merged from crew_dev) point at a Replit-internal package proxy that does not resolve outside
// Replit. Point them at the public registry in the kit's copy only; the integrity hashes still have to match.
const lock = readFileSync(path.join(root, "package-lock.json"), "utf8");
const rewritten = lock.replaceAll("http://package-firewall.replit.internal/npm/", "https://registry.npmjs.org/");
if (/replit\.internal/.test(rewritten)) fail("package-lock.json still points at a replit.internal host after the rewrite.");
writeFileSync(path.join(out, "package-lock.json"), rewritten);
cpSync(path.join(root, ".npmrc"), path.join(out, ".npmrc"));

for (const f of ["setup.bat", "setup.mjs", "start.bat", "install-service.bat", "ecosystem.config.cjs", ".env.template", "README.md"]) {
  const from = path.join(root, "scripts", "ship-kit", f);
  if (!existsSync(from)) fail(`scripts/ship-kit/${f} is missing.`);
  cpSync(from, path.join(out, f));
}

const stamp = new Date().toISOString().slice(0, 10);
writeFileSync(
  path.join(out, "KIT-VERSION.txt"),
  [
    `SAIL Crewing ship kit`,
    `Built: ${new Date().toISOString()}`,
    `Newest migration in this kit: ${newestMigration}`,
    `Login address built into the page: ${loginUrl}`,
    `The office that makes this ship's provisioning file must be on this migration or older.`,
    "",
  ].join("\r\n"),
);

// 5. Zip it.
if (!flag("no-zip")) {
  console.log("[4/5] Making the zip...");
  const zipName = `ship-deploy-${newestMigration.slice(0, 4) || "x"}-${stamp}.zip`;
  const zipPath = path.join(root, zipName);
  rmSync(zipPath, { force: true });
  const z = spawnSync("tar", ["-a", "-c", "-f", zipPath, "-C", out, "."], { cwd: root, stdio: "inherit" });
  if (z.status !== 0) console.warn("WARNING: could not make the zip (tar failed). The ship-deploy/ folder is ready; zip it by hand.");
  else console.log(`      ${zipName}`);
} else {
  console.log("[4/5] Skipping the zip (--no-zip).");
}

console.log("[5/5] Done.");
console.log(`\nKit folder: ${out}`);
console.log(`Newest migration: ${newestMigration}   Login address built in: ${loginUrl}`);
console.log("Next: copy the kit to the vessel PC, run setup.bat once, then start.bat (or install-service.bat).\n");
