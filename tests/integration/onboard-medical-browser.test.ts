// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, expect as browserExpect, type Browser } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
const shipRole = randomUUID(),officeRole = randomUUID(),shipUser = randomUUID(),officeUser = randomUUID();
const vessel = randomUUID(),crew = randomUUID(),assignment = randomUUID();
const officeVisit = randomUUID();
const shipName = `TEST ONLY Medical Master ${shipRole.slice(0, 8)}`;
const officeName = `TEST ONLY Medical Office ${officeRole.slice(0, 8)}`;
let shipId: number,officeId: number,browser: Browser;
const api = () => process.env.TEST_API_URL!;
beforeAll(async () => {
  if (process.env.TEST_DATABASE_VERIFIED !== "true") throw new Error("Isolated database required.");
  await pool.query(`INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Ship'),($3,$4,'Office')`,
    [shipRole,shipName,officeRole,officeName]);
  const vesselId = (await pool.query(`INSERT INTO master_vessels(vessel_uuid,vessel,is_active)
    VALUES($1,$2,true) RETURNING id`, [vessel,`TEST ONLY Medical ${vessel.slice(0, 8)}`])).rows[0].id;
  shipId = (await pool.query(`INSERT INTO master_users(user_uuid,fullname,user_type,designation,role,vessel_ids)
    VALUES($1,'TEST ONLY Onboard Recorder','Ship','Master',$2,$3) RETURNING id`, [shipUser,shipName,String(vesselId)])).rows[0].id;
  officeId = (await pool.query(`INSERT INTO master_users(user_uuid,fullname,user_type,designation,role)
    VALUES($1,'TEST ONLY Office Reader','Office','Medical Manager',$2) RETURNING id`, [officeUser,officeName])).rows[0].id;
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,$1,muid,true,true,true,true FROM adm_menumaster_ac
    WHERE name IN ('Vessel','Vessel Database','Onboard Medical') AND is_active AND NOT is_deleted`, [shipRole]);
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,$1,muid,true,false,false,false FROM adm_menumaster_ac
    WHERE name IN ('Crew Pool','Crew Database','CP Dashboard','CP Medical','Vessel','Vessel Database','Onboard Medical')
      AND is_active AND NOT is_deleted`, [officeRole]);
  await pool.query(`INSERT INTO crew_members_v2(crew_uuid,emp_no,first_name,family_name)
    VALUES($1,$2,'TEST ONLY','Onboard Patient')`, [crew,`OM-${crew.slice(0, 8)}`]);
  await pool.query(`INSERT INTO crew_assignments(assign_uuid,crew_uuid,vessel_uuid,is_current,assignment_type,sign_on_date)
    VALUES($1,$2,$3,true,'OnBoard','2026-01-01')`, [assignment,crew,vessel]);
  await pool.query(`INSERT INTO crew_doctor_visits(visit_uuid,crew_uuid,visit_date,reason,recording_origin,
    recorded_by_uuid,recorded_by_name,recorded_by_designation,recorded_at)
    VALUES($1,$2,'2026-01-02','TEST ONLY Office visit','office',$3,
      'TEST ONLY Office Reader','Medical Manager',now())`, [officeVisit,crew,officeUser]);
  browser = await chromium.launch({ executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    args: ["--no-sandbox", "--disable-dev-shm-usage"] });
});
afterAll(async () => {
  await browser?.close();
  await pool.query("DELETE FROM adm_crew_medical_overrides WHERE role_id IN ($1,$2)",[shipRole,officeRole]);
  await pool.query(`DELETE FROM crew_doctor_visits_attachments WHERE visit_uuid IN
    (SELECT visit_uuid FROM crew_doctor_visits WHERE crew_uuid=$1)`, [crew]);
  await pool.query("DELETE FROM crew_doctor_visits WHERE crew_uuid=$1", [crew]);
  await pool.query("DELETE FROM crew_assignments WHERE crew_uuid=$1", [crew]);
  await pool.query("DELETE FROM crew_members_v2 WHERE crew_uuid=$1", [crew]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id IN ($1,$2)", [shipRole,officeRole]);
  await pool.query("DELETE FROM master_users WHERE user_uuid IN ($1,$2)", [shipUser,officeUser]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid IN ($1,$2)", [shipRole,officeRole]);
  await pool.query("DELETE FROM master_vessels WHERE vessel_uuid=$1", [vessel]);
  await pool.end();
});
it("enforces F2 independently from F1 Clinical details in both Office screens", async () => {
  const context = await browser.newContext();
  try {
    await context.addInitScript(({officeId,officeRole,officeName}) => {
      const profile = {personaKey:"crewing-executive",masterUserId:officeId,userId:String(officeId),
        roleId:officeRole,role:officeName,userType:"Office",myVessels:[]};
      localStorage.setItem("userProfile",JSON.stringify(profile));
      localStorage.setItem("devPersona",JSON.stringify(profile));
    },{officeId,officeRole,officeName});
    await pool.query(`INSERT INTO adm_crew_medical_overrides(role_id,resource_key,action,updated_by_uuid)
      VALUES($1,'crew_database.medical.clinical','view','TEST ONLY')`,[officeRole]);
    const page = await context.newPage();
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith(`/crew/${crew}/profile`) && response.status() === 200),
      page.goto(`${api()}/crew-pool?crew=${crew}&section=F2`,{waitUntil:"domcontentloaded"}),
    ]);
    await browserExpect(page.locator('input[value="TEST ONLY Office visit"]')).toBeVisible();
    await page.goto(`${api()}/vessel?vessel=${vessel}`,{waitUntil:"domcontentloaded"});
    await page.getByTestId("tab-onboard-medical").click();
    await browserExpect(page.getByText("TEST ONLY Office visit",{exact:true})).toBeVisible();
    await pool.query(`INSERT INTO adm_crew_medical_overrides(role_id,resource_key,action,updated_by_uuid)
      VALUES($1,'crew_database.medical.doctor_visits','view','TEST ONLY')`,[officeRole]);
    await page.goto(`${api()}/vessel?vessel=${vessel}`,{waitUntil:"domcontentloaded"});
    await page.getByTestId("tab-onboard-medical").click();
    await browserExpect(page.getByTestId("onboard-medical-restricted")).toHaveText("Restricted");
    await browserExpect(page.getByText("TEST ONLY Office visit",{exact:true})).toHaveCount(0);
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith(`/crew/${crew}/profile`) && response.status() === 200),
      page.goto(`${api()}/crew-pool?crew=${crew}&section=F2`,{waitUntil:"domcontentloaded"}),
    ]);
    await browserExpect(page.getByTestId("doctor-visits-restricted")).toContainText("Restricted");
    await browserExpect(page.locator('input[value="TEST ONLY Office visit"]')).toHaveCount(0);
  } finally {
    await pool.query("DELETE FROM adm_crew_medical_overrides WHERE role_id=$1",[officeRole]);
    for (const page of context.pages()) await page.evaluate(() => {localStorage.clear();sessionStorage.clear();}).catch(() => {});
    await context.clearCookies();
    await context.close();
  }
}, 60_000);
it("uses the developer user switcher for onboard recording and shows the same verified record in Office Part F", async () => {
  const context = await browser.newContext();
  try {
    await context.addInitScript(({ officeId,officeRole,officeName }) => {
      const profile = { personaKey: "crewing-executive",masterUserId: officeId,userId: String(officeId),
        roleId: officeRole,role: officeName,userType: "Office",myVessels: [] };
      // Install the intended initial identity once; do not overwrite later switcher choices.
      if (!localStorage.getItem("devPersona")) {
        localStorage.setItem("userProfile", JSON.stringify(profile));
        localStorage.setItem("devPersona", JSON.stringify(profile));
        localStorage.setItem("devAuthToken", `${btoa(JSON.stringify({ alg: "none" }))}.${btoa(JSON.stringify({
          id: officeId,userType: "Office",domain: "test",
        }))}.fixture`);
      }
    }, { officeId,officeRole,officeName });
    const page = await context.newPage();
    // Each real person now has one entry; Ship selection names its stored vessel.
    await page.goto(`${api()}/vessel?vessel=${vessel}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId("button-dev-persona").click();
    await page.getByTestId(`button-vessel-${shipId}-${vessel}`).click();
    await page.getByTestId("tab-onboard-medical").click();
    await browserExpect(page.getByTestId(`text-visit-origin-${officeVisit}`))
      .toContainText("Recorded in office by TEST ONLY Office Reader, Medical Manager");
    await browserExpect(page.getByTestId(`button-onboard-edit-${officeVisit}`)).toHaveCount(0);
    await browserExpect(page.getByTestId(`button-onboard-delete-${officeVisit}`)).toHaveCount(0);
    await page.getByTestId("button-onboard-add-visit").click();
    await page.getByTestId("select-onboard-crew-choice").selectOption(crew);
    await page.getByTestId("input-onboard-visit-date-manual").fill("01-Feb-2026");
    await page.getByTestId("input-onboard-visit-date-manual").press("Tab");
    await page.getByPlaceholder("Port of visit").fill("TEST Port");
    await page.getByTestId("input-onboard-visit-reason").fill("TEST ONLY Browser medical visit");
    const dialog = page.getByRole("dialog");
    await dialog.locator("div.space-y-1").filter({ has: page.locator("label").filter({ hasText: /^Doctor name$/ }) }).getByRole("textbox").fill("TEST ONLY Doctor Parity");
    await dialog.locator("div.space-y-1").filter({ has: page.locator("label").filter({ hasText: /^Clinic \/ hospital$/ }) }).getByRole("textbox").fill("TEST ONLY Clinic Parity");
    await dialog.locator("div.space-y-1").filter({ has: page.locator("label").filter({ hasText: /^Diagnosis$/ }) }).getByRole("textbox").fill("TEST ONLY Diagnosis Parity");
    await dialog.locator("div.space-y-1").filter({ has: page.locator("label").filter({ hasText: /^Treatment$/ }) }).getByRole("textbox").fill("TEST ONLY Treatment Parity");
    await page.getByTestId("button-onboard-save-visit").click();
    await browserExpect(page.getByText("TEST ONLY Browser medical visit", { exact: true })).toBeVisible();
    const row = (await pool.query(`SELECT visit_uuid,recording_origin,recorded_by_uuid,recorded_by_name,
      recorded_by_designation FROM crew_doctor_visits WHERE crew_uuid=$1 AND recording_origin='onboard'
        AND NOT is_deleted`, [crew])).rows[0];
    expect(row).toMatchObject({ recording_origin: "onboard",recorded_by_uuid: shipUser,
      recorded_by_name: "TEST ONLY Onboard Recorder",recorded_by_designation: "Master" });
    await page.getByTestId(`button-onboard-edit-${row.visit_uuid}`).click();
    await page.getByTestId("input-onboard-visit-reason").fill("TEST ONLY Browser changed visit");
    await page.getByTestId("button-onboard-save-visit").click();
    await browserExpect(page.getByText("TEST ONLY Browser changed visit", { exact: true })).toBeVisible();
    await page.getByTestId(`button-onboard-attachment-${row.visit_uuid}`).click();
    const attachmentDialog = page.getByTestId("dialog-onboard-attachments");
    await browserExpect(attachmentDialog).toBeVisible();
    await attachmentDialog.getByTestId(`button-onboard-upload-${row.visit_uuid}`).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: "test-doctor-report.pdf",mimeType: "application/pdf",buffer: Buffer.from("%PDF-1.4\nTEST ONLY\n"),
    });
    await browserExpect(page.getByTestId(`visit-attachments-${row.visit_uuid}`)
      .getByRole("button", { name: "test-doctor-report.pdf",exact: true })).toBeVisible();
    await attachmentDialog.getByRole("button", { name: "Close",exact: true }).click();
    await browserExpect(page.getByTestId(`button-onboard-details-${row.visit_uuid}`)).toHaveAttribute("aria-expanded", "false");
    await browserExpect(page.getByTestId(`row-onboard-details-${row.visit_uuid}`)).toHaveCount(0);
    await page.getByTestId(`button-onboard-details-${row.visit_uuid}`).click();
    await browserExpect(page.getByTestId(`row-onboard-details-${row.visit_uuid}`)).toContainText("TEST ONLY Doctor Parity");
    await page.getByTestId("button-dev-persona").click();
    await page.getByTestId(`button-master-user-${officeId}`).click();
    await page.goto(`${api()}/vessel?vessel=${vessel}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId("tab-onboard-medical").click();
    await browserExpect(page.getByText("TEST ONLY Browser changed visit", { exact: true })).toBeVisible();
    await browserExpect(page.getByTestId("button-onboard-add-visit")).toHaveCount(0);
    await browserExpect(page.getByTestId(`button-onboard-edit-${row.visit_uuid}`)).toHaveCount(0);
    await browserExpect(page.getByTestId(`button-onboard-delete-${row.visit_uuid}`)).toHaveCount(0);
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith(`/crew/${crew}/profile`) && response.status() === 200),
      page.goto(`${api()}/crew-pool?crew=${crew}&section=F2`, { waitUntil: "domcontentloaded" }),
    ]);
    await browserExpect(page.getByText("Recorded on board by TEST ONLY Onboard Recorder, Master", { exact: false })).toBeVisible();
    const visitToggle = page.locator("tr").filter({
      has: page.locator('input[value="TEST ONLY Browser changed visit"]'),
    }).locator('[data-testid^="button-doctor-visit-details-"]');
    await browserExpect(visitToggle).toHaveAttribute("aria-expanded", "false");
    await visitToggle.click();
    for (const value of ["TEST ONLY Doctor Parity","TEST ONLY Clinic Parity","TEST ONLY Diagnosis Parity","TEST ONLY Treatment Parity"])
      await browserExpect(page.locator(`input[value="${value}"]`)).toBeVisible();
    expect((await pool.query(`SELECT visit_uuid,recorded_by_uuid FROM crew_doctor_visits
      WHERE crew_uuid=$1 AND recording_origin='onboard'`, [crew])).rows)
      .toEqual([{ visit_uuid: row.visit_uuid,recorded_by_uuid: shipUser }]);
    await page.getByTestId("button-close").click();
    await page.getByTestId("button-dev-persona").click();
    await page.getByTestId(`button-vessel-${shipId}-${vessel}`).click();
    await page.goto(`${api()}/vessel?vessel=${vessel}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId("tab-onboard-medical").click();
    await page.getByTestId(`button-onboard-delete-${row.visit_uuid}`).click();
    await page.getByTestId("button-onboard-confirm-delete").click();
    await browserExpect(page.getByText("TEST ONLY Browser changed visit", { exact: true })).toHaveCount(0);
    expect((await pool.query("SELECT is_deleted,recorded_by_uuid FROM crew_doctor_visits WHERE visit_uuid=$1",
      [row.visit_uuid])).rows[0]).toEqual({ is_deleted: true,recorded_by_uuid: shipUser });
  } finally {
    await context.clearCookies();
    for (const page of context.pages()) await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    await context.close();
  }
}, 60_000);
