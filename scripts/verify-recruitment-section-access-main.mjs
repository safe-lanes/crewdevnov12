// Deliberate main-preview acceptance only: reuse registered records, mutate
// section configuration THROUGH THE UI, restore it, and retain its audit.
import fs from "node:fs/promises";
import pg from "pg";
import { chromium,expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
if(!process.argv.includes("--main-preview-acceptance"))throw Error("Explicit main-preview acceptance argument required.");
const base=`https://${process.env.REPLIT_DEV_DOMAIN}`;
if(!new URL(base).hostname.endsWith(".replit.dev"))throw Error("A development preview origin is required.");
const candidate="a4200000-0000-4000-8000-000000000040";
const presentationOnly=process.argv.includes("--presentation-only");
const out=presentationOnly?"generated-artifacts/recruitment-checkbox-grid/main-preview":"generated-artifacts/recruitment-section-access-main";
await fs.mkdir(out,{recursive:true});
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
const head=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
const pid=()=>execFileSync("ps",["-eo","pid,lstart,args"],{encoding:"utf8"}).split("\n")
  .find(l=>l.includes("tsx/dist/loader.mjs server/index.ts"))?.trim().split(/\s+/).slice(0,6).join(" ");
const backend=pid(),report={head,backend,requests:[],screenshots:[],pageErrors:[],writes:[],restored:false};
if(!backend)throw Error("The existing main backend process could not be identified.");
let browser,admin,office,roleId,denySaved=false;
try{
  await pool.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const row=(await pool.query(`SELECT first_name,family_name FROM recruitment_candidates_v2 WHERE rec_can_uuid=$1 AND NOT is_deleted`,[candidate])).rows[0];
  if(!row||!`${row.first_name} ${row.family_name}`.includes("TEST ONLY ATTACHMENT CANDIDATE"))throw Error("Registered candidate identity changed.");
  const actors=(await pool.query(`SELECT u.id,u.user_uuid,u.role,u.user_type,r.ruid
    FROM master_users u JOIN adm_rolemaster_ac r ON lower(trim(r.assigned_role))=lower(trim(u.role))
    WHERE u.id IN(1,3) AND NOT r.is_deleted AND r.is_active ORDER BY u.id`)).rows;
  if(actors.length!==2||actors[0].role!=="Sail Admin"||actors[1].role!=="Crewing Manager")throw Error("Registered persona roles changed.");
  roleId=actors[1].ruid;
  const members=(await pool.query("SELECT id FROM master_users WHERE lower(trim(role))='crewing manager'")).rows;
  if(members.length!==1||members[0].id!==3)throw Error("This role is no longer confined to the registered development persona.");
  if((await pool.query("SELECT 1 FROM adm_recruitment_section_overrides WHERE role_id=$1",[roleId])).rowCount)throw Error("Existing section overrides must not be overwritten.");
  const recruitment=(await pool.query("SELECT muid FROM adm_menumaster_ac WHERE name='Recruitment' AND NOT is_deleted AND is_active")).rows;
  if(recruitment.length!==1)throw Error("Recruitment menu identity is ambiguous.");
  report.roleId=roleId;report.candidate=candidate;report.personas=actors.map(a=>({id:a.id,role:a.role,roleId:a.ruid}));
  await pool.query("COMMIT");
  browser=await chromium.launch({executablePath:execFileSync("which",["chromium"],{encoding:"utf8"}).trim(),headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
  async function pageFor(actor){
    const b=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
    const token=`${b({alg:"none",typ:"JWT"})}.${b({id:actor.id,userType:actor.user_type})}.devsig`;
    const context=await browser.newContext({viewport:{width:1600,height:1000},extraHTTPHeaders:{Authorization:`Bearer ${token}`}});
    await context.addInitScript(({actor,token})=>{
      const profile={role:actor.role,roleId:actor.ruid,userId:String(actor.id),userType:actor.user_type,myVessels:[]};
      localStorage.setItem("userProfile",JSON.stringify(profile));
      localStorage.setItem("devPersona",JSON.stringify({...profile,personaKey:"admin",masterUserId:actor.id}));
      localStorage.setItem("devAuthToken",token);
    },{actor,token});
    const page=await context.newPage();
    page.on("pageerror",e=>report.pageErrors.push(e.message));
    page.on("request",r=>{
      const path=new URL(r.url()).pathname;
      if(path.startsWith("/api/")&&!["GET","HEAD","OPTIONS"].includes(r.method())&&!path.endsWith("/screening/b8/approver-details"))
        report.writes.push({path,method:r.method()});
    });
    page.on("response",r=>{const u=new URL(r.url());if(u.pathname.includes("/screening/")||u.pathname.includes("/part-a/")||u.pathname.includes("/combined-permissions"))
      report.requests.push({path:u.pathname,method:r.request().method(),status:r.status(),actorId:actor.id});});
    return page;
  }
  const capture=async(page,name)=>{
    const path=`${out}/${name}.jpg`;await page.screenshot({path,quality:85,animations:"disabled"});report.screenshots.push(path);
  };
  admin=await pageFor(actors[0]);office=await pageFor(actors[1]);
  await admin.goto(`${base}/admin`,{waitUntil:"domcontentloaded"});
  await admin.getByText("Access Control",{exact:true}).first().click();
  await admin.getByTestId(`role-item-${roleId}`).click();
  await expect(admin.getByTestId("access-control-page")).toHaveAttribute("data-section-permissions-ready","true");
  const menuToggle=admin.getByTestId(`toggle-menu-${recruitment[0].muid}`);
  await expect(menuToggle).toBeEnabled();
  if(!await admin.getByTestId("recruitment-section-permissions").isVisible())await menuToggle.click();
  const b3=admin.getByLabel("B3 — Security Checks view",{exact:true});
  await expect(b3).toBeChecked();
  await b3.scrollIntoViewIfNeeded();await capture(admin,"01-inherited-grid");
  if(presentationOnly){
    const editor=admin.getByTestId("recruitment-section-permissions");
    await admin.setViewportSize({width:1366,height:768});
    await editor.scrollIntoViewIfNeeded();
    await editor.evaluate(el=>el.scrollIntoView({block:"start",inline:"nearest"}));
    report.laptop=await editor.evaluate(el=>{
      let viewport=el.parentElement;
      while(viewport&&!/(auto|scroll)/.test(getComputedStyle(viewport).overflowY))viewport=viewport.parentElement;
      if(!viewport)throw Error("Grid scroll viewport not found");
      const bounds=viewport.getBoundingClientRect();
      const rows=[...el.querySelectorAll('[data-testid^="section-permission-row-"]')].map(row=>{
        const r=row.getBoundingClientRect();return{top:r.top,bottom:r.bottom,height:r.height};
      });
      return{width:innerWidth,height:innerHeight,viewport:{top:bounds.top,bottom:bounds.bottom},rows};
    });
    expect(report.laptop.rows).toHaveLength(9);
    for(const row of report.laptop.rows){
      expect(row.height).toBe(40);
      expect(row.top).toBeGreaterThanOrEqual(report.laptop.viewport.top);
      expect(row.bottom).toBeLessThanOrEqual(report.laptop.viewport.bottom);
    }
    await expect(editor.getByRole("checkbox",{name:"Part A — Seafarer’s Particulars view",exact:true})).toBeChecked();
    await capture(admin,"02-nine-rows-laptop");
    const about=editor.getByRole("button",{name:"About Part B section permissions"});
    await about.hover();await expect(admin.getByRole("tooltip")).toContainText("These sections follow this role’s Recruitment rights above.");
    await capture(admin,"03-information");
    await admin.keyboard.press("Escape");await about.focus();await admin.keyboard.press("Tab");
    expect(await admin.evaluate(()=>document.activeElement?.getAttribute("aria-label"))).toBe("B1 — Initial Screening view");
    await capture(admin,"04-keyboard-focus");
    await b3.uncheck();await capture(admin,"05-b3-denied-unsaved");await b3.check();
    await admin.setViewportSize({width:900,height:900});await editor.scrollIntoViewIfNeeded();
    expect(await admin.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await capture(admin,"06-narrow-grid");
    const tabRows=(await pool.query(`SELECT muid,name FROM adm_menumaster_ac
      WHERE parent_menu=$1 AND name IN('In Progress','Recruited','Waitlist','Rejected') AND NOT is_deleted`,[recruitment[0].muid])).rows;
    expect(tabRows).toHaveLength(4);
    const rejected=tabRows.find(row=>row.name==="Rejected");
    await admin.getByTestId(`checkbox-${rejected.muid}-canview`).uncheck();
    const byTab=editor.getByRole("button",{name:"B3 — Security Checks view by tab"});
    await byTab.click();await expect(admin.getByRole("tooltip")).toContainText("Rejected: Inherited: Denied");
    await capture(admin,"07-different-tabs-unsaved");await admin.keyboard.press("Escape");
    for(const row of tabRows.filter(row=>row.name!=="Rejected"))
      await admin.getByTestId(`checkbox-${row.muid}-canview`).uncheck();
    await expect(b3).toBeDisabled();
    const unavailable=editor.getByRole("group",{name:"B3 — Security Checks view unavailable"});
    await unavailable.hover();await expect(admin.getByRole("tooltip")).toContainText("This role does not have this right on Recruitment.");
    await capture(admin,"08-unavailable-hover");
    await admin.keyboard.press("Escape");
    // Unsaved local grant edits only; never save these fixture-role changes.
    for(const row of tabRows){
      await admin.getByTestId(`checkbox-${row.muid}-canview`).check();
      await admin.getByTestId(`checkbox-${row.muid}-cancreate`).uncheck();
      await admin.getByTestId(`checkbox-${row.muid}-candelete`).uncheck();
    }
    for(const action of ["create","delete"])
      await expect(editor.getByRole("checkbox",{name:`B3 — Security Checks ${action}`})).toBeDisabled();
    await expect(editor.getByRole("checkbox",{name:"B3 — Security Checks edit"})).toBeChecked();
    await capture(admin,"09-create-delete-absent-edit-present");
    for(const row of tabRows){
      await admin.getByTestId(`checkbox-${row.muid}-canedit`).uncheck();
      await admin.getByTestId(`checkbox-${row.muid}-cancreate`).check();
      await admin.getByTestId(`checkbox-${row.muid}-candelete`).check();
    }
    await expect(editor.getByRole("checkbox",{name:"B3 — Security Checks edit"})).toBeDisabled();
    for(const action of ["create","delete"])
      await expect(editor.getByRole("checkbox",{name:`B3 — Security Checks ${action}`})).toBeChecked();
    await capture(admin,"10-create-delete-independent-of-edit");
    await admin.setViewportSize({width:1366,height:768});
    await admin.reload({waitUntil:"domcontentloaded"});
    await admin.getByText("Access Control",{exact:true}).first().click();
    await admin.getByTestId(`role-item-${roleId}`).click();
    await expect(admin.getByTestId("access-control-page")).toHaveAttribute("data-section-permissions-ready","true");
    await expect(admin.getByTestId(`toggle-menu-${recruitment[0].muid}`)).toBeEnabled();
    if(!await editor.isVisible())await admin.getByTestId(`toggle-menu-${recruitment[0].muid}`).click();
    await expect(b3).toBeChecked();await expect(admin.getByTestId("button-save-access-control")).toBeDisabled();
    await expect(editor.getByRole("checkbox",{name:"Part A — Seafarer’s Particulars view",exact:true})).toBeDisabled();
    for(const action of ["create","edit","delete"])
      await expect(editor.getByRole("checkbox",{name:`Part A — Seafarer’s Particulars ${action}`,exact:true})).toBeEnabled();
    const pendingView=editor.getByRole("group",{name:"Part A — Seafarer’s Particulars view unavailable",exact:true});
    await pendingView.focus();await expect(pendingView).toBeFocused();await admin.keyboard.press("Enter");
    await expect(admin.getByRole("tooltip")).toContainText("Viewing Part A follows this role’s Recruitment rights above. A Part A-only view restriction will be added in a later update.");
    await capture(admin,"14-part-a-view-disabled");await admin.keyboard.press("Escape");
    report.partAViewReadonly={disabled:true,otherWritesEnabled:true,keyboardHint:true};
    const partA=editor.getByRole("checkbox",{name:"Part A — Seafarer’s Particulars edit",exact:true});
    await partA.scrollIntoViewIfNeeded();await partA.uncheck();await capture(admin,"11-part-a-denied-unsaved");await partA.check();
    // Dirty is intentionally sticky until reload/save, even when a toggle is
    // returned to its original value. Discard, never save acceptance changes.
    await admin.reload({waitUntil:"domcontentloaded"});
    await admin.getByText("Access Control",{exact:true}).first().click();
    await admin.getByTestId(`role-item-${roleId}`).click();
    await expect(admin.getByTestId("access-control-page")).toHaveAttribute("data-section-permissions-ready","true");
    await expect(admin.getByTestId("button-save-access-control")).toBeDisabled();
    const partAResponse=office.waitForResponse(r=>r.url().endsWith(`/candidates/${candidate}/part-a/access`));
    await office.goto(`${base}/recruitment/${candidate}`,{waitUntil:"domcontentloaded"});
    const accessResponse=await partAResponse;
    report.partAResponse={status:accessResponse.status(),body:await accessResponse.json()};
    expect(report.partAResponse.status).toBe(200);
    await expect(office.getByTestId("part-a-access")).toBeVisible();
    await capture(office,"12-part-a-screen");
    await office.getByTestId("button-step-A3").click();await capture(office,"13-part-a-profile-controls");
    expect(report.writes).toEqual([]);report.restored=true;report.unsavedChangesDiscarded=true;
  }else{
  async function save(){
    const saved=admin.waitForResponse(r=>r.request().method()==="PUT"&&r.url().endsWith("/combined-permissions"));
    await admin.getByTestId("button-save-access-control").click();
    const response=await saved;expect(response.status()).toBe(200);
    await expect(admin.getByTestId("button-save-access-control")).toBeDisabled();
  }
  async function openOffice(){
    await office.goto(`${base}/recruitment/${candidate}`,{waitUntil:"domcontentloaded"});
    await office.getByTestId("button-step-B").click();
    await expect(office.getByTestId("button-b1-submit")).toBeVisible();
  }
  await openOffice();await expect(office.getByTestId("button-b3-submit")).toBeVisible();
  await b3.uncheck();await save();denySaved=true;
  await openOffice();
  await expect(office.getByTestId("screening-access-b3")).toHaveCount(0);
  const notice=office.getByText("You do not have permission to view this section.",{exact:true});
  await expect(notice).toBeVisible();await notice.scrollIntoViewIfNeeded();
  await capture(office,"02-b3-hidden-b1-retained");
  const download=office.waitForEvent("download");
  await office.getByTestId("button-export").click();
  const pdf=await download;
  const pdfPath=`${out}/b3-hidden-profile.pdf`;
  await pdf.saveAs(pdfPath);
  const pdfText=execFileSync("pdftotext",[pdfPath,"-"],{encoding:"utf8"});
  if(!pdfText.includes("B1. Initial Screening")||pdfText.includes("B3. Background Security Checks"))
    throw Error("The browser PDF did not contain only permitted screening sections.");
  report.pdf={path:pdfPath,b1Present:true,b3Absent:true};
  await b3.check();await save();denySaved=false;report.restored=true;
  await openOffice();await expect(office.getByTestId("button-b3-submit")).toBeVisible();
  await office.getByTestId("button-b3-submit").scrollIntoViewIfNeeded();await capture(office,"03-restored");
  const editor=admin.getByTestId("recruitment-section-permissions");
  await editor.getByRole("button",{name:"About Part B section permissions"}).focus();await admin.keyboard.press("Tab");
  expect(await admin.evaluate(()=>document.activeElement?.getAttribute("aria-label"))).toBe("B1 — Initial Screening view");
  await capture(admin,"04-keyboard-focus");
  await admin.setViewportSize({width:900,height:900});await b3.scrollIntoViewIfNeeded();await capture(admin,"05-narrow-grid");
  await admin.setViewportSize({width:1600,height:1000});
  const rejected=(await pool.query(`SELECT muid FROM adm_menumaster_ac WHERE parent_menu=$1 AND name='Rejected' AND NOT is_deleted`,[recruitment[0].muid])).rows[0];
  await admin.getByTestId(`checkbox-${rejected.muid}-canview`).click();
  const breakdown=editor.getByRole("button",{name:/ by tab$/}).first();await breakdown.click();
  await breakdown.scrollIntoViewIfNeeded();await capture(admin,"06-different-tabs-unsaved");
  report.unsavedTabChangeOnly=true;
  }
  expect(report.pageErrors).toEqual([]);
  expect(pid()).toBe(backend);expect(execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim()).toBe(head);
}catch(error){
  report.error=String(error);if(admin)await admin.screenshot({path:`${out}/failure.jpg`}).catch(()=>{});
  throw error;
}finally{
  if(denySaved&&admin){
    try{
      await admin.getByLabel("B3 — Security Checks view",{exact:true}).check();
      const saved=admin.waitForResponse(r=>r.request().method()==="PUT"&&r.url().endsWith("/combined-permissions"));
      await admin.getByTestId("button-save-access-control").click();expect((await saved).status()).toBe(200);report.restored=true;
    }catch(error){report.restorationError=String(error);}
  }
  report.at=new Date().toISOString();
  await fs.writeFile(`${out}/evidence.json`,JSON.stringify(report,null,2));
  await browser?.close();await pool.end();
}
