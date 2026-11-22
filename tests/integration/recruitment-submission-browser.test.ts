// @vitest-environment node
import { beforeAll,afterAll,it,expect } from "vitest";
import { cleanupRecruitmentTestHistory } from "../helpers/recruitment-history-cleanup";
import { chromium,expect as browserExpect,type Browser } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { Pool } from "pg";
const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
const role=randomUUID(),actor=randomUUID(),candidate=randomUUID();
const roleName=`TEST ONLY Submission UI ${role.slice(0,8)}`;
const out="generated-artifacts/recruitment-submissions";
let userId:number,browser:Browser;
beforeAll(async()=>{
  await fs.mkdir(out,{recursive:true});
  await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')",[role,roleName]);
  userId=(await pool.query(`INSERT INTO master_users(user_uuid,fullname,user_type,role,designation)
    VALUES($1,'Fixture Submission Author','Office',$2,'Crew Executive') RETURNING id`,[actor,roleName])).rows[0].id;
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,menu_id,role_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,muid,$1,true,true,true,false FROM adm_menumaster_ac
    WHERE name IN ('Recruitment','In Progress','Recruited','Waitlist','Rejected') AND NOT is_deleted`,[role]);
  await pool.query(`INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,family_name,status)
    VALUES($1,'TEST ONLY',$2,'In Progress')`,[candidate,`Submission ${candidate.slice(0,8)}`]);
  await pool.query(`INSERT INTO screening_b1_initial(b1_uuid,rec_can_uuid,legacy_submitted_by,submitted_date)
    VALUES($1,$2,'Legacy Author, Original designation','13-Oct-2026')`,[randomUUID(),candidate]);
  browser=await chromium.launch({executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),args:["--no-sandbox","--disable-dev-shm-usage"]});
});
afterAll(async()=>{
  if(browser) await browser.close();
  await cleanupRecruitmentTestHistory(pool,[candidate]);
  for(const [table,key,parent] of [
    ["screening_b1_comments","b1_uuid","screening_b1_initial"],["screening_b1_attachments","b1_uuid","screening_b1_initial"],
  ]) await pool.query(`DELETE FROM ${table} WHERE ${key} IN(SELECT ${key} FROM ${parent} WHERE rec_can_uuid=$1)`,[candidate]);
  for(const table of ["screening_b1_initial","screening_b2_references","screening_b3_security","screening_b4_certificates",
    "screening_b5_tests","screening_b6_interviews","screening_b7_training","screening_b8_shortlisting","cand_suitability",
    "cand_recruitment_decision"]) await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=$1`,[candidate]);
  await pool.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=$1",[candidate]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1",[role]);
  await pool.query("DELETE FROM master_users WHERE id=$1",[userId]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1",[role]);
  await pool.end();
});
it("shows the legacy explanation by keyboard and tap, then submits and displays a verified frozen line without an icon",async()=>{
  console.info("Submission browser: creating context");
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  const enc=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString("base64url");
  const auth=`${enc({alg:"none"})}.${enc({id:userId,userType:"Office",domain:"test"})}.fixture`;
  await context.addInitScript(({id,role,roleName,auth})=>{
    const profile={personaKey:"crewing-executive",masterUserId:id,userId:String(id),roleId:role,role:roleName,userType:"Office",myVessels:[]};
    localStorage.setItem("userProfile",JSON.stringify(profile));
    localStorage.setItem("devPersona",JSON.stringify(profile));
    localStorage.setItem("devAuthToken",auth);
  },{id:userId,role,roleName,auth});
  console.info("Submission browser: persona configured");
  // All API calls, including reads and writes, use the identity-guarded test backend.
  await context.route("**/api/**",async route=>{
    const url=new URL(route.request().url());
    if(!url.pathname.startsWith("/api/"))return route.continue();
    const response=await route.fetch({url:`${process.env.TEST_API_URL}${url.pathname}${url.search}`});
    await route.fulfill({response});
  });
  const page=await context.newPage();
  console.info("Submission browser: page created");
  page.on("pageerror",error=>console.error("Submission browser error:",error.message));
  page.on("requestfailed",request=>console.error("Submission browser transport:",new URL(request.url()).pathname,request.failure()?.errorText));
  try{
    await page.goto(`https://${process.env.REPLIT_DEV_DOMAIN}/recruitment/${candidate}`,{waitUntil:"domcontentloaded"});
    console.info("Submission browser: document loaded");
    await page.getByTestId("button-step-B").click();
    const info=page.getByTestId("legacy-submission-info").first();
    await info.scrollIntoViewIfNeeded();
    await info.focus();
    await browserExpect(page.getByRole("tooltip")).toHaveText("Recorded before submissions were verified by sign-in.");
    await page.screenshot({path:`${out}/legacy-keyboard.jpg`,animations:"disabled"});
    await page.keyboard.press("Escape");
    await browserExpect(page.getByRole("tooltip")).toHaveCount(0);
    await info.click();
    await browserExpect(page.getByRole("tooltip")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByTestId("button-b1-submit").click();
    await browserExpect(page.getByTestId("submission-line").first()).toContainText("Fixture Submission Author, Crew Executive",{timeout:15000});
    await browserExpect(page.getByTestId("legacy-submission-info")).toHaveCount(0);
    await page.getByTestId("submission-line").first().scrollIntoViewIfNeeded();
    await page.screenshot({path:`${out}/verified.jpg`,animations:"disabled"});
    const row=(await pool.query("SELECT * FROM screening_b1_initial WHERE rec_can_uuid=$1",[candidate])).rows[0];
    expect(row.submitted_by_uuid).toBe(actor);
    expect(row.legacy_submitted_by).toBe("Legacy Author, Original designation");
  }finally{
    console.info("Submission browser location:",page.url(),"Visible text:",(await page.locator("body").innerText()).slice(0,1200));
    await page.screenshot({path:`${out}/last-state.jpg`,animations:"disabled"});
    await context.close();
  }
});
