/**
 * Render the actual before/after Medical component, without an application
 * server or database. Outputs are ignored evidence, never product fixtures.
 */
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

const root = path.resolve("generated-artifacts/medical-grid-alignment");
await fs.mkdir(root, { recursive: true });
const baseline = "e6edbeb9f4eafba30bb5f09cfc33012a74071607";
const before = execFileSync("git", ["show", `${baseline}:client/src/modules/admin/MedicalSectionPermissionEditor.tsx`], { encoding: "utf8" });
await fs.writeFile(path.join(root, "before.tsx"), before);
const entry = `
import React, {useState} from "react";
import {createRoot} from "react-dom/client";
import {MedicalSectionPermissionEditor as Before} from "medical-before";
import {MedicalSectionPermissionEditor as After} from "${path.resolve("client/src/modules/admin/MedicalSectionPermissionEditor.tsx")}";
function Panel({Component, allowed, operational=false, label}) {
 const [denies,onChange]=useState([]);
 return <article className="overflow-hidden rounded border border-gray-200 bg-white">
   <h2 className="px-4 py-3 font-semibold">{label}</h2>
   <div className={(Component===After ? "grid grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))]" : "grid grid-cols-[minmax(160px,1fr)_repeat(5,minmax(58px,1fr))]") + " bg-sky-100 py-2 text-center text-xs"}>
    <span className="text-left pl-4">Crew Database</span><span>All</span><span>View</span><span>Create</span><span>Edit</span><span>Delete</span>
   </div>
   <Component source={{view:allowed,create:false,edit:false,delete:false}} denies={denies}
    onChange={onChange} operationalFitnessSource={operational} vesselSummarySource={operational}
    disabled={false} vesselClassifiedRole={false}/>
 </article>;
}
function App(){return <main className="p-6">
 <h1 className="text-xl font-semibold mb-2">Medical permission rows — actual component comparison</h1>
 <p className="mb-5 text-sm">Before: ${baseline.slice(0,8)}. After: working component. Browser-only props; no roles or grants changed.</p>
 {[{allowed:true,label:"CP Medical View allowed"},{allowed:false,label:"No CP Medical rights"},{allowed:false,operational:true,label:"No CP Medical; independent Vessel summary allowed"}].map((state,i)=>
 <section key={i} className="mb-6" data-scenario={i}><h2 className="mb-2 font-semibold">{state.label}</h2>
 <div className="grid grid-cols-2 gap-4">
 <Panel Component={Before} {...state} label="Before"/><Panel Component={After} {...state} label="After"/>
 </div></section>)}
 </main>}
createRoot(document.getElementById("root")).render(<App/>);`;
await fs.writeFile(path.join(root, "entry.tsx"), entry);
await build({
  stdin: { contents: entry, loader: "tsx", resolveDir: process.cwd() },
  bundle: true, outfile: path.join(root, "bundle.js"), jsx: "automatic",
  alias: { "@": path.resolve("client/src"), "@shared": path.resolve("shared") },
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "baseline-component", setup(b) {
    b.onResolve({ filter: /^medical-before$/ }, () => ({ path: "before", namespace: "baseline" }));
    b.onLoad({ filter: /.*/, namespace: "baseline" }, () => ({
      contents: before, loader: "tsx", resolveDir: path.resolve("client/src/modules/admin"),
    }));
  }}],
});
await fs.writeFile(path.join(root, "input.css"), "@tailwind base;\n@tailwind components;\n@tailwind utilities;");
execFileSync("node_modules/.bin/tailwindcss", ["-i", path.join(root, "input.css"),
  "-o", path.join(root, "style.css"), "--content",
  [path.join(root, "*.tsx"), "client/src/modules/admin/MedicalSectionPermissionEditor.tsx"].join(",")],
{ stdio: "pipe" });
const css = await fs.readFile(path.join(root, "style.css"), "utf8");
const js = await fs.readFile(path.join(root, "bundle.js"), "utf8");
const html = `<!doctype html><html><meta charset="utf-8"><title>Medical grid comparison</title><style>${css}</style><body><div id="root"></div><script>${js.replaceAll("</script", "<\\/script")}</script></body></html>`;
await fs.writeFile(path.join(root, "comparison.html"), html);
const browser = await chromium.launch({ executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(), headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1700, height: 1200 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`file://${root}/comparison.html`);
  await page.getByText("CP Medical View allowed", { exact: true }).waitFor();
  await page.screenshot({ path: path.join(root, "before-after.png"), fullPage: true });
  for (const scenario of [0, 1, 2]) {
    await page.locator(`[data-scenario="${scenario}"]`).screenshot({ path: path.join(root, `before-after-${scenario}.png`) });
  }
  // Exercise actual control state; keep evidence rendering separate from grants.
  const after = page.locator('[data-scenario="0"] article').nth(1);
  const control = after.getByTestId("medical-deny-crew_database.medical.clinical-view");
  if (await control.getAttribute("aria-checked") !== "true") throw Error("Inherited View is not ticked");
  await control.click();
  if (await control.getAttribute("aria-checked") !== "false") throw Error("Untick did not deny");
  await control.click();
  if (await control.getAttribute("aria-checked") !== "true") throw Error("Retick did not restore inheritance");
  const info = after.getByRole("button", { name: "About Fitness & expiry permissions" });
  await info.click();
  if (!await after.getByRole("tooltip").filter({ hasText: "vessel crew-list expiry" }).isVisible()) throw Error("Information did not open");
  await page.screenshot({ path: path.join(root, "information-open.png"), fullPage: true });
  if (errors.length) throw Error(errors.join("\n"));
  await fs.writeFile(path.join(root, "render-result.json"), JSON.stringify({
    at: new Date().toISOString(), baseline, developmentWrites: 0,
    source: "Actual old and new React components, identical browser-only input props",
    states: ["CP View allowed", "No CP rights", "Operational source without CP"],
    browserErrors: errors, toggles: "untick and retick passed",
  }, null, 2));
  console.log(`PASS Medical grid browser comparison: ${root}/before-after.png; untick/retick passed; no database access.`);
} finally { await browser.close(); }
