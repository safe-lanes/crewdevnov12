// @vitest-environment node
import {beforeAll,afterAll,beforeEach,it,expect,vi} from "vitest";
import {Pool} from "pg";
import {randomUUID} from "node:crypto";
import {drizzle} from "drizzle-orm/node-postgres";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import fs from "node:fs";
const schema=`partc_${randomUUID().replaceAll("-","")}`,role=randomUUID(),user=randomUUID(),other=randomUUID(),candidate=randomUUID();
const secret="synthetic-part-c-test-key",roleName=`TEST ONLY Part C ${role}`;
const admin=new Pool({connectionString:process.env.TEST_DATABASE_URL});
const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL,options:`-c search_path=${schema}`});
let app:express.Express,userId:number,otherId:number;
let type="Office";
const call=(method:string,path:string,body:any={},id=userId)=>(request(app) as any)[method](`/api/v2/recruitment${path}`)
  .set("Authorization",`Bearer ${jwt.sign({id,userType:type,domain:"fixture.invalid"},secret)}`).send(body);
beforeAll(async()=>{
  await admin.query(`CREATE SCHEMA "${schema}"`);
  for(const table of ["master_users","adm_rolemaster_ac","adm_menumaster_ac","adm_roleaccess_ac","adm_recruitment_section_overrides",
    "recruitment_candidates_v2","cand_approvals","cand_suitability","cand_suitability_vessel_types","cand_suitability_fleet_groups",
    "cand_recruitment_decision","cand_assigned_groups","master_vessel_types","master_fleet_groups",
    "screening_b8_shortlisting","screening_b8_selected_approvers"])
    await admin.query(`CREATE TABLE "${schema}"."${table}" (LIKE public."${table}" INCLUDING ALL)`);
  await pool.query(fs.readFileSync("migrations/0279_recruitment_section_history.sql","utf8")
    .match(/CREATE OR REPLACE FUNCTION recruitment_screening_refuse_rewrite\(\)[\s\S]*?END \$\$;/)![0]);
  // Every connection sees the same private schema; all dependencies are local.
  const migrationClient=await pool.connect();
  try{
    await migrationClient.query(fs.readFileSync("migrations/0284_recruitment_part_c_identity.sql","utf8"));
    await migrationClient.query(fs.readFileSync("migrations/0285_recruitment_part_c_schema_check.sql","utf8"));
  }finally{migrationClient.release();}
  await pool.query(`INSERT INTO adm_menumaster_ac SELECT * FROM public.adm_menumaster_ac`);
  await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')",[role,roleName]);
  for(const uuid of [user,other]){
    const id=(await pool.query("INSERT INTO master_users(user_uuid,fullname,designation,role,user_type) VALUES($1,'TEST ONLY Part C','Fixture reviewer',$2,'Office') RETURNING id",[uuid,roleName])).rows[0].id;
    if(uuid===user)userId=id;else otherId=id;
  }
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,$1,muid,true,true,true,true FROM adm_menumaster_ac WHERE name IN('Recruitment','In Progress','Recruited','Waitlist','Rejected')`,[role]);
  await pool.query("INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,status) VALUES($1,'TEST ONLY Part C','Screening')",[candidate]);
  vi.stubEnv("JWT_SECRET",secret);vi.stubEnv("AUTH_BYPASS","false");
  const {authMiddleware}=await import("../../server/middleware/authMiddleware");
  const {tenantConnectionManager}=await import("../../server/utils/tenantConnectionManager");
  const {default:routes}=await import("../../server/routes/v2/recruitment");
  app=express();app.use(express.json());app.use(authMiddleware);
  app.use((_req,_res,next)=>tenantConnectionManager.tenantStorage.run({db:drizzle(pool),tenantId:schema},next));
  app.use("/api/v2/recruitment",routes);
});
beforeEach(async()=>{
  type="Office";
  await pool.query("DELETE FROM adm_recruitment_section_overrides");
  await pool.query("UPDATE adm_roleaccess_ac SET canview=true,cancreate=true,canedit=true,candelete=true");
});
afterAll(async()=>{vi.unstubAllEnvs();await pool.end();await admin.query(`DROP SCHEMA "${schema}" CASCADE`);await admin.end();});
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
  const row=(await pool.query("SELECT suit_uuid FROM cand_suitability WHERE rec_can_uuid=$1",[candidate])).rows[0];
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
