// @vitest-environment node
// Real checkbox -> existing combined-save API -> raw SQL, on the registered test DB only.
import { beforeAll, afterAll, it, expect } from "vitest";
import { writeBrowserArtifact } from "../helpers/browser-artifact";
import { chromium, expect as browserExpect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { Pool } from "pg";

const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
const role=randomUUID(),user=randomUUID(),roleName=`TEST ONLY checkbox verifier ${role.slice(0,8)}`;
const resource="recruitment.part_b.b3",out="generated-artifacts/recruitment-checkbox-grid/test-database";
const inFlight=new Set<Promise<void>>(),errors:string[]=[];
let userId:number,menu:string,browser:Browser,context:BrowserContext,page:Page,closing=false;
let lastPayload:any;
async function drain(){while(inFlight.size)await Promise.allSettled([...inFlight]);}
beforeAll(async()=>{
  if(process.env.TEST_DATABASE_VERIFIED!=="true")throw Error("Registered test database required");
  await fs.mkdir(out,{recursive:true});
  await pool.query(`INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype,parent_owned,is_active,is_deleted)
    VALUES($1,$2,'Office',true,true,false)`,[role,roleName]);
  userId=(await pool.query(`INSERT INTO master_users(user_uuid,role,user_type,firstname,lastname,fullname,display_name)
    VALUES($1,$2,'Office','Checkbox','Verifier','Checkbox Verifier','Checkbox Verifier') RETURNING id`,[user,roleName])).rows[0].id;
  await pool.query(`INSERT INTO adm_resource_action_grants(role_id,resource,action,allowed)
    VALUES($1,'access_control','manage',true)`,[role]);
  menu=(await pool.query("SELECT muid FROM adm_menumaster_ac WHERE name='Recruitment' AND NOT is_deleted")).rows[0].muid;
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,$1,muid,true,true,true,true FROM adm_menumaster_ac
    WHERE muid=$2 OR(parent_menu=$2 AND name IN('In Progress','Recruited','Waitlist','Rejected'))`,[role,menu]);
  browser=await chromium.launch({executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),
    args:["--no-sandbox","--disable-dev-shm-usage"]});
  context=await browser.newContext({viewport:{width:1366,height:768}});
  const enc=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString("base64url");
  const token=`${enc({alg:"none"})}.${enc({id:userId,userType:"Office",domain:"test"})}.fixture`;
  await context.addInitScript(({role,roleName,userId,token})=>{
    const profile={personaKey:"crewing-executive",masterUserId:userId,userId:String(userId),roleId:role,role:roleName,userType:"Office",myVessels:[]};
    localStorage.setItem("userProfile",JSON.stringify(profile));localStorage.setItem("devPersona",JSON.stringify(profile));
    localStorage.setItem("devAuthToken",token);
  },{role,roleName,userId,token});
  // Both UI assets and API requests stay on the identity-guarded test backend.
  await context.route("**/api/**",async route=>{
    const request=route.request(),url=new URL(request.url());
    if(!url.pathname.startsWith("/api/"))return route.continue();
    if(request.method()==="PUT"&&url.pathname.endsWith("/combined-permissions"))lastPayload=request.postDataJSON();
    const pending=(async()=>{
      try{
        const response=await route.fetch({url:`${process.env.TEST_API_URL}${url.pathname}${url.search}`});
        await route.fulfill({response});
      }catch(error){
        if(!closing||!["GET","HEAD"].includes(request.method()))errors.push(String(error));
        await route.abort().catch(()=>{});
      }
    })();
    inFlight.add(pending);try{await pending;}finally{inFlight.delete(pending);}
  });
  page=await context.newPage();page.on("pageerror",error=>errors.push(error.message));
  await page.goto(`${process.env.TEST_API_URL}/admin`,{waitUntil:"domcontentloaded"});
  await page.getByText("Access Control",{exact:true}).first().click();
  await page.getByTestId(`role-item-${role}`).click();
  await browserExpect(page.getByTestId("access-control-page")).toHaveAttribute("data-section-permissions-ready","true");
  // Section data alone can be ready before the other role-bound grant queries.
  // A premature visibility check followed by a waiting click can close the menu
  // after its automatic initial expansion. Decide whether to expand only once
  // the existing navigation control is actually enabled.
  await browserExpect(page.getByTestId(`toggle-menu-${menu}`)).toBeEnabled();
  if(!await page.getByTestId("recruitment-section-permissions").isVisible())
    await page.getByTestId(`toggle-menu-${menu}`).click();
  const appSectionsBtn=page.getByRole("button",{name:/Application sections/i});
  if(await appSectionsBtn.getAttribute("aria-expanded")!=="true")await appSectionsBtn.click();
  const partBBtn=page.getByRole("button",{name:/Part B — Company Processing/i});
  if(await partBBtn.getAttribute("aria-expanded")!=="true")await partBBtn.click();
  await browserExpect(page.getByRole("checkbox",{name:"B3 — Security Checks view",exact:true})).toBeEnabled();
  await browserExpect(page.getByRole("checkbox",{name:"Part A — Seafarer’s Particulars view",exact:true})).toBeEnabled();
});
afterAll(async()=>{
  await drain();closing=true;await context?.close();await drain();await browser?.close();
  await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1",[role]);
  await pool.query("DELETE FROM adm_resource_action_grants WHERE role_id=$1",[role]);
  await pool.query("DELETE FROM master_users WHERE user_uuid=$1",[user]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1",[role]);
  await pool.end();
});
it("saves a keyboard untick as the same deny row and frozen audit entry, then ticking restores inheritance",async()=>{
  const box=page.getByRole("checkbox",{name:"B3 — Security Checks view",exact:true});
  await browserExpect(box).toBeChecked();await box.focus();await page.keyboard.press("Space");
  await browserExpect(box).not.toBeChecked();
  const save=page.getByTestId("button-save-access-control");
  async function saveSettings(){
    const response=page.waitForResponse(r=>r.request().method()==="PUT"&&r.url().endsWith("/combined-permissions"));
    await save.click();expect((await response).status()).toBe(200);await browserExpect(save).toBeDisabled();await drain();
  }
  await saveSettings();
  expect(lastPayload.recruitmentSectionDenials).toEqual([{resource,action:"view"}]);
  const stored=(await pool.query("SELECT * FROM adm_recruitment_section_overrides WHERE role_id=$1",[role])).rows;
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({role_id:role,resource_key:resource,action:"view",decision:"deny",updated_by_uuid:String(userId)});
  const audit=(await pool.query("SELECT * FROM adm_access_control_audit WHERE role_id=$1 AND resource=$2 ORDER BY id",[role,resource])).rows;
  expect(audit).toHaveLength(1);expect(audit[0]).toMatchObject({event:"grant_change",action:"view",
    before_value:null,after_value:"deny",actor_display_name:"Checkbox Verifier",affected_role_name:roleName,
    permission_display_label:"B3 — Security Checks — View"});
  expect(audit[0].actor.masterUserId).toBe(userId);expect(audit[0].recorded_at).toBeTruthy();
  await page.getByTestId("recruitment-section-permissions").scrollIntoViewIfNeeded();
  await page.screenshot({path:`${out}/saved-b3-denied.jpg`});
  await box.check();await saveSettings();
  expect(lastPayload.recruitmentSectionDenials).toEqual([]);
  expect((await pool.query("SELECT * FROM adm_recruitment_section_overrides WHERE role_id=$1",[role])).rows).toEqual([]);
  const restored=(await pool.query("SELECT * FROM adm_access_control_audit WHERE role_id=$1 AND resource=$2 ORDER BY id",[role,resource])).rows;
  expect(restored).toHaveLength(2);expect(restored[0]).toEqual(audit[0]);
  expect(restored[1]).toMatchObject({before_value:"deny",after_value:null,
    permission_display_label:"B3 — Security Checks — View — uses inherited permissions",actor_display_name:"Checkbox Verifier"});
  await writeBrowserArtifact(`${out}/stored-and-audit.json`,JSON.stringify({stored,audit,restored},null,2));
  expect(errors).toEqual([]);
});
