// @vitest-environment node
import {beforeAll,afterAll,beforeEach,it,expect,vi} from "vitest";
import {Pool} from "pg";
import {randomUUID} from "node:crypto";
import {drizzle} from "drizzle-orm/node-postgres";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import fs from "node:fs";
const schema=`partc_${randomUUID().replaceAll("-","")}`,role=randomUUID(),user=randomUUID(),other=randomUUID(),legacyCandidate=randomUUID();
let candidate=randomUUID();
const secret="synthetic-part-c-test-key",roleName=`TEST ONLY Part C ${role}`;
const admin=new Pool({connectionString:process.env.TEST_DATABASE_URL});
const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL,options:`-c search_path=${schema}`});
const otherSchema=`${schema}_other`;
const otherPool=new Pool({connectionString:process.env.TEST_DATABASE_URL,options:`-c search_path=${otherSchema}`});
let app:express.Express,userId:number,otherId:number;
let type="Office";
const call=(method:string,path:string,body:any={},id=userId)=>(request(app) as any)[method](`/api/v2/recruitment${path}`)
  .set("Authorization",`Bearer ${jwt.sign({id,userType:type,domain:"fixture.invalid"},secret)}`).send(body);
beforeAll(async()=>{
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await admin.query(`CREATE SCHEMA "${otherSchema}"`);
  for(const table of ["recruitment_candidates_v2","cand_approvals"])
    await admin.query(`CREATE TABLE "${otherSchema}"."${table}" (LIKE public."${table}" INCLUDING ALL)`);
  for(const table of ["master_users","adm_rolemaster_ac","adm_menumaster_ac","adm_roleaccess_ac","adm_recruitment_section_overrides",
    "recruitment_candidates_v2","cand_approvals","cand_suitability","cand_suitability_vessel_types","cand_suitability_fleet_groups",
    "cand_recruitment_decision","cand_assigned_groups","master_vessel_types","master_fleet_groups",
    "screening_b8_shortlisting","screening_b8_selected_approvers"])
    await admin.query(`CREATE TABLE "${schema}"."${table}" (LIKE public."${table}" INCLUDING ALL)`);
  await pool.query("INSERT INTO cand_approvals(approval_uuid,rec_can_uuid,approver_uuid) VALUES($1,$2,'Legacy name')",[randomUUID(),legacyCandidate]);
  await pool.query(fs.readFileSync("migrations/0279_recruitment_section_history.sql","utf8")
    .match(/CREATE OR REPLACE FUNCTION recruitment_screening_refuse_rewrite\(\)[\s\S]*?END \$\$;/)![0]);
  // Every connection sees the same private schema; all dependencies are local.
  const migrationClient=await pool.connect();
  try{
    await migrationClient.query(fs.readFileSync("migrations/0284_recruitment_part_c_identity.sql","utf8"));
    await migrationClient.query(fs.readFileSync("migrations/0285_recruitment_part_c_schema_check.sql","utf8"));
    await migrationClient.query(fs.readFileSync("migrations/0286_recruitment_c1_initial_decision_guard.sql","utf8"));
  }finally{migrationClient.release();}
  await pool.query(`INSERT INTO adm_menumaster_ac SELECT * FROM public.adm_menumaster_ac`);
  await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')",[role,roleName]);
  for(const uuid of [user,other]){
    const id=(await pool.query("INSERT INTO master_users(user_uuid,fullname,designation,role,user_type) VALUES($1,'TEST ONLY Part C','Fixture reviewer',$2,'Office') RETURNING id",[uuid,roleName])).rows[0].id;
    if(uuid===user)userId=id;else otherId=id;
  }
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,$1,muid,true,true,true,true FROM adm_menumaster_ac WHERE name IN('Recruitment','In Progress','Recruited','Waitlist','Rejected')`,[role]);
  await pool.query("INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,status) VALUES($1,'TEST ONLY Part C legacy','Screening')",[legacyCandidate]);
  vi.stubEnv("JWT_SECRET",secret);vi.stubEnv("AUTH_BYPASS","false");
  const {authMiddleware}=await import("../../server/middleware/authMiddleware");
  const {tenantConnectionManager}=await import("../../server/utils/tenantConnectionManager");
  const {default:routes}=await import("../../server/routes/v2/recruitment");
  app=express();app.use(express.json());app.use(authMiddleware);
  app.use((req,_res,next)=>tenantConnectionManager.tenantStorage.run({
    db:drizzle(req.headers["x-test-other-tenant"]?otherPool:pool),tenantId:schema},next));
  app.use("/api/v2/recruitment",routes);
});
beforeEach(async()=>{
  candidate=randomUUID();
  await pool.query("INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,status) VALUES($1,'TEST ONLY Part C','Screening')",[candidate]);
  type="Office";
  await pool.query("UPDATE master_users SET fullname='TEST ONLY Part C',designation='Fixture reviewer',user_type='Office',role=$1",[roleName]);
  await pool.query("UPDATE adm_rolemaster_ac SET assigned_role=$1,roletype='Office',is_deleted=false,is_active=true WHERE ruid=$2",[roleName,role]);
  await pool.query("DELETE FROM adm_recruitment_section_overrides");
  await pool.query("UPDATE adm_roleaccess_ac SET canview=true,cancreate=true,canedit=true,candelete=true");
});
afterAll(async()=>{vi.unstubAllEnvs();await Promise.all([pool.end(),otherPool.end()]);await admin.query(`DROP SCHEMA "${schema}" CASCADE; DROP SCHEMA "${otherSchema}" CASCADE`);await admin.end();});
async function deny(section:number,action:string){
  await pool.query("INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,updated_by_uuid) VALUES($1,$2,$3,$4)",[role,`recruitment.part_c.c${section}`,action,user]);
}
it("returns actual C1–C3 current-tab rights",async()=>{
  const r=await call("get",`/candidates/${candidate}/part-c/access`);
  expect(r.status).toBe(200);expect(r.body.rights).toHaveLength(3);expect(r.body.actorUuid).toBe(user);
});
for(const [section,path] of [[1,"approvals"],[2,"suitability"],[3,"decision"]] as const){
  it(`enforces C${section} View on its real read route`,async()=>{
    expect((await call("get",`/candidates/${candidate}/${path}`)).status).toBe(200);
    await deny(section,"view");
    expect((await call("get",`/candidates/${candidate}/${path}`)).status).toBe(403);
  });
}
it("refuses C2 creation before any effects when section Create is denied",async()=>{
  await deny(2,"create");
  expect((await call("put",`/candidates/${candidate}/suitability`,{})).status).toBe(403);
  expect((await pool.query("SELECT count(*)::int AS n FROM cand_suitability")).rows[0].n).toBe(0);
});
it("authorizes each action in mixed C2 relationship changes before effects",async()=>{
  const vt=randomUUID(),first=randomUUID(),second=randomUUID(),suit=randomUUID();
  await pool.query("INSERT INTO master_vessel_types(vt_uuid,vessel_type) VALUES($1,'Fixture type'),($2,'Fixture type 2')",[first,second]);
  await pool.query("INSERT INTO cand_suitability(suit_uuid,rec_can_uuid) VALUES($1,$2)",[suit,candidate]);
  await pool.query("INSERT INTO cand_suitability_vessel_types(svt_uuid,suit_uuid,vessel_type_uuid) VALUES($1,$2,$3)",[vt,suit,first]);
  await deny(2,"delete");
  const r=await call("put",`/candidates/${candidate}/suitability`,{vesselTypes:[{vesselTypeUuid:second}]});
  expect(r.status).toBe(403);
  expect((await pool.query("SELECT vessel_type_uuid FROM cand_suitability_vessel_types WHERE NOT is_deleted")).rows.map(r=>r.vessel_type_uuid)).toEqual([first]);
});
it("checks C2 View on a parent-ID child list",async()=>{
  const row=(await pool.query("INSERT INTO cand_suitability(suit_uuid,rec_can_uuid) VALUES($1,$2) RETURNING suit_uuid",[randomUUID(),candidate])).rows[0];
  await deny(2,"view");
  expect((await call("get",`/suitability/${row.suit_uuid}/vessel-types`)).status).toBe(403);
});
it("does not allow a terminal status update to bypass a C3 denial",async()=>{
  await deny(3,"edit");
  expect((await call("patch",`/candidates/${candidate}`,{status:"Recruited"})).status).toBe(403);
  expect((await pool.query("SELECT status FROM recruitment_candidates_v2 WHERE rec_can_uuid=$1",[candidate])).rows[0].status).toBe("Screening");
});
it("fails closed for unknown and deleted candidates",async()=>{
  expect((await call("get",`/candidates/${randomUUID()}/approvals`)).status).toBe(403);
  await pool.query("UPDATE recruitment_candidates_v2 SET is_deleted=true WHERE rec_can_uuid=$1",[candidate]);
  expect((await call("get",`/candidates/${candidate}/approvals`)).status).toBe(403);
  await pool.query("UPDATE recruitment_candidates_v2 SET is_deleted=false WHERE rec_can_uuid=$1",[candidate]);
});
it("does not allow a Vessel token to borrow an Office identity",async()=>{
  type="Ship";
  expect((await call("get",`/candidates/${candidate}/approvals`)).status).toBe(403);
});
async function assign(id=user){
  const r=await call("post",`/candidates/${candidate}/approvals`,{approverUuid:id});
  expect(r.status,JSON.stringify(r.body)).toBe(201);return r.body;
}
it("uses UUID picker identities and freezes assignment facts",async()=>{
  const options=await call("get",`/candidates/${candidate}/approvals/eligible-users`);
  expect(options.status).toBe(200);expect(options.body.map((u:any)=>u.uuid)).toContain(user);
  expect((await call("post",`/candidates/${candidate}/approvals`,{approverUuid:"TEST ONLY Part C"})).status).toBe(400);
  const a=await assign();
  expect(a.approverUuid).toBe(user);expect(a.assignedName).toBe("TEST ONLY Part C");
  expect(a.assignedDesignation).toBe("Fixture reviewer");
});
it("lets the exact assigned Office user decide with View but no Edit",async()=>{
  const a=await assign();
  await pool.query("UPDATE adm_roleaccess_ac SET canedit=false,cancreate=false,candelete=false");
  await deny(1,"edit");
  // The original PATCH spelling has exactly the same personal decision rule.
  const decided=await call("patch",`/approvals/${a.id}`,{approvalResult:"Yes",status:"Review Completed",comments:"First"});
  expect(decided.status,JSON.stringify(decided.body)).toBe(200);
  expect(decided.body.decisionByUuid).toBe(user);expect(decided.body.decisionByName).toBe("TEST ONLY Part C");
  expect(decided.body.decisionSequence).toBe(1);
});
it("retains every recording, change and clearing with exact previous/new values",async()=>{
  const a=await assign();
  for(const [approvalResult,comments] of [["Yes","first"],["No","changed"],[null,null]]){
    const r=await call("patch",`/approvals/${a.id}/decision`,{approvalResult,comments,status:approvalResult?"Review Completed":null});
    expect(r.status,JSON.stringify(r.body)).toBe(200);
  }
  const history=await call("get",`/candidates/${candidate}/approvals/${a.id}/history`);
  expect(history.status).toBe(200);expect(history.body).toHaveLength(3);
  expect(history.body.map((h:any)=>h.newDecision.approvalResult)).toEqual([null,"No","Yes"]);
  expect(history.body.map((h:any)=>h.previousDecision.approvalResult)).toEqual(["No","Yes",null]);
  expect(history.body[0].actorUuid).toBe(user);
  expect(history.body[1].newDecision.comments).toBe("changed");
  expect(history.body.map((h:any)=>h.newDecision.status)).toEqual(["Review Pending","Review Completed","Review Completed"]);
});
it("freezes decision facts independently of later master-name changes",async()=>{
  const a=await assign();
  expect((await call("patch",`/approvals/${a.id}/decision`,{approvalResult:"Yes"})).status).toBe(200);
  await pool.query("UPDATE master_users SET fullname='Changed master',designation='Changed designation' WHERE user_uuid=$1",[user]);
  const r=await call("get",`/candidates/${candidate}/approvals/${a.id}/history`);
  expect(r.body[0].actorName).toBe("TEST ONLY Part C");
  expect(r.body[0].actorDesignation).toBe("Fixture reviewer");
});
it.each(["Yes","Yes, Conditional","No"])("derives completed review for %s on both decision route spellings",async(approvalResult)=>{
  const a=await assign();
  for(const suffix of ["","/decision"]){
    const r=await call("patch",`/approvals/${a.id}${suffix}`,{
      approvalResult,comments:approvalResult==="Yes"?null:"A recorded condition or reason",status:"Review Pending",
    });
    expect(r.status,JSON.stringify(r.body)).toBe(200);
    expect(r.body.status).toBe("Review Completed");
  }
  const cleared=await call("patch",`/approvals/${a.id}/decision`,{
    approvalResult:null,comments:null,status:"Review Completed",
  });
  expect(cleared.status).toBe(200);
  expect(cleared.body.status).toBe("Review Pending");
  const history=(await call("get",`/candidates/${candidate}/approvals/${a.id}/history`)).body;
  expect(history.map((h:any)=>h.newDecision.status)).toEqual(["Review Pending","Review Completed","Review Completed"]);
  expect(history[0].previousDecision.approvalResult).toBe(approvalResult);
});
it.each(["Yes, Conditional","No"])("refuses %s without a nonblank comment before changing a decision or its history",async(approvalResult)=>{
  const a=await assign();
  for(const comments of [undefined,"","  \n "]){
    for(const suffix of ["","/decision"]){
      const r=await call("patch",`/approvals/${a.id}${suffix}`,{approvalResult,comments});
      expect(r.status).toBe(400);
      expect(r.body.message).toBe(approvalResult==="No"?"Please state the reason.":"Please state the condition");
    }
  }
  expect((await pool.query("SELECT approval_result,status,decision_sequence FROM cand_approvals WHERE id=$1",[a.id])).rows[0])
    .toEqual({approval_result:null,status:null,decision_sequence:0});
  expect((await call("get",`/candidates/${candidate}/approvals/${a.id}/history`)).body).toEqual([]);
});
it("refuses another person even with administration rights",async()=>{
  const a=await assign(other);
  expect((await call("patch",`/approvals/${a.id}/decision`,{approvalResult:"Yes"})).status).toBe(403);
  expect((await pool.query("SELECT count(*)::int AS n FROM recruitment_c1_decision_history WHERE approval_uuid=$1",[a.approvalUuid])).rows[0].n).toBe(0);
});
it("refuses forged mixed identity/decision fields before changing anything",async()=>{
  const a=await assign();
  expect((await call("patch",`/approvals/${a.id}`,{approverUuid:other,approvalResult:"Yes",decisionByUuid:other})).status).toBe(400);
  const db=(await pool.query("SELECT * FROM cand_approvals WHERE id=$1",[a.id])).rows[0];
  expect(db.approver_uuid).toBe(user);expect(db.approval_result).toBeNull();
});
it("does not let an administrator remove or reassign a recorded decision",async()=>{
  const a=await assign();
  expect((await call("patch",`/approvals/${a.id}/decision`,{approvalResult:"Yes"})).status).toBe(200);
  expect((await call("patch",`/approvals/${a.id}`,{approverUuid:other})).status).toBe(403);
  expect((await call("delete",`/approvals/${a.id}`)).status).toBe(403);
});
it("does not fabricate legacy history and explicitly replaces only a pending legacy assignment",async()=>{
  const legacy=(await pool.query("SELECT * FROM cand_approvals WHERE rec_can_uuid=$1",[legacyCandidate])).rows[0];
  expect((await call("get",`/candidates/${legacyCandidate}/approvals/${legacy.id}/history`)).body).toEqual([]);
  expect((await call("patch",`/approvals/${legacy.id}/decision`,{approvalResult:"Yes"})).status).toBe(403);
  const replacement=await call("post",`/candidates/${legacyCandidate}/approvals`,{approverUuid:user,replacesApprovalUuid:legacy.approval_uuid,replacementReason:"Verified explicit selection"});
  expect(replacement.status,JSON.stringify(replacement.body)).toBe(201);
  expect(replacement.body.replacesApprovalUuid).toBe(legacy.approval_uuid);
  expect((await pool.query("SELECT approver_uuid FROM cand_approvals WHERE id=$1",[legacy.id])).rows[0].approver_uuid).toBe("Legacy name");
});
it("allows history to View-only users, but not a C1 View denial or another candidate",async()=>{
  const a=await assign();
  expect((await call("patch",`/approvals/${a.id}/decision`,{approvalResult:"Yes"})).status).toBe(200);
  await pool.query("UPDATE adm_roleaccess_ac SET canedit=false,cancreate=false,candelete=false");
  expect((await call("get",`/candidates/${candidate}/approvals/${a.id}/history`,{},otherId)).body).toHaveLength(1);
  expect((await call("get",`/candidates/${legacyCandidate}/approvals/${a.id}/history`)).status).toBe(404);
  await deny(1,"view");
  expect((await call("get",`/candidates/${candidate}/approvals/${a.id}/history`)).status).toBe(403);
});
it("rolls back the decision if appending history fails",async()=>{
  const a=await assign();
  await pool.query(`CREATE FUNCTION reject_fixture_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture append rejected'; END $$;
    CREATE TRIGGER fixture_reject BEFORE INSERT ON recruitment_c1_decision_history FOR EACH ROW EXECUTE FUNCTION reject_fixture_history()`);
  try{
    expect((await call("patch",`/approvals/${a.id}/decision`,{approvalResult:"Yes"})).status).toBe(500);
    const current=(await pool.query("SELECT approval_result,decision_sequence FROM cand_approvals WHERE id=$1",[a.id])).rows[0];
    expect(current).toEqual({approval_result:null,decision_sequence:0});
  }finally{await pool.query("DROP TRIGGER fixture_reject ON recruitment_c1_decision_history; DROP FUNCTION reject_fixture_history()");}
});
it("serializes concurrent own decisions into a complete previous/new chain",async()=>{
  const a=await assign();
  const results=await Promise.all(["Yes","No"].map(approvalResult=>call("patch",`/approvals/${a.id}/decision`,{approvalResult,comments:"Concurrent decision reason"})));
  expect(results.map(r=>r.status)).toEqual([200,200]);
  const history=(await call("get",`/candidates/${candidate}/approvals/${a.id}/history`)).body;
  expect(history).toHaveLength(2);expect(history[0].previousDecision).toEqual(history[1].newDecision);
});
it("does not permit a stale decision after concurrent reassignment",async()=>{
  const a=await assign();
  const [decision,reassign]=await Promise.all([
    call("patch",`/approvals/${a.id}/decision`,{approvalResult:"Yes"}),
    call("patch",`/approvals/${a.id}`,{approverUuid:other}),
  ]);
  expect([decision.status,reassign.status].sort()).toEqual([200,403]);
  const db=(await pool.query("SELECT * FROM cand_approvals WHERE id=$1",[a.id])).rows[0];
  expect(db.approval_result==="Yes"?db.approver_uuid===user:db.approver_uuid===other).toBe(true);
});
it("preserves C1 history during unrelated C2 and C3 saves",async()=>{
  const a=await assign();
  expect((await call("patch",`/approvals/${a.id}/decision`,{approvalResult:"Yes"})).status).toBe(200);
  expect((await call("put",`/candidates/${candidate}/suitability`,{})).status).toBe(200);
  expect((await call("put",`/candidates/${candidate}/decision`,{recruitmentStatus:"Waitlist"})).status).toBe(200);
  expect((await call("get",`/candidates/${candidate}/approvals/${a.id}/history`)).body).toHaveLength(1);
});
it("reconciles B8 nominations only explicitly and with corresponding C1 rights",async()=>{
  await pool.query("INSERT INTO screening_b8_shortlisting(b8_uuid,rec_can_uuid,selected_approver_uuids) VALUES($1,$2,$3)",[randomUUID(),candidate,[user,other]]);
  expect((await call("get",`/candidates/${candidate}/approvals`)).body).toHaveLength(0);
  await deny(1,"create");
  expect((await call("post",`/candidates/${candidate}/approvals/reconcile-nominations`,{confirm:true})).status).toBe(403);
  await pool.query("DELETE FROM adm_recruitment_section_overrides");
  const r=await call("post",`/candidates/${candidate}/approvals/reconcile-nominations`,{confirm:true});
  expect(r.status,JSON.stringify(r.body)).toBe(200);expect(r.body.added).toBe(2);
});
it("preserves the named-admin fallback only for a genuinely empty assignment set",async()=>{
  expect((await call("post",`/candidates/${candidate}/approvals/no-assignee-decision`,{approvalResult:"Yes"})).status).toBe(403);
  await pool.query("UPDATE adm_rolemaster_ac SET assigned_role='Sail Admin' WHERE ruid=$1",[role]);
  await pool.query("UPDATE master_users SET role='Sail Admin'");
  const r=await call("post",`/candidates/${candidate}/approvals/no-assignee-decision`,{approvalResult:"Yes"});
  expect(r.status,JSON.stringify(r.body)).toBe(200);expect(r.body.decisionByUuid).toBe(user);
  expect((await call("post",`/candidates/${legacyCandidate}/approvals/no-assignee-decision`,{approvalResult:"Yes"})).status).toBe(403);
});
it("refuses unauthenticated C1 reads, decisions and nomination reconciliation",async()=>{
  for(const [method,path] of [["get",`/candidates/${candidate}/approvals`],["patch","/approvals/1/decision"],
    ["post",`/candidates/${candidate}/approvals/reconcile-nominations`]]){
    expect((await (request(app) as any)[method](`/api/v2/recruitment${path}`).send({approvalResult:"Yes"})).status).toBe(401);
  }
});
it("refuses another tenant's candidate and child decision without changing the owner",async()=>{
  const a=await assign();
  const token=jwt.sign({id:userId,userType:"Office",domain:"fixture.invalid"},secret);
  for(const [method,path] of [["get",`/candidates/${candidate}/approvals`],["patch",`/approvals/${a.id}/decision`]]){
    const r=await (request(app) as any)[method](`/api/v2/recruitment${path}`).set("Authorization",`Bearer ${token}`)
      .set("x-test-other-tenant","yes").send({approvalResult:"Yes"});
    expect(r.status).toBe(403);
  }
  expect((await pool.query("SELECT decision_sequence FROM cand_approvals WHERE id=$1",[a.id])).rows[0].decision_sequence).toBe(0);
});
it("refuses External actors and inactive roles even if tab grants exist",async()=>{
  const a=await assign();
  for(const category of ["External","Ship"]){
    await pool.query("UPDATE master_users SET user_type=$1",[category]);await pool.query("UPDATE adm_rolemaster_ac SET roletype=$1 WHERE ruid=$2",[category,role]);type=category;
    expect((await call("patch",`/approvals/${a.id}/decision`,{approvalResult:"Yes"})).status).toBe(403);
  }
  type="Office";await pool.query("UPDATE master_users SET user_type='Office'");
  await pool.query("UPDATE adm_rolemaster_ac SET roletype='Office',is_active=false WHERE ruid=$1",[role]);
  expect((await call("patch",`/approvals/${a.id}/decision`,{approvalResult:"Yes"})).status).toBe(403);
});
it("does not give Sail Admin another assigned person's decision",async()=>{
  const a=await assign(other);
  await pool.query("UPDATE adm_rolemaster_ac SET assigned_role='Sail Admin' WHERE ruid=$1",[role]);
  await pool.query("UPDATE master_users SET role='Sail Admin'");
  expect((await call("patch",`/approvals/${a.id}/decision`,{approvalResult:"Yes"})).status).toBe(403);
  expect((await call("post",`/candidates/${candidate}/approvals/no-assignee-decision`,{approvalResult:"Yes"})).status).toBe(403);
});
it("does not authorize a stale decision after a concurrent removal",async()=>{
  const a=await assign();
  const r=await Promise.all([call("delete",`/approvals/${a.id}`),call("patch",`/approvals/${a.id}/decision`,{approvalResult:"Yes"})]);
  expect(r.map(x=>x.status).sort()).toEqual([200,403]);
});
it("preserves assignment timestamps on administrative no-ops without Edit",async()=>{
  const a=await assign();
  await pool.query("UPDATE adm_roleaccess_ac SET canedit=false");
  const before=(await pool.query("SELECT row_to_json(a) AS value FROM cand_approvals a WHERE id=$1",[a.id])).rows[0].value;
  const r=await call("patch",`/approvals/${a.id}`,{approverUuid:user});
  expect(r.status).toBe(200);
  expect((await pool.query("SELECT row_to_json(a) AS value FROM cand_approvals a WHERE id=$1",[a.id])).rows[0].value).toEqual(before);
});
it("records a comment-only decision change without changing the existing result",async()=>{
  const a=await assign();
  expect((await call("patch",`/approvals/${a.id}/decision`,{approvalResult:"Yes",comments:"first"})).status).toBe(200);
  expect((await call("patch",`/approvals/${a.id}/decision`,{comments:"new comment"})).status).toBe(200);
  const r=(await call("get",`/candidates/${candidate}/approvals/${a.id}/history`)).body;
  expect(r).toHaveLength(2);expect(r[0].newDecision.approvalResult).toBe("Yes");expect(r[0].newDecision.comments).toBe("new comment");
});
