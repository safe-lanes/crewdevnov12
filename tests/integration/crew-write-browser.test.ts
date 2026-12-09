// @vitest-environment node
import { beforeAll, afterAll, it, expect } from "vitest";
import { chromium, expect as browserExpect, type Browser } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
const role = randomUUID(), user = randomUUID(), crew = randomUUID(), doc = randomUUID();
const roleName = `TEST ONLY Crew write ${role.slice(0, 8)}`;
let userId: number, browser: Browser;
beforeAll(async () => {
  if (process.env.TEST_DATABASE_VERIFIED !== "true") throw Error("Isolated database required");
  await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')", [role, roleName]);
  userId = (await pool.query(`INSERT INTO master_users(user_uuid,fullname,user_type,role)
    VALUES($1,'TEST ONLY Crew Editor','Office',$2) RETURNING id`, [user, roleName])).rows[0].id;
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,menu_id,role_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,muid,$1,true,false,true,false FROM adm_menumaster_ac
    WHERE name IN ('Crew Pool','Crew Database','CP Dashboard','CP Travel ID Documents',
      'CP Training Certificates','CP Sea Service','CP Medical') AND NOT is_deleted`, [role]);
  await pool.query(`INSERT INTO crew_members_v2(crew_uuid,emp_no,first_name,family_name)
    VALUES($1,$2,'TEST ONLY','Crew Write')`, [crew, `CW-${crew.slice(0, 8)}`]);
  await pool.query(`INSERT INTO crew_documents(doc_uuid,crew_uuid,number)
    VALUES($1,$2,'CW-ORIGINAL')`, [doc, crew]);
  browser = await chromium.launch({ executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    args: ["--no-sandbox", "--disable-dev-shm-usage"] });
});
afterAll(async () => {
  await browser?.close();
  await pool.query("DELETE FROM crew_documents WHERE crew_uuid=$1", [crew]);
  await pool.query("DELETE FROM crew_members_v2 WHERE crew_uuid=$1", [crew]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1", [role]);
  await pool.query("DELETE FROM master_users WHERE user_uuid=$1", [user]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1", [role]);
  await pool.end();
});
it("keeps an Edit-only reader's existing document editable without Add/Delete controls or direct-request writes", async () => {
  const context = await browser.newContext();
  try {
    await context.addInitScript(({ userId, role, roleName }) => {
      const profile = { personaKey: "crewing-executive", masterUserId: userId, userId: String(userId), roleId: role, role: roleName, userType: "Office", myVessels: [] };
      localStorage.setItem("userProfile", JSON.stringify(profile));
      localStorage.setItem("devPersona", JSON.stringify(profile));
      localStorage.setItem("devAuthToken", `${btoa(JSON.stringify({ alg: "none" }))}.${btoa(JSON.stringify({ id: userId, userType: "Office", domain: "test" }))}.fixture`);
    }, { userId, role, roleName });
    const page = await context.newPage();
    await page.goto(`${process.env.TEST_API_URL}/crew-pool?crew=${crew}&section=C1`, { waitUntil: "domcontentloaded" });
    await browserExpect(page.locator('input[value="CW-ORIGINAL"]')).toBeVisible({ timeout: 15000 });
    await browserExpect(page.locator('input[value="CW-ORIGINAL"]')).toBeEnabled();
    await browserExpect(page.getByTestId("button-add-travel-doc")).toHaveCount(0);
    const headers = { Authorization: `Bearer ${Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url")}.${Buffer.from(JSON.stringify({ id: userId, userType: "Office", domain: "test" })).toString("base64url")}.fixture` };
    const prefix = `${process.env.TEST_API_URL}/api/v2/crew-pool/crew/${crew}/documents`;
    expect((await context.request.post(prefix, { headers, data: { number: "REFUSED" } })).status()).toBe(403);
    expect((await context.request.delete(`${prefix}/${doc}`, { headers })).status()).toBe(403);
    expect((await pool.query("SELECT number,is_deleted FROM crew_documents WHERE doc_uuid=$1", [doc])).rows)
      .toEqual([{ number: "CW-ORIGINAL", is_deleted: false }]);
  } finally {
    await context.clearCookies();
    for (const page of context.pages()) await page.evaluate(() => localStorage.clear()).catch(() => {});
    await context.close();
  }
});
