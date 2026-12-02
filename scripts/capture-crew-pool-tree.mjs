/**
 * Read-only main-preview tree evidence. Uses the existing developer-selected
 * administrator in a local browser profile. Never saves permissions.
 */
import { chromium, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const phase = process.argv[2];
if (!["before", "after"].includes(phase)) throw Error("Pass before or after");
const root = path.resolve("generated-artifacts/crew-pool-grid-hierarchy");
await fs.mkdir(root, { recursive: true });
const context = await chromium.launchPersistentContext(
  "generated-artifacts/medical-stage-two-checks/preview-profile",
  { executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    headless: true, args: ["--no-sandbox"], viewport: { width: 1440, height: 1100 } },
);
try {
  const page = await context.newPage();
  await page.goto(`https://${process.env.REPLIT_DEV_DOMAIN}/admin`, { waitUntil: "domcontentloaded" });
  await page.getByText("Access Control", { exact: true }).first().click();
  await page.getByTestId("access-control-page").waitFor();
  const records = [];
  for (const [role, key] of [["TEST ONLY Crewing Manager", "medical-view"], ["PDF Layout Review Vessel", "no-medical-view"]]) {
    await page.locator('[data-testid^="role-item-"]').filter({ hasText: role }).first().click();
    const pool = page.locator('[data-testid^="permission-row-"]').filter({
      has: page.locator('[data-testid^="text-menu-name-"]').filter({ hasText: /^Crew Pool$/ }),
    }).first();
    const expand = async (row) => {
      const toggle = row.locator('[data-testid^="toggle-menu-"]').first();
      // Every requested menu is mandatory. A role switch temporarily removes
      // the tree while grants load; count() here would silently skip it.
      await expect(toggle).toBeEnabled();
      if (await toggle.locator(".lucide-chevron-right").count()) await toggle.click();
      await expect(toggle.locator(".lucide-chevron-down")).toBeVisible();
    };
    await expand(pool);
    const database = page.locator('[data-testid^="permission-row-"]').filter({
      has: page.locator('[data-testid^="text-menu-name-"]').filter({ hasText: /^Crew Database$/ }),
    }).first();
    await expand(database);
    if (phase === "after") {
      const medical = page.locator('[data-testid^="permission-row-"]').filter({
        has: page.getByText("F — Medical", { exact: true }),
      }).first();
      await expand(medical);
      const internal = page.locator('[data-testid^="permission-row-"]').filter({
        has: page.getByText("H — Internal comments", { exact: true }),
      }).first();
      await expand(internal);
    }
    try {
      await page.getByTestId("medical-permission-row-crew_database.medical.clinical").waitFor();
    } catch (error) {
      await fs.writeFile(path.join(root, `${phase}-${key}-capture-diagnostic.html`), await page.content());
      throw error;
    }
    const subtree = pool.locator("..");
    await subtree.screenshot({ path: path.join(root, `${phase}-${key}.png`) });
    await fs.writeFile(path.join(root, `${phase}-${key}.html`), await subtree.evaluate(node => node.outerHTML));
    records.push({ role, key, clinicalView: await page.getByTestId("medical-deny-crew_database.medical.clinical-view").getAttribute("aria-checked") });
  }
  await fs.writeFile(path.join(root, `${phase}-result.json`), JSON.stringify({
    at: new Date().toISOString(), head: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    records, permissionSave: false, developmentWrites: 0,
  }, null, 2));
  if (phase === "after") {
    const comparison = await context.newPage();
    await comparison.setViewportSize({ width: 2400, height: 1200 });
    for (const { key, role } of records) {
      const before = (await fs.readFile(path.join(root, `before-${key}.png`))).toString("base64");
      const after = (await fs.readFile(path.join(root, `after-${key}.png`))).toString("base64");
      await comparison.setContent(`<html><style>body{font:20px Arial;margin:20px;background:#f5f7fa}h1{font-size:24px}main{display:grid;grid-template-columns:1fr 1fr;gap:20px}article{background:white;border:1px solid #ccd5df}h2{font-size:20px;padding:0 16px}img{width:100%;display:block}</style><h1>${role} — Crew Pool tree</h1><main><article><h2>Before</h2><img src="data:image/png;base64,${before}"></article><article><h2>After</h2><img src="data:image/png;base64,${after}"></article></main></html>`);
      await comparison.locator("img").evaluateAll(async images => Promise.all(images.map(image => image.decode())));
      await comparison.screenshot({ path: path.join(root, `comparison-${key}.png`), fullPage: true });
    }
    await comparison.close();
  }
  console.log(`PASS ${phase} main-preview Crew Pool tree evidence: ${root}; no Save.`);
} finally { await context.close(); }
