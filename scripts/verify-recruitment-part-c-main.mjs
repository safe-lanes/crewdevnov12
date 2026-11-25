// Deliberate registered-fixture main-preview acceptance; not an automated test.
// Reuses existing candidate/personas and already-created C1 decisions on reruns.
import fs from "node:fs/promises";
import {execFileSync} from "node:child_process";
import pg from "pg";
import {chromium,expect} from "@playwright/test";
if(!process.argv.includes("--main-preview-acceptance"))throw Error("Explicit main-preview acceptance is required.");
const base=`https://${process.env.REPLIT_DEV_DOMAIN}`;
if(!new URL(base).hostname.endsWith(".replit.dev"))throw Error("Development preview only.");
const candidate="a4200000-0000-4000-8000-000000000040",out="generated-artifacts/recruitment-part-c-main";
const sectionSaves=process.argv.includes("--section-saves"),readOnly=process.argv.includes("--read-only");
await fs.mkdir(out,{recursive:true});
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,options:"-c default_transaction_read_only=on"});
const report={head:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),screenshots:[],writes:[],errors:[]};
const actors=(await pool.query(`SELECT u.id,u.user_uuid,u.user_type,u.fullname,u.role,r.ruid FROM master_users u
  JOIN adm_rolemaster_ac r ON lower(btrim(r.assigned_role))=lower(btrim(u.role))
  WHERE u.id IN(1,3) AND r.is_active AND NOT r.is_deleted ORDER BY u.id`)).rows;
if(actors.length!==2||actors[0].role!=="Sail Admin"||actors[1].role!=="Crewing Manager")throw Error("Registered personas changed.");
const role=actors[1].ruid;
if((await pool.query("SELECT id FROM master_users WHERE lower(btrim(role))='crewing manager'")).rows.some(r=>r.id!==3))
  throw Error("The role is no longer fixture-only.");
if((await pool.query("SELECT 1 FROM adm_recruitment_section_overrides WHERE role_id=$1",[role])).rowCount)
  throw Error("Do not overwrite pre-existing section denials.");
const fixture=(await pool.query("SELECT * FROM recruitment_candidates_v2 WHERE rec_can_uuid=$1 AND NOT is_deleted",[candidate])).rows[0];
if(!fixture||`${fixture.first_name} ${fixture.family_name}`!=="TEST ONLY ATTACHMENT CANDIDATE")throw Error("Registered candidate changed.");
const tabs=(await pool.query(`SELECT m.muid,m.name,a.canview,a.cancreate,a.canedit,a.candelete
  FROM adm_menumaster_ac m JOIN adm_roleaccess_ac a ON a.menu_id=m.muid AND a.role_id=$1 AND NOT a.is_deleted
  WHERE m.name IN('In Progress','Recruited','Waitlist','Rejected') AND NOT m.is_deleted AND m.is_active`,[role])).rows;
if(tabs.length!==4||tabs.some(r=>!r.canview||!r.cancreate||!r.canedit||!r.candelete))throw Error("Original all-tab fixture grants changed.");
const menu=(await pool.query("SELECT muid FROM adm_menumaster_ac WHERE name='Recruitment' AND is_active AND NOT is_deleted")).rows;
const before=(await pool.query("SELECT id,approval_uuid,approver_uuid,decision_sequence FROM cand_approvals WHERE rec_can_uuid=$1 AND NOT is_deleted",[candidate])).rows;
report.personas=actors.map(a=>({id:a.id,role:a.role,roleId:a.ruid}));
report.candidate=candidate;report.grantsBefore=tabs;report.approvalsBefore=before;
let browser,admin,office,changed=false;
async function capture(page,name){
  const file=`${out}/${name}.jpg`;await page.screenshot({path:file,quality:85});report.screenshots.push(file);
}
try{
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
    page.on("pageerror",e=>report.errors.push(e.message));
    page.on("request",r=>{const path=new URL(r.url()).pathname;if(path.startsWith("/api/")&&!["GET","HEAD","OPTIONS"].includes(r.method())&&!path.endsWith("/approver-details"))
      report.writes.push({path,method:r.method()});});
    return page;
  }
  admin=await pageFor(actors[0]);office=await pageFor(actors[1]);
  async function grid(){
    await admin.goto(`${base}/admin`,{waitUntil:"domcontentloaded"});
    await admin.getByText("Access Control",{exact:true}).first().click();
    await admin.getByTestId(`role-item-${role}`).click();
    await expect(admin.getByTestId("access-control-page")).toHaveAttribute("data-section-permissions-ready","true");
    if(!await admin.getByTestId("recruitment-section-permissions").isVisible())await admin.getByTestId(`toggle-menu-${menu[0].muid}`).click();
    await admin.getByRole("checkbox",{name:"C1 — Approval view",exact:true}).scrollIntoViewIfNeeded();
  }
  async function saveGrid(){
    const [response]=await Promise.all([
      admin.waitForResponse(r=>r.url().includes("/combined-permissions")&&r.request().method()==="PUT"),
      admin.getByTestId("button-save-access-control").click()]);
    expect(response.status()).toBe(200);
  }
  async function openC(page){
    await page.goto(`${base}/recruitment/${candidate}`,{waitUntil:"domcontentloaded"});
    await page.getByTestId("button-step-C").click();
    await expect(page.getByRole("heading",{name:"C1 — Approval",exact:true})).toBeVisible();
    await expect(page.getByText("Checking Part C permissions…")).toHaveCount(0);
  }
  let current;
  if(!sectionSaves&&!readOnly){
  await grid();await capture(admin,"01-part-c-grid-inherited");
  await openC(office);
  if(!before.some(r=>r.approver_uuid===actors[1].user_uuid)){
    await office.getByRole("button",{name:"Assign an approver",exact:true}).click();
    const dialog=office.getByRole("dialog",{name:"Assign C1 approver"});
    await dialog.getByRole("combobox").selectOption(actors[1].user_uuid);
    const [response]=await Promise.all([
      office.waitForResponse(r=>r.url().endsWith(`/candidates/${candidate}/approvals`)&&r.request().method()==="POST"),
      dialog.getByRole("button",{name:"Confirm assignment",exact:true}).click()]);
    expect(response.status()).toBe(201);
    await expect(dialog).toHaveCount(0);
  }
  await capture(office,"02-verified-assignment");
  await grid();
  for(const tab of tabs)await admin.getByTestId(`checkbox-${tab.muid}-canedit`).uncheck();
  const editor=admin.getByTestId("recruitment-section-permissions");
  for(const action of ["create","edit","delete"]){
    const box=editor.getByRole("checkbox",{name:`C1 — Approval ${action}`,exact:true});
    if(action!=="edit")await box.uncheck();
  }
  changed=true;await saveGrid();await capture(admin,"03-c1-view-only");
  await openC(office);
  current=(await pool.query("SELECT id,approval_uuid,decision_sequence FROM cand_approvals WHERE rec_can_uuid=$1 AND approver_uuid=$2 AND NOT is_deleted",[candidate,actors[1].user_uuid])).rows[0];
  if(current.decision_sequence<3){
    for(const [index,result] of ["Yes","No",null].entries()){
      if(index<current.decision_sequence)continue;
      if(result)await office.getByLabel(/^Approval result/).selectOption(result);
      const [response]=await Promise.all([
        office.waitForResponse(r=>r.url().endsWith(`/approvals/${current.id}/decision`)&&r.request().method()==="PATCH"),
        office.getByRole("button",{name:result?"Save decision":"Clear decision",exact:true}).click()]);
      expect(response.status()).toBe(200);
      await expect(office.getByRole("button",{name:"Clear decision",exact:true})).toBeEnabled();
      await capture(office,`04-owned-recording-${index+1}`);
    }
  }
  await office.getByRole("button",{name:"Decision history",exact:true}).click();
  await expect(office.getByText(/Decision 3 · Latest/)).toBeVisible();
  await capture(office,"05-history-view-only");
  await openC(admin);
  await expect(admin.getByText("Your decision",{exact:true})).toHaveCount(0);
  await expect(admin.getByRole("button",{name:"Save decision",exact:true})).toHaveCount(0);
  await capture(admin,"06-other-person-read-only");
  await grid();
  for(const tab of tabs)await admin.getByTestId(`checkbox-${tab.muid}-canedit`).check();
  for(const action of ["create","delete"])await editor.getByRole("checkbox",{name:`C1 — Approval ${action}`,exact:true}).check();
  await saveGrid();changed=false;
  }
  current??=(await pool.query("SELECT id,approval_uuid,decision_sequence FROM cand_approvals WHERE rec_can_uuid=$1 AND approver_uuid=$2 AND NOT is_deleted",[candidate,actors[1].user_uuid])).rows[0];
  if(!current||current.decision_sequence<3)throw Error("Complete the registered own-decision journey first.");
  if(sectionSaves&&!readOnly){
    await openC(office);
    const beforeHistory=(await pool.query("SELECT count(*)::int n FROM recruitment_c1_decision_history WHERE candidate_uuid=$1",[candidate])).rows[0].n;
    const suitable=(await pool.query("SELECT suit_uuid FROM cand_suitability WHERE rec_can_uuid=$1 AND NOT is_deleted",[candidate])).rows;
    if(!suitable.length){
      await office.getByTestId("select-c2-vessel-type").click();
      const option=office.getByRole("option").first();report.c2ChosenType=await option.innerText();await option.click();
      const [response]=await Promise.all([office.waitForResponse(r=>r.url().endsWith(`/candidates/${candidate}/suitability`)&&r.request().method()==="PUT"),office.getByTestId("button-save-c2").click()]);
      expect(response.status()).toBe(200);await expect(office.getByText("C2 saved",{exact:true})).toBeVisible();
    }
    await office.getByTestId("button-save-c2").scrollIntoViewIfNeeded();await capture(office,"08-c2-saved-without-c1-replay");
    const decision=(await pool.query("SELECT recruitment_status,recruitment_date FROM cand_recruitment_decision WHERE rec_can_uuid=$1 AND NOT is_deleted",[candidate])).rows;
    if(!decision.length){
      await office.locator('input[name="recruitment-status"][value="Waitlist"]').click();
      await office.getByTestId("input-c3-recruitment-date-manual").fill("25-Nov-2026");
      const [response]=await Promise.all([office.waitForResponse(r=>r.url().endsWith(`/candidates/${candidate}/decision`)&&r.request().method()==="PUT"),office.getByTestId("button-save-approval").click()]);
      expect(response.status()).toBe(200);await expect(office.getByText("C3 saved",{exact:true})).toBeVisible();
    }else if(decision[0].recruitment_status!=="Waitlist")throw Error("Do not overwrite an unexpected existing fixture decision.");
    await office.getByTestId("button-save-approval").scrollIntoViewIfNeeded();await capture(office,"09-c3-saved-without-c1-replay");
    report.historyBeforeSectionSaves=beforeHistory;
    report.historyAfterSectionSaves=(await pool.query("SELECT count(*)::int n FROM recruitment_c1_decision_history WHERE candidate_uuid=$1",[candidate])).rows[0].n;
    expect(report.historyAfterSectionSaves).toBe(beforeHistory);
    expect(report.writes.some(w=>/\/approvals(?:\/|$)/.test(w.path))).toBe(false);
  }
  await openC(office);
  await office.getByRole("button",{name:"Decision history",exact:true}).click();
  await expect(office.getByText("Decision cleared",{exact:true})).toBeVisible();await capture(office,"10-latest-cleared-with-retained-history");
  await office.setViewportSize({width:900,height:850});await capture(office,"07-narrow-part-c");
  report.history=(await pool.query("SELECT sequence_number,previous_decision,new_decision,actor_uuid,submitted_at FROM recruitment_c1_decision_history WHERE approval_uuid=$1 ORDER BY sequence_number",[current.approval_uuid])).rows;
  report.approvalsAfter=(await pool.query("SELECT id,approval_uuid,approver_uuid,decision_sequence FROM cand_approvals WHERE rec_can_uuid=$1 AND NOT is_deleted",[candidate])).rows;
  report.restored=true;
}catch(error){
  report.failure=error.message;
  if(office){await capture(office,"failure-office").catch(()=>{});await fs.writeFile(`${out}/failure-office.txt`,await office.locator("body").innerText().catch(()=>""));}
  if(admin)await capture(admin,"failure-admin").catch(()=>{});
  throw error;
}
finally{
  if(changed&&admin){
    // Restore through the same screen, never replace existing grants by SQL.
    try{
      await admin.goto(`${base}/admin`,{waitUntil:"domcontentloaded"});await admin.getByText("Access Control",{exact:true}).first().click();
      await admin.getByTestId(`role-item-${role}`).click();
      await expect(admin.getByTestId("access-control-page")).toHaveAttribute("data-section-permissions-ready","true");
      if(!await admin.getByTestId("recruitment-section-permissions").isVisible())await admin.getByTestId(`toggle-menu-${menu[0].muid}`).click();
      for(const tab of tabs)await admin.getByTestId(`checkbox-${tab.muid}-canedit`).check();
      for(const action of ["create","delete"])await admin.getByRole("checkbox",{name:`C1 — Approval ${action}`,exact:true}).check();
      const [response]=await Promise.all([
        admin.waitForResponse(r=>r.url().includes("/combined-permissions")&&r.request().method()==="PUT"),
        admin.getByTestId("button-save-access-control").click()]);
      expect(response.status()).toBe(200);report.restored=true;
    }catch(error){report.restoreFailure=error.message;}
  }
  report.finishedAt=new Date().toISOString();
  await fs.writeFile(`${out}/${readOnly?"read-only-report":sectionSaves?"section-saves-report":"report"}.json`,JSON.stringify(report,null,2));
  await browser?.close();await pool.end();
}
