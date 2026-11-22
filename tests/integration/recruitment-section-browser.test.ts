// @vitest-environment node
import { beforeAll, afterAll, it, expect } from "vitest";
import { chromium, expect as browserExpect, type Browser, type Page, type BrowserContext } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { Pool } from "pg";
import { cleanupRecruitmentTestHistory } from "../helpers/recruitment-history-cleanup";
import { screeningParents, screeningChildren } from "../../shared/recruitment-screening-access.mjs";
import { fileStorageService } from "../../server/v2/shared/fileStorageService";

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const role = randomUUID(), actor = randomUUID(), candidates = [randomUUID(), randomUUID()];
const roleName = `TEST ONLY section browser ${role.slice(0, 8)}`;
const out = "generated-artifacts/recruitment-section-browser";
const inFlight = new Set<Promise<unknown>>();
const navigating = new Set<BrowserContext>(), transportErrors: string[] = [];
async function drain() { while (inFlight.size) await Promise.allSettled([...inFlight]); }
async function closeContext(context: BrowserContext) {
  await drain();
  navigating.add(context);
  await context.close();
  await drain();
}
let browser: Browser, userId: number;
beforeAll(async () => {
  await fs.mkdir(out, { recursive: true });
  await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')", [role, roleName]);
  userId = (await pool.query(`INSERT INTO master_users(user_uuid,fullname,user_type,role,designation)
    VALUES($1,'TEST ONLY Section Author','Office',$2,'Crew Executive') RETURNING id`, [actor, roleName])).rows[0].id;
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,menu_id,role_id,canview,canedit)
    SELECT gen_random_uuid()::text,muid,$1,true,true FROM adm_menumaster_ac
    WHERE name IN('Recruitment','In Progress','Recruited','Waitlist','Rejected') AND NOT is_deleted`, [role]);
  for (const candidate of candidates) await pool.query(`INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,family_name,status)
    VALUES($1,'TEST ONLY','Section browser','In Progress')`, [candidate]);
  browser = await chromium.launch({ executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    args: ["--no-sandbox", "--disable-dev-shm-usage"] });
});
afterAll(async () => {
  await drain(); await browser?.close(); await drain();
  const paths: string[] = [];
  for (const child of screeningChildren.filter(c => c.table.endsWith("_attachments"))) {
    const parent = screeningParents[child.section - 1], key = `b${child.section}_uuid`;
    paths.push(...(await pool.query(`SELECT file_path FROM ${child.table} WHERE ${key} IN
      (SELECT ${key} FROM ${parent} WHERE rec_can_uuid=ANY($1::text[]))`, [candidates])).rows.map(r => r.file_path).filter(Boolean));
  }
  await cleanupRecruitmentTestHistory(pool, candidates);
  for (const child of screeningChildren) {
    const parent = screeningParents[child.section - 1], key = `b${child.section}_uuid`;
    await pool.query(`DELETE FROM ${child.table} WHERE ${key} IN(SELECT ${key} FROM ${parent} WHERE rec_can_uuid=ANY($1::text[]))`, [candidates]);
  }
  for (const table of screeningParents) await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=ANY($1::text[])`, [candidates]);
  await pool.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=ANY($1::text[])", [candidates]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1", [role]);
  await pool.query("DELETE FROM master_users WHERE id=$1", [userId]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1", [role]);
  for (const path of paths) if (!path.startsWith("data:")) await fileStorageService.deleteAttachment(path);
  await pool.end();
  expect(transportErrors).toEqual([]);
});
async function open(candidate: string) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const auth = `${encode({ alg: "none" })}.${encode({ id: userId, userType: "Office", domain: "test" })}.fixture`;
  await context.addInitScript(({ userId, role, roleName, auth }) => {
    const profile = { personaKey: "crewing-executive", masterUserId: userId, userId: String(userId),
      roleId: role, role: roleName, userType: "Office", myVessels: [] };
    localStorage.setItem("userProfile", JSON.stringify(profile));
    localStorage.setItem("devPersona", JSON.stringify(profile));
    localStorage.setItem("devAuthToken", auth);
  }, { userId, role, roleName, auth });
  await context.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const pending = (async () => {
      try {
        const response = await route.fetch({ url: `${process.env.TEST_API_URL}${url.pathname}${url.search}` });
        await route.fulfill({ response });
      } catch (error) {
        const expectedReadAbort = navigating.has(context) && ["GET", "HEAD"].includes(route.request().method())
          && /ECONNRESET|closed|aborted|cancel/i.test(String(error));
        if (!expectedReadAbort) transportErrors.push(`${route.request().method()} ${url.pathname}: ${String(error).split("\n")[0]}`);
        await route.abort().catch(() => {});
      }
    })();
    inFlight.add(pending);
    try { await pending; } finally { inFlight.delete(pending); }
  });
  const page = await context.newPage(), writes: string[] = [];
  page.setDefaultTimeout(5000);
  page.on("request", r => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/v2/recruitment/") && !["GET", "HEAD"].includes(r.method())) writes.push(`${r.method()} ${u.pathname}`);
  });
  await page.goto(`https://${process.env.REPLIT_DEV_DOMAIN}/recruitment/${candidate}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("button-step-B").click();
  await browserExpect(page.getByTestId("button-b1-submit")).toBeVisible();
  return { context, page, writes };
}
async function fingerprint(candidate: string, except: number) {
  const result: Record<string, unknown> = {};
  for (let n = 1; n <= 8; n++) if (n !== except) {
    const parent = screeningParents[n - 1], key = `b${n}_uuid`;
    result[parent] = (await pool.query(`SELECT to_jsonb(t) row FROM ${parent} t WHERE rec_can_uuid=$1 ORDER BY id`, [candidate])).rows;
    for (const child of screeningChildren.filter(c => c.section === n)) result[child.table] =
      (await pool.query(`SELECT to_jsonb(t) row FROM ${child.table} t WHERE ${key} IN
        (SELECT ${key} FROM ${parent} WHERE rec_can_uuid=$1) ORDER BY id`, [candidate])).rows;
  }
  for (const table of ["recruitment_candidates_v2", "cand_approvals", "cand_suitability", "cand_recruitment_decision"])
    result[table] = (await pool.query(`SELECT to_jsonb(t) row FROM ${table} t WHERE rec_can_uuid=$1 ORDER BY id`, [candidate])).rows;
  return result;
}
async function dismissNotifications(page: Page) {
  const close = page.locator('[data-state="open"] [toast-close]');
  while (await close.count()) await close.first().click();
}
it("B1 Submit preserves dirty B3 and invalid B6/B7; Save Draft independently saves only valid dirty sections", async () => {
  const candidate = candidates[0], { context, page, writes } = await open(candidate);
  try {
    console.info("Section browser: local invalid sections");
    await page.locator("#b3-completed-yes").click();
    await page.locator("#b6-completed-yes").click();
    await page.getByTestId("button-add-b7-training").click();
    await page.getByTestId("input-b7-training-comments-0").fill("Missing course deliberately");
    console.info("Section browser: comment");
    await page.getByTestId("button-b1-age-comment").click();
    await page.getByPlaceholder("Comment: Add your observations here...").fill("Frozen browser comment");
    await page.locator("#b1-age-yes").click();
    console.info("Section browser: attachment");
    await page.getByTestId("button-b1-attachments").click();
    const dialog = page.getByRole("dialog", { name: "Manage Attachments" });
    await dialog.locator("input[type=file]").setInputFiles({
      name: "TEST-ONLY-proof.png", mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/b9sAAAAASUVORK5CYII=", "base64"),
    });
    await browserExpect(dialog.getByText("TEST-ONLY-proof.png")).toBeVisible();
    await dialog.getByTestId("button-close-attachment-dialog").click();
    await browserExpect(dialog).toHaveCount(0);
    await dismissNotifications(page);
    console.info("Section browser: isolated submit");
    const before = await fingerprint(candidate, 1);
    writes.length = 0;
    await page.getByTestId("button-b1-submit").click();
    await browserExpect(page.getByTestId("submission-line").first()).toContainText("TEST ONLY Section Author");
    expect(writes).toEqual([`PUT /api/v2/recruitment/candidates/${candidate}/screening/b1/aggregate`]);
    expect(await fingerprint(candidate, 1)).toEqual(before);
    await browserExpect(page.locator("#b3-completed-yes")).toBeChecked();
    await browserExpect(page.locator("#b6-completed-yes")).toBeChecked();
    await browserExpect(page.getByTestId("input-b7-training-comments-0")).toHaveValue("Missing course deliberately");
    const snapshot = (await pool.query(`SELECT snapshot FROM recruitment_screening_submissions WHERE candidate_uuid=$1`, [candidate])).rows[0].snapshot;
    expect(snapshot.answers.ageMeetsCriteria).toBe("yes");
    expect(snapshot.comments[0].commentText).toBe("Frozen browser comment");
    expect(snapshot.attachments[0].fileName).toBe("TEST-ONLY-proof.png");
    await page.getByTestId("button-b1-submit").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/isolated-submit.jpg` });
    await dismissNotifications(page);
    writes.length = 0;
    console.info("Section browser: partial draft");
    await page.getByTestId("button-save-draft").click();
    await browserExpect(page.getByText("Some sections were not saved", { exact: true }).first()).toBeVisible();
    expect(writes).toEqual([`PUT /api/v2/recruitment/candidates/${candidate}/screening/b3/aggregate`]);
    await browserExpect(page.getByTestId("text-b6-interviewer-error-0")).toBeVisible();
    expect((await pool.query("SELECT count(*)::int count FROM screening_b6_interviews WHERE rec_can_uuid=$1", [candidate])).rows[0].count).toBe(0);
    expect((await pool.query("SELECT count(*)::int count FROM screening_b7_training WHERE rec_can_uuid=$1", [candidate])).rows[0].count).toBe(0);
    await page.screenshot({ path: `${out}/partial-draft-save.jpg` });
  } finally { await closeContext(context); }
});
it("all eight Submit controls write only their own section; edits, resubmission and keyboard history preserve frozen content", async () => {
  const candidate = candidates[1], { context, page, writes } = await open(candidate);
  try {
    for (let n = 1; n <= 8; n++) {
      writes.length = 0;
      const response = page.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith(`/screening/b${n}/aggregate`));
      await page.getByTestId(`button-b${n}-submit`).click();
      expect((await response).status()).toBe(200);
      await browserExpect(page.getByTestId(`button-b${n}-submit`)).toBeEnabled();
      expect(writes).toEqual([`PUT /api/v2/recruitment/candidates/${candidate}/screening/b${n}/aggregate`]);
      await dismissNotifications(page);
    }
    expect((await pool.query("SELECT count(*)::int count FROM recruitment_screening_submissions WHERE candidate_uuid=$1", [candidate])).rows[0].count).toBe(8);
    await page.locator("#b1-age-yes").click();
    await browserExpect(page.getByTestId("b1-changed-since-submission")).toBeVisible();
    await page.getByTestId("button-save-draft").click();
    await browserExpect(page.getByText("Draft saved", { exact: true }).first()).toBeVisible();
    await drain(); navigating.add(context);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByTestId("button-step-B").click();
    await browserExpect(page.getByTestId("b1-changed-since-submission")).toBeVisible();
    navigating.delete(context);
    await page.getByTestId("b1-changed-since-submission").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/persisted-change.jpg` });
    await page.getByTestId("button-b1-submit").click();
    await browserExpect(page.getByTestId("b1-changed-since-submission")).toHaveCount(0);
    await dismissNotifications(page);
    const history = page.getByTestId("button-b1-history");
    await history.focus(); await browserExpect(history).toBeFocused();
    await page.screenshot({ path: `${out}/history-keyboard-focus.jpg` });
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Submission history · B1" });
    await dialog.getByRole("button", { name: /^Submission 1 / }).click();
    await browserExpect(dialog.getByRole("heading", { name: "Recorded answers" })).toBeVisible();
    expect(await dialog.getByText("Not recorded", { exact: true }).count()).toBeGreaterThan(0);
    await page.screenshot({ path: `${out}/frozen-history.jpg` });
    await page.keyboard.press("Escape");
    await browserExpect(history).toBeFocused();
  } finally { await closeContext(context); }
});
