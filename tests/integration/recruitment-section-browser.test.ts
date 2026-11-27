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
import { screeningQuestionnaires } from "../../shared/recruitment-screening-questions";

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const role = randomUUID(), actor = randomUUID(), secondActor = randomUUID(), viewerActor = randomUUID();
const candidates = Array.from({ length: 11 }, () => randomUUID());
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
async function cleanupC1(candidate: string) {
  const cleanup=await pool.connect();
  try {
    await cleanup.query("BEGIN");
    await cleanup.query("ALTER TABLE recruitment_c1_decision_history DISABLE TRIGGER recruitment_c1_immutable_rows");
    await cleanup.query("ALTER TABLE cand_approvals DISABLE TRIGGER recruitment_c1_identity_guard");
    await cleanup.query("ALTER TABLE cand_approvals DISABLE TRIGGER recruitment_c1_require_history");
    await cleanup.query("DELETE FROM recruitment_c1_decision_history WHERE candidate_uuid=$1",[candidate]);
    await cleanup.query("DELETE FROM cand_approvals WHERE rec_can_uuid=$1",[candidate]);
    await cleanup.query("SET CONSTRAINTS recruitment_c1_require_history IMMEDIATE");
    await cleanup.query("ALTER TABLE cand_approvals ENABLE TRIGGER recruitment_c1_require_history");
    await cleanup.query("ALTER TABLE cand_approvals ENABLE TRIGGER recruitment_c1_identity_guard");
    await cleanup.query("ALTER TABLE recruitment_c1_decision_history ENABLE TRIGGER recruitment_c1_immutable_rows");
    await cleanup.query("COMMIT");
  } catch(error) {await cleanup.query("ROLLBACK");throw error;}
  finally {cleanup.release();}
}
let browser: Browser, userId: number, viewerUserId: number;
beforeAll(async () => {
  await fs.mkdir(out, { recursive: true });
  await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')", [role, roleName]);
  userId = (await pool.query(`INSERT INTO master_users(user_uuid,fullname,user_type,role,designation)
    VALUES($1,'TEST ONLY Section Author','Office',$2,'Crew Executive') RETURNING id`, [actor, roleName])).rows[0].id;
  await pool.query(`INSERT INTO master_users(user_uuid,fullname,user_type,role,designation)
    VALUES($1,'TEST ONLY Second Interviewer','Office',$2,'Marine Superintendent')`, [secondActor, roleName]);
  viewerUserId = (await pool.query(`INSERT INTO master_users(user_uuid,fullname,user_type,role,designation)
    VALUES($1,'TEST ONLY C1 Reader','Office',$2,'Crewing Manager') RETURNING id`, [viewerActor, roleName])).rows[0].id;
  await pool.query(`UPDATE master_users SET display_name=fullname||', '||designation,firstname=fullname,lastname=''
    WHERE user_uuid=ANY($1::text[])`, [[actor, secondActor, viewerActor]]);
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,menu_id,role_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,muid,$1,true,true,true,true FROM adm_menumaster_ac
    WHERE name IN('Recruitment','In Progress','Recruited','Waitlist','Rejected') AND NOT is_deleted`, [role]);
  for (const candidate of candidates) await pool.query(`INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,family_name,status)
    VALUES($1,'TEST ONLY','Section browser','In Progress')`, [candidate]);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const auth = `${encode({ alg: "none" })}.${encode({ id: userId, userType: "Office" })}.fixture`;
  for (const candidate of candidates.slice(2, 4)) {
    await pool.query(`INSERT INTO ${screeningParents[1]}(b2_uuid,rec_can_uuid) VALUES($1,$2)`, [randomUUID(), candidate]);
    const image = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM1kAAAAASUVORK5CYII=";
    const response = await fetch(`${process.env.TEST_API_URL}/api/v2/recruitment/candidates/${candidate}/screening/b1/aggregate`, {
      method: "PUT", headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
      body: JSON.stringify({ answers: {}, attachments: [{ clientKey: "workflow-image", values: { fileName: "TEST-ONLY-workflow.png",
        fileType: "image/png", fileSize: String(Buffer.from(image, "base64").length), fileData: `data:image/png;base64,${image}` } }] }),
    });
    expect(response.status).toBe(200);
  }
  for (const candidate of candidates.slice(4, 7)) {
    const parent = randomUUID();
    await pool.query("INSERT INTO screening_b6_interviews(b6_uuid,rec_can_uuid,interview_completed) VALUES($1,$2,'yes')", [parent, candidate]);
    for (const [sort, uuid] of [actor, secondActor].entries())
      await pool.query(`INSERT INTO screening_b6_interview_items(int_uuid,b6_uuid,interviewer_uuid,sort_order)
        VALUES($1,$2,$3,$4)`, [randomUUID(), parent, uuid, sort]);
  }
  const trainingParent = randomUUID();
  await pool.query("INSERT INTO screening_b7_training(b7_uuid,rec_can_uuid) VALUES($1,$2)", [trainingParent, candidates[7]]);
  await pool.query(`INSERT INTO screening_b7_training_items(train_item_uuid,b7_uuid,training,identified_by_uuid,source)
    VALUES($1,$2,'TEST ONLY course',$3,'manual')`, [randomUUID(), trainingParent, actor]);
  const values: Record<number, Record<string, unknown>> = {
    1: { age_meets_criteria: "no", rank_meets_criteria: "yes", certificates_valid: "na" },
    2: { references_completed: "no", employer_feedback: "yes" }, 3: { checks_completed: "no", results: "na" },
    4: { certificates_authenticated: "yes", results: "no" }, 5: { tests_completed: "yes" },
    6: { interview_completed: "yes" }, 7: {}, 8: { shortlisted: "yes", selected_approver_uuids: [actor] },
  };
  const rows: Record<number, Record<string, unknown>> = {
    2: { name_designation: "TEST ONLY reference", contact_info: "TEST ONLY contact" },
    3: { authority: "TEST ONLY authority" }, 4: { certificate: "TEST ONLY document", authority: "TEST ONLY issuer" },
    5: { subject: "English", score: "80", result: "Pass" },
    6: { interviewer_uuid: actor, status: "completed", result: "recommended" },
    7: { training: "TEST ONLY course", identified_by_uuid: actor, source: "manual" },
  };
  for (let n = 1; n <= 8; n++) {
    const parent = randomUUID(), columns = Object.keys(values[n]);
    await pool.query(`INSERT INTO ${screeningParents[n - 1]}(b${n}_uuid,rec_can_uuid${columns.length ? "," + columns.join(",") : ""})
      VALUES($1,$2${columns.map((_, i) => `,$${i + 3}`).join("")})`, [parent, candidates[1], ...Object.values(values[n])]);
    if (rows[n]) {
      const child = screeningChildren.find(c => c.section === n && !c.table.endsWith("_comments") && !c.table.endsWith("_attachments"))!;
      const keys = Object.keys(rows[n]);
      await pool.query(`INSERT INTO ${child.table}(${child.key},b${n}_uuid,${keys.join(",")})
        VALUES($1,$2,${keys.map((_, i) => `$${i + 3}`).join(",")})`, [randomUUID(), parent, ...Object.values(rows[n])]);
    }
  }
  browser = await chromium.launch({ executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  // Frontend compilation/readiness is fixture setup, not a section action.
  // Use the existing hook budget; no retries or test timeout changes.
  const started=Date.now(),prepared=await open(candidates[0],8,true);
  await closeContext(prepared.context);
  console.info(`Recruitment fixture frontend ready in ${Date.now()-started}ms`);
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
  for (const table of ["cand_approvals", "cand_suitability", "cand_recruitment_decision"])
    await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=ANY($1::text[])`, [candidates]);
  await pool.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=ANY($1::text[])", [candidates]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1", [role]);
  await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);
  await pool.query("DELETE FROM master_users WHERE user_uuid=ANY($1::text[])", [[actor, secondActor, viewerActor]]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1", [role]);
  for (const path of paths) if (!path.startsWith("data:")) await fileStorageService.deleteAttachment(path);
  await pool.end();
  expect(transportErrors).toEqual([]);
});
async function open(candidate: string,expectedSections=8,prepareOnly=false,sessionUserId=userId,sessionRoleName=roleName,sessionRoleId=role) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const auth = `${encode({ alg: "none" })}.${encode({ id: sessionUserId, userType: "Office", domain: "test" })}.fixture`;
  await context.addInitScript(({ userId, role, roleName, auth }) => {
    // An explicit person switch must survive the reload it deliberately causes.
    if (localStorage.getItem("devPersona")) return;
    const profile = { personaKey: "crewing-executive", masterUserId: userId, userId: String(userId),
      roleId: role, role: roleName, userType: "Office", myVessels: [] };
    localStorage.setItem("userProfile", JSON.stringify(profile));
    localStorage.setItem("devPersona", JSON.stringify(profile));
    localStorage.setItem("devAuthToken", auth);
  }, { userId: sessionUserId, role: sessionRoleId, roleName: sessionRoleName, auth });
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
  page.on("pageerror", error => transportErrors.push(`Browser rendering error: ${error.message}`));
  page.on("request", r => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/v2/recruitment/") && !["GET", "HEAD"].includes(r.method())) writes.push(`${r.method()} ${u.pathname}`);
  });
  const sectionReads = new Set<string>();
  const startupResponses:string[]=[];
  page.on("response", response => {
    const path = new URL(response.url()).pathname;
    if(path.startsWith("/api/"))startupResponses.push(`${response.status()} ${path}`);
    if (response.status() === 200 && path.startsWith(`/api/v2/recruitment/candidates/${candidate}/screening/`)
      && /\/b[1-8]\/aggregate$/.test(path)) sectionReads.add(path);
  });
  if(prepareOnly){
    await page.goto(`${process.env.TEST_API_URL}/recruitment`,{waitUntil:"domcontentloaded"});
    await page.getByTestId("text-row-count").waitFor({state:"visible"});
    return {context,page,writes};
  }
  page.setDefaultTimeout(5000);
  // Enter through the actual list control. Cold deep links have a separate
  // pre-existing permissions/list-loading race in RecruitmentModule_v2;
  // section tests must not depend on that unrelated route effect.
  try{await Promise.all([
    page.goto(`${process.env.TEST_API_URL}/recruitment`, { waitUntil: "domcontentloaded", timeout: 15000 }),
    page.getByTestId(`button-edit-${candidate}`).waitFor({state:"visible",timeout:15000}),
  ]);
  await page.getByTestId(`button-edit-${candidate}`).click();
  await page.getByTestId("button-step-B").waitFor({state:"visible",timeout:15000});
  }catch(error){
    await page.screenshot({path:`${out}/startup-failure.jpg`}).catch(()=>{});
    console.error("Recruitment startup screen:",(await page.locator("body").innerText().catch(()=>"unavailable")).slice(0,1800));
    console.error("Recruitment startup responses:",startupResponses);
    await closeContext(context);throw error;
  }
  await page.getByTestId("button-step-B").click();
  await browserExpect.poll(() => sectionReads.size).toBe(expectedSections);
  await browserExpect(page.getByTestId("button-b1-submit")).toBeVisible();
  return { context, page, writes };
}
it("exports fresh particulars, omits revoked Part A despite cached content, and keeps B/C readable",async()=>{
  const encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString("base64url");
  const token=`${encode({alg:"none"})}.${encode({id:userId,userType:"Office"})}.fixture`;
  const assigned=await fetch(`${process.env.TEST_API_URL}/api/v2/recruitment/candidates/${candidates[0]}/approvals`,{
    method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},
    body:JSON.stringify({approverUuid:actor}),
  });
  expect(assigned.status).toBe(201);
  const candidate=candidates[0],country=randomUUID(),visa=randomUUID(),{context,page}=await open(candidate);
  const exportText=async(label:string)=>{
    await dismissNotifications(page);
    const [download]=await Promise.all([page.waitForEvent("download"),page.getByTestId("button-export").click()]);
    const path=`${out}/part-a-${label}.pdf`;
    await download.saveAs(path);
    return execFileSync("pdftotext",[path,"-"],{encoding:"utf8"});
  };
  try{
    // Change storage after hydration: the PDF must fetch fresh data, not reuse
    // the old browser-held candidate/profile.
    await pool.query("UPDATE recruitment_candidates_v2 SET first_name='TEST ONLY FreshPartASecret' WHERE rec_can_uuid=$1",[candidate]);
    await pool.query("INSERT INTO master_countries(country_uuid,country_name) VALUES($1,'TEST ONLY FreshVisaCountryLabel')",[country]);
    await pool.query("INSERT INTO cand_visas(visa_uuid,rec_can_uuid,country_uuid,visa_type) VALUES($1,$2,$3,'Work')",[visa,candidate,country]);
    const allowed=await exportText("allowed");
    expect(allowed).toContain("FreshPartASecret");expect(allowed).toContain("FreshVisaCountryLabel");
    expect(allowed).not.toContain(country);
    await pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,decision,updated_by_uuid)
      VALUES($1,'recruitment.part_a','view','deny',$2)`,[role,actor]);
    const denied=await exportText("denied");
    expect(denied).not.toContain("FreshPartASecret");
    expect(denied).not.toContain("FreshVisaCountryLabel");
    expect(denied).not.toContain("Seafarers' Particulars");expect(denied).toContain("B1");
    await drain();navigating.add(context);
    try{await page.reload();await drain();}finally{navigating.delete(context);}
    await browserExpect(page.getByText("You do not have permission to view Part A — Seafarer’s Particulars.")).toBeVisible();
    await browserExpect(page.getByRole("heading",{name:"Recruitment Application - Candidate — Part A restricted",exact:true})).toBeVisible();
    await page.screenshot({path:`${out}/part-a-denied.jpg`,quality:85});
    await page.getByTestId("button-step-B").click();
    await browserExpect(page.getByTestId("button-b1-submit")).toBeVisible();
    await page.getByTestId("button-step-C").click();
    await browserExpect(page.locator("#c1-approvals-heading")).toBeVisible();
    const own=page.locator('section[aria-labelledby="c1-approvals-heading"]').getByRole("row").filter({hasText:"TEST ONLY Section Author"});
    await own.getByRole("button",{name:"Yes",exact:true}).click();
    await browserExpect(own.getByLabel("Review status")).toHaveCount(0);
    await own.getByLabel("Comment",{exact:true}).fill("TEST ONLY Part A denied decision");
    await own.getByRole("button",{name:"Submit",exact:true}).click();
    await browserExpect(own.getByText("Decided",{exact:true})).toBeVisible();
    await own.getByRole("button",{name:"Decision history",exact:true}).click();
    await browserExpect(page.getByText("TEST ONLY Part A denied decision",{exact:true}).last()).toBeVisible();
    await page.screenshot({path:`${out}/part-a-denied-c1-decision.jpg`,quality:85});
  }finally{
    await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1 AND resource_key='recruitment.part_a'",[role]);
    await pool.query("UPDATE recruitment_candidates_v2 SET first_name='TEST ONLY' WHERE rec_can_uuid=$1",[candidate]);
    await closeContext(context);
    await pool.query("DELETE FROM cand_visas WHERE visa_uuid=$1",[visa]);
    await pool.query("DELETE FROM master_countries WHERE country_uuid=$1",[country]);
    await cleanupC1(candidate);
  }
});
it.each(["TEST ONLY historical text", "same verified UUID"])("replaces a pending legacy C1 assignment (%s) through the isolated test backend UI", async (kind) => {
  // This test-only historical seed never touches the development database.
  // Restore the insert guard in the same transaction, before the browser starts.
  const candidate = candidates[8], legacyUuid = randomUUID();
  const legacyApprover = kind === "same verified UUID" ? actor : "TEST ONLY historical text";
  const legacyLabel = kind === "same verified UUID" ? `Unverified identity · ${actor}` : legacyApprover;
  const seed = await pool.connect();
  try {
    await seed.query("BEGIN");
    await seed.query("ALTER TABLE cand_approvals DISABLE TRIGGER recruitment_c1_identity_guard");
    await seed.query("INSERT INTO cand_approvals(approval_uuid,rec_can_uuid,approver_uuid) VALUES($1,$2,$3)", [legacyUuid,candidate,legacyApprover]);
    await seed.query("SET CONSTRAINTS recruitment_c1_require_history IMMEDIATE");
    await seed.query("ALTER TABLE cand_approvals ENABLE TRIGGER recruitment_c1_identity_guard");
    await seed.query("COMMIT");
  } catch (error) { await seed.query("ROLLBACK"); throw error; }
  finally { seed.release(); }
  const {context,page} = await open(candidate);
  const capture = async (name: string) => page.screenshot({path:`${out}/${name}.jpg`,quality:85});
  try {
    await page.getByTestId("button-step-C").click();
    await browserExpect(page.getByText(legacyLabel,{exact:true})).toBeVisible();
    await browserExpect(page.getByRole("button",{name:"Recorded before approvers were verified by sign-in"})).toBeVisible();
    await capture("c1-legacy-before");
    await page.getByRole("button",{name:"Approver actions"}).click();
    await page.getByRole("menuitem",{name:"Replace legacy assignment"}).click();
    const dialog=page.getByRole("dialog",{name:"Replace legacy assignment"});
    await dialog.getByLabel("Approver").selectOption(actor);
    await dialog.getByLabel("Reason for replacement").fill("TEST ONLY verified replacement");
    await capture("c1-verified-replacement-with-reason");
    await dialog.getByRole("button",{name:"Confirm assignment"}).click();
    await browserExpect(dialog).toHaveCount(0);
    await browserExpect(page.getByText("Replacement reason: TEST ONLY verified replacement",{exact:true})).toBeVisible();
    await browserExpect(page.getByText(legacyLabel,{exact:true})).toBeVisible();
    const replacement=(await pool.query("SELECT * FROM cand_approvals WHERE rec_can_uuid=$1 AND replaces_approval_uuid=$2",[candidate,legacyUuid])).rows[0];
    expect(replacement.approver_uuid).toBe(actor);
    expect(replacement.decision_sequence).toBe(0);
    await capture("c1-replacement-pending");
    await page.getByRole("button",{name:"Yes",exact:true}).click();
    await page.getByRole("button",{name:"Submit",exact:true}).click();
    await browserExpect(page.getByText("Decided",{exact:true})).toBeVisible();
    await browserExpect(page.getByText(legacyLabel,{exact:true})).toBeVisible();
    expect((await pool.query("SELECT approver_uuid FROM cand_approvals WHERE approval_uuid=$1",[legacyUuid])).rows[0].approver_uuid).toBe(legacyApprover);
    expect((await pool.query("SELECT count(*)::int n FROM recruitment_c1_decision_history WHERE approval_uuid=$1",[replacement.approval_uuid])).rows[0].n).toBe(1);
    await capture("c1-replacement-decided-legacy-retained");
  } finally {
    await closeContext(context);
    const cleanup=await pool.connect();
    try {
      await cleanup.query("BEGIN");
      await cleanup.query("ALTER TABLE recruitment_c1_decision_history DISABLE TRIGGER recruitment_c1_immutable_rows");
      await cleanup.query("ALTER TABLE cand_approvals DISABLE TRIGGER recruitment_c1_identity_guard");
      await cleanup.query("ALTER TABLE cand_approvals DISABLE TRIGGER recruitment_c1_require_history");
      await cleanup.query("DELETE FROM recruitment_c1_decision_history WHERE candidate_uuid=$1",[candidate]);
      await cleanup.query("DELETE FROM cand_approvals WHERE rec_can_uuid=$1",[candidate]);
      await cleanup.query("SET CONSTRAINTS recruitment_c1_require_history IMMEDIATE");
      await cleanup.query("ALTER TABLE cand_approvals ENABLE TRIGGER recruitment_c1_require_history");
      await cleanup.query("ALTER TABLE cand_approvals ENABLE TRIGGER recruitment_c1_identity_guard");
      await cleanup.query("ALTER TABLE recruitment_c1_decision_history ENABLE TRIGGER recruitment_c1_immutable_rows");
      await cleanup.query("COMMIT");
    } catch(error) {await cleanup.query("ROLLBACK");throw error;}
    finally {cleanup.release();}
  }
});

it("switches to a specific master person and records their real UUID and frozen facts", async () => {
  const selectedId = (await pool.query("SELECT id FROM master_users WHERE user_uuid=$1", [secondActor])).rows[0].id;
  const candidate = candidates[9];
  const { context, page } = await open(candidate, 8, true);
  try {
    await page.getByTestId("button-dev-persona").click();
    const menu = page.getByTestId("dropdown-dev-persona");
    await menu.locator("summary").filter({ hasText: roleName }).click();
    await browserExpect(menu.getByTestId(`button-master-user-${userId}`)).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({ path: `${out}/developer-persona-users.jpg` });
    await menu.getByTestId(`button-master-user-${selectedId}`).click();
    await browserExpect(page.getByTestId("button-dev-persona")).toHaveAttribute("aria-expanded", "false");
    await page.getByTestId("button-dev-persona").click();
    await page.getByTestId("dropdown-dev-persona").locator("summary").filter({ hasText: roleName }).click();
    await browserExpect(page.getByTestId(`button-master-user-${selectedId}`)).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    // User Name belongs to the header's account popup, not the persona menu.
    await page.getByTestId("button-user-profile").click();
    await browserExpect(page.getByTestId("text-user-name")).toHaveText("TEST ONLY Second Interviewer · Marine Superintendent");
    await page.screenshot({ path: `${out}/developer-persona-header.jpg` });
    await page.getByTestId("button-user-profile").click();
    await page.getByTestId(`button-edit-${candidate}`).click();
    await page.getByTestId("button-step-B").click();
    await page.getByTestId("button-b1-age-comment").click();
    await page.getByPlaceholder("Comment: Add your observations here...").fill("TEST ONLY explicitly selected person");
    await page.locator("#b1-age-yes").click();
    const saved = page.waitForResponse(response => response.url().endsWith(`/candidates/${candidate}/screening/b1/aggregate`)
      && response.request().method() === "PUT");
    await page.getByTestId("button-b1-submit").click();
    const response = await saved;
    expect(response.status(), await response.text()).toBe(200);
    await browserExpect(page.getByTestId("submission-line").first()).toContainText("TEST ONLY Second Interviewer");
    const snapshot = (await pool.query(`SELECT snapshot FROM recruitment_screening_submissions
      WHERE candidate_uuid=$1 AND section_number=1 ORDER BY sequence DESC LIMIT 1`, [candidate])).rows[0].snapshot;
    expect(snapshot.comments.find((comment: { commentText: string }) => comment.commentText === "TEST ONLY explicitly selected person"))
      .toMatchObject({ authorUuid: secondActor, authorName: "TEST ONLY Second Interviewer", authorDesignation: "Marine Superintendent" });
  } finally { await closeContext(context); }
});
it("submits all C1 decisions and confirms withdrawal as the developer-selected assigned approver without rewriting legacy rows", async () => {
  const candidate=candidates[10],legacyUuid=randomUUID();
  const selectedId=(await pool.query("SELECT id FROM master_users WHERE user_uuid=$1",[secondActor])).rows[0].id;
  const encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString("base64url");
  const token=`${encode({alg:"none"})}.${encode({id:userId,userType:"Office"})}.fixture`;
  const assignment=await fetch(`${process.env.TEST_API_URL}/api/v2/recruitment/candidates/${candidate}/approvals`,{
    method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},
    body:JSON.stringify({approverUuid:secondActor}),
  });
  expect(assignment.status).toBe(201);
  const assigned=await assignment.json() as {id:number;approvalUuid:string};
  // Historical data is created only by this identity-guarded isolated setup.
  // Restore the insert guard before starting any browser request.
  const seed=await pool.connect();
  try{
    await seed.query("BEGIN");
    await seed.query("ALTER TABLE cand_approvals DISABLE TRIGGER recruitment_c1_identity_guard");
    await seed.query("ALTER TABLE cand_approvals DISABLE TRIGGER recruitment_c1_initial_decision_guard");
    await seed.query("ALTER TABLE cand_approvals DISABLE TRIGGER recruitment_c1_require_history");
    await seed.query(`INSERT INTO cand_approvals(approval_uuid,rec_can_uuid,approver_uuid,approval_result,status,comments)
      VALUES($1,$2,'TEST ONLY retained legacy reviewer','No','Review Pending','TEST ONLY original legacy reason')`,
      [legacyUuid,candidate]);
    await seed.query("SET CONSTRAINTS recruitment_c1_require_history IMMEDIATE");
    await seed.query("ALTER TABLE cand_approvals ENABLE TRIGGER recruitment_c1_require_history");
    await seed.query("ALTER TABLE cand_approvals ENABLE TRIGGER recruitment_c1_initial_decision_guard");
    await seed.query("ALTER TABLE cand_approvals ENABLE TRIGGER recruitment_c1_identity_guard");
    await seed.query("COMMIT");
  }catch(error){await seed.query("ROLLBACK");throw error;}finally{seed.release();}
  const legacyBefore=(await pool.query("SELECT * FROM cand_approvals WHERE approval_uuid=$1",[legacyUuid])).rows[0];
  const {context,page}=await open(candidate,8,true);
  try{
    await page.getByTestId("button-dev-persona").click();
    const menu=page.getByTestId("dropdown-dev-persona");
    await menu.locator("summary").filter({hasText:roleName}).click();
    await menu.getByTestId(`button-master-user-${selectedId}`).click();
    await browserExpect(page.getByTestId("button-dev-persona")).toHaveAttribute("aria-expanded","false");
    await page.getByTestId(`button-edit-${candidate}`).click();
    await page.getByTestId("button-step-C").click();
    const c1=page.locator('section[aria-labelledby="c1-approvals-heading"]');
    const own=c1.getByRole("row").filter({hasText:"TEST ONLY Second Interviewer"});
    const legacy=c1.getByRole("row").filter({hasText:"TEST ONLY retained legacy reviewer"});
    await browserExpect(own.getByRole("button",{name:"Submit",exact:true})).toBeVisible();
    await browserExpect(own.getByLabel("Review status")).toHaveCount(0);
    await browserExpect(own.getByText("Awaiting decision",{exact:true})).toHaveCount(1);
    await browserExpect(own.getByRole("cell").nth(1)).toContainText("Awaiting decision");
    await browserExpect(own.getByRole("cell").nth(2).getByText("—",{exact:true})).toBeVisible();
    await browserExpect(legacy.getByRole("cell").nth(3)).toHaveText("Review Pending");
    await browserExpect(legacy.getByRole("button",{name:"Submit",exact:true})).toHaveCount(0);
    await browserExpect(legacy.getByRole("button",{name:"Recorded before approvers were verified by sign-in"})).toBeVisible();
    await page.screenshot({path:`${out}/c1-simple-pending-and-legacy.jpg`,quality:85});
    let sequence=0;
    for(const result of ["Yes","Yes, Conditional","No"]){
      await own.getByRole("button",{name:result,exact:true}).click();
      await own.getByLabel("Comment",{exact:true}).fill("");
      if(result!=="Yes"){
        const refused=page.waitForResponse(r=>r.url().endsWith(`/approvals/${assigned.id}/decision`)&&r.request().method()==="PATCH");
        await own.getByRole("button",{name:"Submit",exact:true}).click();
        expect((await refused).status()).toBe(400);
        await browserExpect(c1.getByRole("alert")).toHaveText(result==="No"?"Please state the reason.":"Please state the condition");
        expect((await pool.query("SELECT decision_sequence FROM cand_approvals WHERE id=$1",[assigned.id])).rows[0].decision_sequence).toBe(sequence);
        await own.getByLabel("Comment",{exact:true}).fill(result==="No"?"TEST ONLY refusal reason":"TEST ONLY approval condition");
      }
      const accepted=page.waitForResponse(r=>r.url().endsWith(`/approvals/${assigned.id}/decision`)&&r.request().method()==="PATCH");
      await own.getByRole("button",{name:"Submit",exact:true}).click();
      expect((await accepted).status()).toBe(200);
      sequence++;
      await browserExpect(own.getByRole("cell").nth(2).locator("p.font-medium")).toHaveText(result);
      await browserExpect(own.getByRole("cell").nth(3).getByText("Review Completed",{exact:true})).toBeVisible();
      await browserExpect(c1.getByRole("alert")).toHaveCount(0);
      expect((await pool.query("SELECT approval_result,status,decision_by_uuid,decision_sequence FROM cand_approvals WHERE id=$1",[assigned.id])).rows[0])
        .toEqual({approval_result:result,status:"Review Completed",decision_by_uuid:secondActor,decision_sequence:sequence});
      await page.screenshot({path:`${out}/c1-simple-submitted-${sequence}.jpg`,quality:85});
    }
    await own.getByRole("button",{name:"Withdraw decision",exact:true}).click();
    const dialog=page.getByRole("alertdialog");
    await browserExpect(dialog).toContainText("“No”");
    await browserExpect(dialog).toContainText("TEST ONLY Second Interviewer");
    await page.screenshot({path:`${out}/c1-simple-withdraw-confirmation.jpg`,quality:85});
    await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
    expect((await pool.query("SELECT decision_sequence FROM cand_approvals WHERE id=$1",[assigned.id])).rows[0].decision_sequence).toBe(3);
    await own.getByRole("button",{name:"Withdraw decision",exact:true}).click();
    const withdrawn=page.waitForResponse(r=>r.url().endsWith(`/approvals/${assigned.id}/decision`)&&r.request().method()==="PATCH");
    await dialog.getByRole("button",{name:"Withdraw decision",exact:true}).click();
    expect((await withdrawn).status()).toBe(200);
    await browserExpect(own.getByRole("cell").nth(3).getByText("Review Pending",{exact:true})).toBeVisible();
    await browserExpect(own.getByText("Awaiting decision",{exact:true})).toHaveCount(1);
    await browserExpect(own.getByRole("cell").nth(2).getByText("—",{exact:true})).toBeVisible();
    await browserExpect(own.getByRole("button",{name:"Approver actions"})).toHaveCount(0);
    await own.getByRole("button",{name:"Decision history",exact:true}).click();
    await browserExpect(c1.getByText(/Recorded:.*Review Pending/)).toBeVisible();
    const history=(await pool.query("SELECT * FROM recruitment_c1_decision_history WHERE approval_uuid=$1 ORDER BY sequence_number",[assigned.approvalUuid])).rows;
    expect(history).toHaveLength(4);
    expect(history.every(r=>r.actor_uuid===secondActor&&r.actor_name==="TEST ONLY Second Interviewer"&&r.actor_designation==="Marine Superintendent")).toBe(true);
    expect(history.map(r=>r.new_decision.approvalResult)).toEqual(["Yes","Yes, Conditional","No",null]);
    expect(history[3].previous_decision).toEqual(history[2].new_decision);
    expect(history[3].new_decision.status).toBe("Review Pending");
    expect((await pool.query("SELECT * FROM cand_approvals WHERE approval_uuid=$1",[legacyUuid])).rows[0]).toEqual(legacyBefore);
    expect((await pool.query("SELECT count(*)::int AS n FROM recruitment_c1_decision_history WHERE approval_uuid=$1",[legacyUuid])).rows[0].n).toBe(0);
    await page.screenshot({path:`${out}/c1-simple-withdrawn-history-and-legacy.jpg`,quality:85});
  }finally{await closeContext(context);await cleanupC1(candidate);}
});
it("shows compact C1 decisions to assignees and readers, with pending administration in the row menu", async () => {
  const candidate=candidates[8];
  const encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString("base64url");
  const token=`${encode({alg:"none"})}.${encode({id:userId,userType:"Office"})}.fixture`;
  try {
  for(const approverUuid of [actor,secondActor]){
    const response=await fetch(`${process.env.TEST_API_URL}/api/v2/recruitment/candidates/${candidate}/approvals`,{
      method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},
      body:JSON.stringify({approverUuid}),
    });
    expect(response.status).toBe(201);
  }
  const first=await open(candidate);
  try {
    await first.page.getByTestId("button-step-C").click();
    const c1=first.page.locator('section[aria-labelledby="c1-approvals-heading"]');
    await browserExpect(c1.getByText("2 approvers · 0 decided.")).toBeVisible();
    const own=c1.getByRole("row").filter({hasText:"TEST ONLY Section Author"});
    const other=c1.getByRole("row").filter({hasText:"TEST ONLY Second Interviewer"});
    await browserExpect(own.getByRole("button",{name:"Submit",exact:true})).toBeVisible();
    await browserExpect(other.getByRole("button",{name:"Submit",exact:true})).toHaveCount(0);
    const pending=other.getByRole("button",{name:/^Awaiting decision/});
    await browserExpect(other.getByRole("cell").nth(1)).toContainText("Awaiting decision");
    await browserExpect(other.getByRole("cell").nth(2)).toHaveText("—");
    await browserExpect(other.getByText("Awaiting decision",{exact:true})).toHaveCount(1);
    await pending.click();
    await browserExpect(first.page.getByRole("tooltip")).toContainText("Only TEST ONLY Second Interviewer can record this decision.");
    await first.page.keyboard.press("Escape");
    await first.page.screenshot({path:`${out}/c1-assignee-before.jpg`,quality:85});
    await own.getByRole("button",{name:"Yes, Conditional",exact:true}).click();
    await browserExpect(own.getByLabel("Review status")).toHaveCount(0);
    await own.getByLabel("Comment",{exact:true}).fill("TEST ONLY decision comment");
    await own.getByRole("button",{name:"Submit",exact:true}).click();
    await browserExpect(c1.getByText("2 approvers · 1 decided.")).toBeVisible();
    await browserExpect(own.getByText("Decided",{exact:true})).toBeVisible();
    await browserExpect(own.getByRole("button",{name:"Approver actions"})).toHaveCount(0);
    await first.page.screenshot({path:`${out}/c1-assignee-after.jpg`,quality:85});
    await other.getByRole("button",{name:"Approver actions"}).click();
    await browserExpect(first.page.getByRole("menuitem",{name:"Reassign",exact:true})).toBeVisible();
    await browserExpect(first.page.getByRole("menuitem",{name:"Remove pending approver"})).toBeVisible();
    await first.page.screenshot({path:`${out}/c1-administrator-menu.jpg`,quality:85});
  } finally {await closeContext(first.context);}
  const reader=await open(candidate,8,false,viewerUserId);
  try {
    await reader.page.getByTestId("button-step-C").click();
    const c1=reader.page.locator('section[aria-labelledby="c1-approvals-heading"]');
    const other=c1.getByRole("row").filter({hasText:"TEST ONLY Section Author"});
    await browserExpect(other.getByText("Yes, Conditional",{exact:true})).toBeVisible();
    await browserExpect(other.getByRole("button",{name:"Submit",exact:true})).toHaveCount(0);
    await browserExpect(c1.getByRole("button",{name:"Submit",exact:true})).toHaveCount(0);
    await browserExpect(c1.getByRole("button",{name:/^Awaiting decision/})).toBeVisible();
    await reader.page.screenshot({path:`${out}/c1-reader-decided-and-own-pending.jpg`,quality:85});
    await other.getByRole("button",{name:"Decision history",exact:true}).click();
    await browserExpect(c1.getByText(/Recorded:.*Yes, Conditional/)).toBeVisible();
  } finally {
    await closeContext(reader.context);
  }
  } finally { await cleanupC1(candidate); }
});
it("offers empty C1 primary actions and only the named administrator's fallback link",async()=>{
  const candidate=candidates[8];
  const ordinary=await open(candidates[1]);
  try{
    await ordinary.page.getByTestId("button-step-C").click();
    const c1=ordinary.page.locator('section[aria-labelledby="c1-approvals-heading"]');
    await browserExpect(c1.getByText("No approver assignments")).toBeVisible();
    await browserExpect(c1.getByRole("button",{name:"Add approver",exact:true})).toBeVisible();
    await browserExpect(c1.getByRole("button",{name:"Add approvers from B8 (1)",exact:true})).toBeVisible();
    await browserExpect(c1.getByRole("button",{name:"Record a decision without an approver"})).toHaveCount(0);
    await ordinary.page.screenshot({path:`${out}/c1-non-admin-empty.jpg`,quality:85});
    await c1.getByRole("button",{name:"Add approvers from B8 (1)",exact:true}).click();
    const preview=ordinary.page.getByRole("alertdialog");
    await browserExpect(preview.getByRole("heading",{name:"Add approvers from B8?"})).toBeVisible();
    await browserExpect(preview.getByText("TEST ONLY Section Author",{exact:true})).toBeVisible();
    await ordinary.page.screenshot({path:`${out}/c1-b8-preview.jpg`,quality:85});
    await preview.getByRole("button",{name:"Cancel",exact:true}).click();
    expect(ordinary.writes).toEqual([]);
  }finally{await closeContext(ordinary.context);}
  // Use the isolated synthetic master role if present; never rename a role or
  // change its existing grants. Only missing, temporary fixture grants are added.
  const adminRoles=(await pool.query("SELECT ruid FROM adm_rolemaster_ac WHERE lower(trim(assigned_role))='sail admin' AND NOT is_deleted AND is_active")).rows;
  expect(adminRoles.length).toBeLessThanOrEqual(1);
  const adminRole=adminRoles[0]?.ruid || randomUUID(),adminActor=randomUUID();
  if(!adminRoles.length)await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,'Sail Admin','Office')",[adminRole]);
  const grantIds=(await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,menu_id,role_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,m.muid,$1::text,true,true,true,true FROM adm_menumaster_ac m
    WHERE m.name IN('Recruitment','In Progress','Recruited','Waitlist','Rejected') AND NOT m.is_deleted
    AND NOT EXISTS(SELECT 1 FROM adm_roleaccess_ac a WHERE a.menu_id=m.muid AND a.role_id=$1::text AND NOT a.is_deleted)
    RETURNING rauid`,[adminRole])).rows.map(r=>r.rauid);
  const adminId=(await pool.query(`INSERT INTO master_users(user_uuid,fullname,user_type,role,designation)
    VALUES($1,'TEST ONLY C1 Administrator','Office','Sail Admin','Crewing Manager') RETURNING id`,[adminActor])).rows[0].id;
  let context:BrowserContext|undefined;
  try{
    const admin=await open(candidate,8,false,adminId,"Sail Admin",adminRole);context=admin.context;
    await admin.page.getByTestId("button-step-C").click();
    const c1=admin.page.locator('section[aria-labelledby="c1-approvals-heading"]');
    await browserExpect(c1.getByRole("button",{name:"Record a decision without an approver"})).toBeVisible();
    await browserExpect(c1.getByLabel("Approval result")).toHaveCount(0);
    await admin.page.screenshot({path:`${out}/c1-sail-admin-empty.jpg`,quality:85});
    await c1.getByRole("button",{name:"Record a decision without an approver"}).click();
    await browserExpect(admin.page.getByRole("dialog",{name:"Record a decision without an approver"})).toBeVisible();
    await admin.page.screenshot({path:`${out}/c1-sail-admin-fallback-dialog.jpg`,quality:85});
    await admin.page.getByRole("button",{name:"Cancel",exact:true}).click();
    expect(admin.writes).toEqual([]);
  }finally{
    if(context)await closeContext(context);
    await pool.query("DELETE FROM master_users WHERE user_uuid=$1",[adminActor]);
    await pool.query("DELETE FROM adm_roleaccess_ac WHERE rauid=ANY($1::text[])",[grantIds]);
    if(!adminRoles.length)await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1",[adminRole]);
  }
});
it("treats a real-shaped existing C3 decision as Edit, skips unchanged saves and does not replay status on assignment-only changes", async () => {
  const candidate=candidates[8],decisionUuid=randomUUID(),groupUuid=randomUUID(),groupRow=randomUUID();
  await pool.query(`INSERT INTO cand_recruitment_decision(decision_uuid,rec_can_uuid,recruitment_status,recruitment_date,submitted_by_uuid,submitted_date)
    VALUES($1,$2,'Waitlist','2026-11-01',$3,'2026-11-01')`,[decisionUuid,candidate,actor]);
  await pool.query(`INSERT INTO cand_assigned_groups(cag_uuid,decision_uuid,group_uuid) VALUES($1,$2,$3)`,[groupRow,decisionUuid,groupUuid]);
  await pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,updated_by_uuid)
    VALUES($1,'recruitment.part_c.c3','create',$2)`,[role,actor]);
  let context:BrowserContext|undefined;
  try {
    const opened=await open(candidate);context=opened.context;const {page,writes}=opened;
    const transfers:string[]=[];
    page.on("request",request=>{
      if(request.url().includes("/api/v2/crew-pool/transfer/recruitment") && request.method()==="POST")
        transfers.push(request.url());
    });
    await page.getByTestId("button-step-C").click();
    const response=await fetch(`${process.env.TEST_API_URL}/api/v2/recruitment/candidates/${candidate}/decision`,{
      headers:{Authorization:`Bearer ${Buffer.from(JSON.stringify({alg:"none"})).toString("base64url")}.${Buffer.from(JSON.stringify({id:userId,userType:"Office"})).toString("base64url")}.fixture`},
    });
    expect((await response.json()).decisionUuid).toBe(decisionUuid);
    await browserExpect(page.getByTestId("button-save-approval")).toBeDisabled();
    expect(writes).toEqual([]);
    await page.locator('input[name="recruitment-status"][value="Rejected"]').check();
    await page.getByTestId("select-c2-vessel-type").click();
    const vesselOption = page.getByRole("option").first();
    const vesselName = (await vesselOption.innerText()).trim();
    await vesselOption.click();
    const beforeHeader = writes.length;
    await page.getByRole("button",{name:"Save Draft",exact:true}).click();
    await browserExpect(page.getByText("Part C was not saved",{exact:true})).toBeVisible();
    await browserExpect(page.locator('input[name="recruitment-status"][value="Rejected"]')).toBeChecked();
    expect(writes).toHaveLength(beforeHeader);
    await browserExpect(page.getByTestId(`button-remove-c2-vessel-${vesselName}`)).toBeVisible();
    await page.screenshot({path:`${out}/part-c-header-explicit-not-saved.jpg`});
    // Simulate a fresh server value arriving while C3 has unsaved local edits.
    // Saving C2 invalidates both queries; C3 must not be rehydrated over them.
    await pool.query("UPDATE cand_recruitment_decision SET recruitment_date='2026-11-02' WHERE decision_uuid=$1",[decisionUuid]);
    await page.getByTestId("button-save-c2").click();
    await browserExpect(page.getByText("C2 saved",{exact:true})).toBeVisible();
    await drain();
    await browserExpect(page.locator('input[name="recruitment-status"][value="Rejected"]')).toBeChecked();
    await page.screenshot({path:`${out}/part-c-c2-saved-c3-preserved.jpg`});
    await page.getByTestId(`button-remove-c2-vessel-${vesselName}`).click();
    await browserExpect(page.getByTestId("button-save-approval")).toBeEnabled();
    await page.getByTestId("button-save-approval").click();
    await browserExpect(page.getByText("C3 saved",{exact:true})).toBeVisible();
    await drain();
    await browserExpect(page.getByTestId(`button-remove-c2-vessel-${vesselName}`)).toHaveCount(0);
    await browserExpect(page.getByTestId("button-save-c2")).toBeEnabled();
    expect((await pool.query("SELECT recruitment_status FROM cand_recruitment_decision WHERE decision_uuid=$1",[decisionUuid])).rows[0].recruitment_status).toBe("Rejected");
    expect(transfers).toHaveLength(0);
    const statusWrites=writes.filter(path=>/PATCH .*\/candidates\/[^/]+$/.test(path)).length;
    expect(statusWrites).toBe(1);
    const stampAfterStatus=(await pool.query("SELECT submitted_by_uuid,submitted_date FROM cand_recruitment_decision WHERE decision_uuid=$1",[decisionUuid])).rows[0];
    await browserExpect(page.getByTestId("button-save-approval")).toBeDisabled();
    const before=writes.length;
    await page.getByTestId(`button-remove-c3-group-${groupUuid}`).click();
    await browserExpect(page.getByTestId("button-save-approval")).toBeEnabled();
    await page.getByTestId("button-save-approval").click();
    await browserExpect.poll(()=>writes.length).toBeGreaterThan(before);
    await drain();
    expect(writes.filter(path=>/PATCH .*\/candidates\/[^/]+$/.test(path))).toHaveLength(statusWrites);
    expect(transfers).toHaveLength(0);
    expect((await pool.query("SELECT recruitment_status FROM cand_recruitment_decision WHERE decision_uuid=$1",[decisionUuid])).rows[0].recruitment_status).toBe("Rejected");
    const saved=(await pool.query("SELECT submitted_by_uuid,submitted_date FROM cand_recruitment_decision WHERE decision_uuid=$1",[decisionUuid])).rows[0];
    expect(saved).toEqual(stampAfterStatus);
  } finally {
    if(context)await closeContext(context);
    await pool.query("UPDATE recruitment_candidates_v2 SET status='In Progress' WHERE rec_can_uuid=$1",[candidate]);
    await pool.query("DELETE FROM cand_assigned_groups WHERE decision_uuid=$1",[decisionUuid]);
    await pool.query("DELETE FROM cand_recruitment_decision WHERE decision_uuid=$1",[decisionUuid]);
    await pool.query("DELETE FROM cand_suitability_vessel_types WHERE suit_uuid IN (SELECT suit_uuid FROM cand_suitability WHERE rec_can_uuid=$1)",[candidate]);
    await pool.query("DELETE FROM cand_suitability_fleet_groups WHERE suit_uuid IN (SELECT suit_uuid FROM cand_suitability WHERE rec_can_uuid=$1)",[candidate]);
    await pool.query("DELETE FROM cand_suitability WHERE rec_can_uuid=$1",[candidate]);
    await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1 AND resource_key='recruitment.part_c.c3'",[role]);
  }
});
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
    await page.screenshot({path:`${out}/create-comment-focus.jpg`});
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
    expect(snapshot.comments[0]).toMatchObject({ commentText: "Frozen browser comment", authorUuid: actor,
      authorName: "TEST ONLY Section Author", authorDesignation: "Crew Executive" });
    expect(snapshot.comments[0].authoredAt).toBeTruthy();
    await browserExpect(page.getByText("TEST ONLY Section Author, Crew Executive", { exact: true })).toBeVisible();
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

it("hides one narrowed section without leaving the other seven behind a loading screen",async()=>{
  await pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,updated_by_uuid)
    VALUES($1,'recruitment.part_b.b3','view',$2)`,[role,actor]);
  let context:BrowserContext|undefined;
  try{
    const opened=await open(candidates[0],7);context=opened.context;
    await browserExpect(opened.page.getByText("You do not have permission to view this section.",{exact:true})).toBeVisible();
    await browserExpect(opened.page.getByTestId("button-b3-submit")).toHaveCount(0);
    await browserExpect(opened.page.getByTestId("button-b1-submit")).toBeEnabled();
  }finally{
    if(context)await closeContext(context);
    await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);
  }
});

it("adds a comment with Create while Edit is denied without rewriting untouched null answers",async()=>{
  const candidate=candidates[8],parent=randomUUID();
  await pool.query("INSERT INTO screening_b1_initial(b1_uuid,rec_can_uuid) VALUES($1,$2)",[parent,candidate]);
  await pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,updated_by_uuid)
    VALUES($1,'recruitment.part_b.b1','edit',$2)`,[role,actor]);
  let context:BrowserContext|undefined;
  try{
    const opened=await open(candidate);context=opened.context;const{page}=opened;
    await browserExpect(page.getByTestId("button-b1-submit")).toBeDisabled();
    await page.getByTestId("button-b1-age-comment").click();
    await page.screenshot({path:`${out}/create-only-comment-focus.jpg`});
    const input=page.getByPlaceholder("Comment: Add your observations here...").first();
    await input.fill("TEST ONLY Create without Edit");await input.press("Tab");
    const saved=page.waitForResponse(r=>r.url().endsWith(`/candidates/${candidate}/screening/b1/aggregate`)&&r.request().method()==="PUT");
    await page.getByTestId("button-save-draft").click();
    expect((await saved).status()).toBe(200);
    const data=(await pool.query("SELECT age_meets_criteria FROM screening_b1_initial WHERE b1_uuid=$1",[parent])).rows[0];
    expect(data.age_meets_criteria).toBeNull();
    expect((await pool.query("SELECT count(*)::int n FROM screening_b1_comments WHERE b1_uuid=$1 AND comment_text='TEST ONLY Create without Edit'",[parent])).rows[0].n).toBe(1);
  }finally{
    if(context)await closeContext(context);
    await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);
  }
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
    expect(await dialog.getByText("Not answered", { exact: true }).count()).toBeGreaterThan(0);
    await page.screenshot({ path: `${out}/frozen-history.jpg` });
    await page.keyboard.press("Escape");
    await browserExpect(history).toBeFocused();
  } finally { await closeContext(context); }
});

for (const [index, action] of ["Submit for Approval", "Save C3"].entries()) it(`${action} after section save keeps child UUIDs; only Part B submission persists staged Part B removals`, async () => {
  const candidate = candidates[index + 2], { context, page, writes } = await open(candidate);
  try {
    await page.locator("#b2-completed-yes").click();
    await page.getByTestId("input-b2-ref-name-0").fill("TEST ONLY workflow reference");
    await page.getByTestId("button-b2-completed-comment").click();
    await page.getByPlaceholder("Comment: Add your observations here...").fill("TEST ONLY workflow comment");
    await page.getByTestId("input-b2-ref-name-0").click();
    await page.getByTestId("button-b2-submit").click();
    await browserExpect(page.getByText("B2 submitted", { exact: true })).toBeVisible();
    await dismissNotifications(page);
    const rowsBefore = (await pool.query(`SELECT ref_uuid FROM screening_b2_reference_items WHERE b2_uuid IN
      (SELECT b2_uuid FROM ${screeningParents[1]} WHERE rec_can_uuid=$1) AND NOT is_deleted`, [candidate])).rows;
    const commentsBefore = (await pool.query(`SELECT comment_uuid FROM screening_b2_comments WHERE b2_uuid IN
      (SELECT b2_uuid FROM ${screeningParents[1]} WHERE rec_can_uuid=$1) AND NOT is_deleted`, [candidate])).rows;
    expect(rowsBefore).toHaveLength(1); expect(commentsBefore).toHaveLength(1);
    await page.getByTestId("button-b1-attachments").click();
    const dialog = page.getByRole("dialog", { name: "Manage Attachments" });
    await dialog.locator('[data-testid^="button-remove-"]').click();
    await dialog.getByTestId("button-close-attachment-dialog").click();
    await dismissNotifications(page);
    writes.length = 0;
    if (index === 0) {
      await page.getByTestId("button-approver-multi-select").click();
      await page.getByTestId(`checkbox-approver-${actor}`).click();
      await page.keyboard.press("Escape");
      await page.getByTestId("button-submit-for-approval").click();
    } else {
      await page.getByTestId("button-step-C").click();
      await page.locator('input[name="recruitment-status"][value="Waitlist"]').click();
      await page.getByTestId("input-c3-recruitment-date-manual").fill("22-Nov-2026");
      await page.getByTestId("button-save-approval").focus();
      await page.getByTestId("button-save-approval").click();
    }
    await browserExpect(page.getByText(index === 0 ? "Screening data saved successfully" : "C3 saved", { exact: true })).toBeVisible();
    expect(writes.filter(w => /\/screening\/b\d\/aggregate$/.test(w))).toHaveLength(index === 0 ? 8 : 0);
    expect(writes.some(w => /\/approvals(?:\/|$)/.test(w))).toBe(false);
    expect(writes.some(w => /\/(reference-items|comments|attachments)(\/|$)/.test(w))).toBe(false);
    const rowsAfter = (await pool.query(`SELECT ref_uuid FROM screening_b2_reference_items WHERE b2_uuid IN
      (SELECT b2_uuid FROM ${screeningParents[1]} WHERE rec_can_uuid=$1) AND NOT is_deleted`, [candidate])).rows;
    const commentsAfter = (await pool.query(`SELECT comment_uuid FROM screening_b2_comments WHERE b2_uuid IN
      (SELECT b2_uuid FROM ${screeningParents[1]} WHERE rec_can_uuid=$1) AND NOT is_deleted`, [candidate])).rows;
    expect(rowsAfter).toEqual(rowsBefore); expect(commentsAfter).toEqual(commentsBefore);
    expect((await pool.query(`SELECT att_uuid FROM screening_b1_attachments WHERE b1_uuid IN
      (SELECT b1_uuid FROM screening_b1_initial WHERE rec_can_uuid=$1) AND NOT is_deleted`, [candidate])).rowCount).toBe(index === 0 ? 0 : 1);
    expect((await pool.query("SELECT count(*)::int count FROM cand_approvals WHERE rec_can_uuid=$1", [candidate])).rows[0].count).toBe(0);
    expect((await pool.query("SELECT count(*)::int count FROM recruitment_c1_decision_history WHERE candidate_uuid=$1", [candidate])).rows[0].count).toBe(0);
    expect((await pool.query("SELECT count(*)::int count FROM recruitment_screening_submissions WHERE candidate_uuid=$1", [candidate])).rows[0].count).toBe(1);
    await drain(); navigating.add(context);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByTestId("button-step-B").click();
    await browserExpect(page.getByTestId("input-b2-ref-name-0")).toHaveValue("TEST ONLY workflow reference");
    navigating.delete(context);
    await page.getByTestId("button-b1-attachments").click();
    const attachmentDialog = page.getByRole("dialog", { name: "Manage Attachments" });
    if (index === 0) await browserExpect(attachmentDialog.getByText("No attachments yet")).toBeVisible();
    else await browserExpect(attachmentDialog.locator('[data-testid^="button-remove-"]')).toHaveCount(1);
    await page.screenshot({ path: `${out}/workflow-${index}-after-reload.jpg` });
  } finally { await closeContext(context); }
});

for (const [index, action] of ["Save Draft", "Submit"].entries()) it(`Saved B6 actor UUIDs survive ${action} from populated screen controls`, async () => {
  const candidate = candidates[index + 4], { context, page, writes } = await open(candidate);
  const actors = async () => (await pool.query(`SELECT i.int_uuid,i.interviewer_uuid FROM screening_b6_interview_items i
    JOIN screening_b6_interviews b ON b.b6_uuid=i.b6_uuid WHERE b.rec_can_uuid=$1 AND NOT i.is_deleted ORDER BY i.sort_order`, [candidate])).rows;
  try {
    const before = await actors();
    await browserExpect(page.getByTestId("select-b6-interview-interviewer-0")).toContainText("TEST ONLY Section Author");
    await browserExpect(page.getByTestId("select-b6-interview-interviewer-1")).toContainText("TEST ONLY Second Interviewer");
    const displayed = await Promise.all([0, 1].map(n => page.getByTestId(`select-b6-interview-interviewer-${n}`).innerText()));
    expect(displayed[0]).toContain("TEST ONLY Section Author");
    expect(displayed[1]).toContain("TEST ONLY Second Interviewer");
    if (index === 0) {
      writes.length = 0;
      await page.getByTestId("button-save-draft").click();
      expect(writes.filter(w => /\/screening\/b6\/aggregate$/.test(w))).toHaveLength(0);
      expect(await actors()).toEqual(before);
      await dismissNotifications(page);
    }
    await page.getByTestId("input-b6-interview-date-0-manual").fill("01-Nov-2026");
    const button = page.getByTestId(index === 0 ? "button-save-draft" : "button-b6-submit");
    await button.focus();
    const [response] = await Promise.all([
      page.waitForResponse(r => /\/screening\/b6\/aggregate$/.test(r.url()) && r.request().method() === "PUT"),
      button.click(),
    ]);
    expect(response.status()).toBe(200);
    expect(await actors()).toEqual(before);
    await drain(); navigating.add(context); await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByTestId("button-step-B").click(); navigating.delete(context);
    await browserExpect(page.getByTestId("select-b6-interview-interviewer-0")).toContainText("TEST ONLY Section Author");
    await browserExpect(page.getByTestId("select-b6-interview-interviewer-1")).toContainText("TEST ONLY Second Interviewer");
  } finally { await closeContext(context); }
});

it("editing a saved comment on screen sends no browser identity and displays a separate verified editor", async () => {
  const candidate = candidates[7], { context, page } = await open(candidate);
  try {
    await page.getByTestId("button-b1-age-comment").click();
    await page.getByPlaceholder("Comment: Add your observations here...").fill("New verified edit fixture");
    await page.locator("#b1-age-yes").click(); // Blur stages the new comment before section Submit.
    await browserExpect(page.getByText("New verified edit fixture", { exact: true })).toBeVisible();
    await page.getByTestId("button-b1-submit").click();
    await browserExpect(page.getByTestId("submission-line").first()).toContainText("TEST ONLY Section Author");
    const before = (await pool.query(`SELECT c.* FROM screening_b1_comments c JOIN screening_b1_initial b
      ON b.b1_uuid=c.b1_uuid WHERE b.rec_can_uuid=$1 AND NOT c.is_deleted`, [candidate])).rows[0];
    await page.getByText("New verified edit fixture", { exact: true }).click();
    await page.locator("textarea:focus").fill("Edited through the comment screen");
    const [response] = await Promise.all([
      page.waitForResponse(r => /\/screening\/b1\/comments\//.test(r.url()) && r.request().method() === "PUT"),
      page.getByTestId("button-b1-submit").focus(),
    ]);
    expect(response.request().postDataJSON()).toEqual({ commentText: "Edited through the comment screen" });
    expect(response.status(), await response.text()).toBe(200);
    await browserExpect(page.getByText(/^Edited by TEST ONLY Section Author, Crew Executive on/)).toBeVisible();
    const after = (await pool.query("SELECT * FROM screening_b1_comments WHERE comment_uuid=$1", [before.comment_uuid])).rows[0];
    expect(after).toMatchObject({ author_uuid: before.author_uuid, author_name: before.author_name,
      author_designation: before.author_designation, authored_at: before.authored_at,
      editor_uuid: actor, editor_name: "TEST ONLY Section Author", editor_designation: "Crew Executive" });
    await page.screenshot({ path: `${out}/verified-comment-author-editor.jpg` });
  } finally { await closeContext(context); }
});

for (let section = 1; section <= 8; section++) it(`B${section} history shows frozen numbered questions, display values and recorded table columns in form order`, async () => {
  const { context, page } = await open(candidates[1]);
  try {
    await page.getByTestId(`button-b${section}-history`).click();
    const dialog = page.getByRole("dialog", { name: `Submission history · B${section}` });
    await dialog.getByRole("button", { name: /^Submission 1 / }).click();
    const expected = screeningQuestionnaires[section].questions.map(q => `${q.number} ${q.label}`.trim());
    // Selecting a list entry starts a separate snapshot query. A list click
    // alone does not make allTextContents() wait for that content to render.
    await browserExpect(dialog.locator("h4").first()).toHaveText(expected[0]);
    const headings = await dialog.locator("h4").allTextContents();
    expect(headings.slice(0, expected.length)).toEqual(expected);
    await browserExpect(dialog.getByText(/Original question wording was not recorded/)).toHaveCount(0);
    for (const question of screeningQuestionnaires[section].questions)
      for (const column of question.columns || []) await browserExpect(dialog.getByText(column.label, { exact: true }).first()).toBeVisible();
    if (section === 1) {
      await browserExpect(dialog.getByText("B1.2 Experience meets Company Criteria for the Rank applied for?", { exact: true })).toBeVisible();
      for (const answer of ["Yes", "No", "NA"]) await browserExpect(dialog.getByText(answer, { exact: true }).first()).toBeVisible();
    }
    if ([6, 7, 8].includes(section)) await browserExpect(dialog.getByText("TEST ONLY Section Author, Crew Executive", { exact: true })).toBeVisible();
    await page.screenshot({ path: `${out}/numbered-history-b${section}.jpg` });
  } finally { await closeContext(context); }
});

it("B6 changed interviewer remains a UUID through section Submit and Submit for Approval and freezes the actor label", async () => {
  const candidate = candidates[6], { context, page } = await open(candidate);
  try {
    const picker = page.getByTestId("select-b6-interview-interviewer-0");
    await browserExpect(picker).toContainText("TEST ONLY Section Author");
    await picker.click();
    await page.getByRole("option", { name: "TEST ONLY Second Interviewer, Marine Superintendent", exact: true }).click();
    await page.getByTestId("button-b6-submit").click();
    await browserExpect(page.getByText("B6 submitted", { exact: true })).toBeVisible();
    await dismissNotifications(page);
    const stored = async () => (await pool.query(`SELECT i.interviewer_uuid FROM screening_b6_interview_items i JOIN screening_b6_interviews b
      ON b.b6_uuid=i.b6_uuid WHERE b.rec_can_uuid=$1 AND NOT i.is_deleted ORDER BY i.sort_order`, [candidate])).rows;
    expect(await stored()).toEqual([{ interviewer_uuid: secondActor }, { interviewer_uuid: secondActor }]);
    const snap = (await pool.query("SELECT snapshot FROM recruitment_screening_submissions WHERE candidate_uuid=$1 AND section_number=6", [candidate])).rows[0].snapshot;
    expect(snap.labels[secondActor]).toEqual({ name: "TEST ONLY Second Interviewer", designation: "Marine Superintendent" });
    await page.getByTestId("button-approver-multi-select").click();
    await page.getByTestId(`checkbox-approver-${actor}`).click(); await page.keyboard.press("Escape");
    await page.getByTestId("button-submit-for-approval").click();
    await browserExpect(page.getByText("Screening data saved successfully", { exact: true })).toBeVisible();
    expect(await stored()).toEqual([{ interviewer_uuid: secondActor }, { interviewer_uuid: secondActor }]);
    await drain(); navigating.add(context); await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByTestId("button-step-B").click(); navigating.delete(context);
    await browserExpect(page.getByTestId("select-b6-interview-interviewer-0")).toContainText("TEST ONLY Second Interviewer");
    await page.screenshot({ path: `${out}/b6-changed-actor-reload.jpg` });
  } finally { await closeContext(context); }
});

it("B7 identified-by remains a UUID through section Submit and independent Save C3; history retains the original actor name and designation", async () => {
  const candidate = candidates[7], { context, page } = await open(candidate);
  try {
    const picker = page.getByTestId("select-b7-training-identified-0");
    await browserExpect(picker).toContainText("TEST ONLY Section Author");
    await picker.click();
    await page.getByRole("option", { name: "TEST ONLY Second Interviewer, Marine Superintendent", exact: true }).click();
    await page.getByTestId("button-b7-submit").click();
    await browserExpect(page.getByText("B7 submitted", { exact: true })).toBeVisible();
    await dismissNotifications(page);
    const stored = async () => (await pool.query(`SELECT i.identified_by_uuid FROM screening_b7_training_items i JOIN screening_b7_training b
      ON b.b7_uuid=i.b7_uuid WHERE b.rec_can_uuid=$1 AND NOT i.is_deleted`, [candidate])).rows;
    expect(await stored()).toEqual([{ identified_by_uuid: secondActor }]);
    await page.getByTestId("button-step-C").click();
    await page.locator('input[name="recruitment-status"][value="Waitlist"]').click();
    await page.getByTestId("input-c3-recruitment-date-manual").fill("01-Nov-2026");
    await page.getByTestId("button-save-approval").focus(); await page.getByTestId("button-save-approval").click();
    await browserExpect(page.getByText("C3 saved", { exact: true })).toBeVisible();
    expect(await stored()).toEqual([{ identified_by_uuid: secondActor }]);
    await pool.query(`UPDATE master_users SET fullname='TEST ONLY Renamed',firstname='TEST ONLY Renamed',
      display_name='TEST ONLY Renamed, Changed role',designation='Changed role' WHERE user_uuid=$1`, [secondActor]);
    await drain(); navigating.add(context); await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByTestId("button-step-B").click(); navigating.delete(context);
    await browserExpect(page.getByTestId("select-b7-training-identified-0")).toContainText("TEST ONLY Renamed");
    await page.getByTestId("button-b7-history").click();
    const dialog = page.getByRole("dialog", { name: "Submission history · B7" });
    await dialog.getByRole("button", { name: /^Submission 1 / }).click();
    await browserExpect(dialog.getByText("TEST ONLY Second Interviewer, Marine Superintendent", { exact: true })).toBeVisible();
    await browserExpect(dialog.getByText("TEST ONLY Renamed", { exact: true })).toHaveCount(0);
    await page.screenshot({ path: `${out}/b7-frozen-actor-history.jpg` });
  } finally {
    await pool.query(`UPDATE master_users SET fullname='TEST ONLY Second Interviewer',firstname='TEST ONLY Second Interviewer',
      display_name='TEST ONLY Second Interviewer, Marine Superintendent',designation='Marine Superintendent' WHERE user_uuid=$1`, [secondActor]);
    await closeContext(context);
  }
});
