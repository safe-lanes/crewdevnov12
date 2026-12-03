/** Read-only main-preview evidence; reuses an existing signed-in developer profile. */
import { chromium, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
const root = "generated-artifacts/medical-f2";
const context = await chromium.launchPersistentContext(
  "generated-artifacts/medical-stage-two-checks/preview-profile", {
    executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
    headless:true,args:["--no-sandbox"],viewport:{width:1440,height:1100},
  });
try {
  const page = await context.newPage();
  await page.goto(`https://${process.env.REPLIT_DEV_DOMAIN}/admin`,{waitUntil:"domcontentloaded"});
  await page.getByText("Access Control",{exact:true}).first().click();
  await page.getByTestId("access-control-page").waitFor();
  const expand = async row => {
    const toggle = row.locator('[data-testid^="toggle-menu-"]').first();
    await expect(toggle).toBeEnabled();
    if (await toggle.locator(".lucide-chevron-right").count()) await toggle.click();
    await expect(toggle.locator(".lucide-chevron-down")).toBeVisible();
  };
  const row = label => page.locator('[data-testid^="permission-row-"]').filter({
    has:page.locator('[data-testid^="text-menu-name-"]').filter({hasText:new RegExp(`^${label}$`)}),
  }).first();
  const records = [];
  for (const [role,key] of [["TEST ONLY Crewing Manager","with-medical-view"],
    ["PDF Layout Review Vessel","without-medical-view"]]) {
    await page.locator('[data-testid^="role-item-"]').filter({hasText:role}).first().click();
    const pool = row("Crew Pool");
    await expand(pool);
    await expand(row("Crew Database"));
    await expand(row("F — Medical"));
    await expand(row("H — Internal comments"));
    const f1 = page.getByTestId("medical-f1-group");
    await expect(f1).toHaveText("F1 — Pre-joining medicals");
    await expect(f1.getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByTestId("medical-label-crew_database.medical.doctor_visits")).toHaveText("F2 — Doctor visits");
    await expect(row("H1 — Comments")).toBeVisible();
    await expect(row("H2 — Actions")).toBeVisible();
    await pool.locator("..").screenshot({path:`${root}/grid-${key}.png`});
    for (const label of ["Fitness & expiry","Clinical details","F2 — Doctor visits"]) {
      const info = page.getByRole("button",{name:`About ${label} permissions`,exact:true});
      await info.press("Enter");
      await expect(info).toHaveAttribute("aria-expanded","true");
      await page.getByTestId("medical-section-permissions").screenshot({
        path:`${root}/info-${key}-${label.startsWith("F2") ? "visits" : label.startsWith("Fitness") ? "fitness" : "clinical"}.png`,
      });
      await info.press("Enter");
      await info.press("Tab");
      await page.mouse.move(0,0);
    }
    records.push({role,doctorVisitsView:await page.getByTestId("medical-deny-crew_database.medical.doctor_visits-view").getAttribute("aria-checked")});
  }
  await fs.writeFile(`${root}/main-preview.json`,JSON.stringify({
    at:new Date().toISOString(),head:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),
    records,permissionSave:false,developmentWrites:0,
  },null,2));
  console.log(`PASS main-preview F1/F2 grid and three field explanations: ${root}; no Save.`);
} finally {await context.close();}
