// @vitest-environment node
import {beforeAll,afterAll,it,expect,vi} from "vitest";
import {Pool} from "pg";
import {randomUUID} from "node:crypto";
import {drizzle} from "drizzle-orm/node-postgres";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
const role=randomUUID(),user=randomUUID(),candidate=randomUUID(),second=randomUUID();
const roleName=`TEST ONLY remaining writes ${role}`,secret="synthetic-remaining-write-key";
let app:express.Express,userId:number;
let actorType="Office";
const created:string[]=[];
const families=[
  ["documents","cand_documents","doc_uuid","cand_documents_attachments"],
  ["visas","cand_visas","visa_uuid","cand_visas_attachments"],
  ["education","cand_education","edu_uuid","cand_education_attachments"],
  ["licenses","cand_licenses","lic_uuid","cand_licenses_attachments"],
  ["training","cand_training_courses","train_uuid","cand_training_attachments"],
  ["sea-service","cand_sea_service","sea_uuid","cand_sea_service_attachments"],
  ["additional-info","cand_additional_info","info_uuid","cand_additional_info_attachments"],
];
const call=(method:string,path:string,body:any={})=>(request(app) as any)[method](`/api/v2/recruitment${path}`)
  .set("Authorization",`Bearer ${jwt.sign({id:userId,userType:actorType,domain:"fixture.invalid"},secret)}`).send(body);
async function grants(create:boolean,edit:boolean,remove:boolean,destination=false){
  await pool.query(`UPDATE adm_roleaccess_ac a SET cancreate=$2,canedit=$3,candelete=$4
    FROM adm_menumaster_ac m WHERE a.menu_id=m.muid AND a.role_id=$1 AND m.name='In Progress'`,[role,create,edit,remove]);
  await pool.query(`UPDATE adm_roleaccess_ac a SET canedit=$2 FROM adm_menumaster_ac m
    WHERE a.menu_id=m.muid AND a.role_id=$1 AND m.name='Recruited'`,[role,destination]);
}
beforeAll(async()=>{
  await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')",[role,roleName]);
  userId=(await pool.query("INSERT INTO master_users(user_uuid,fullname,user_type,role) VALUES($1,'TEST ONLY remaining writer','Office',$2) RETURNING id",[user,roleName])).rows[0].id;
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,$1,muid,true,true,true,true FROM adm_menumaster_ac
    WHERE name=ANY($2::text[]) AND NOT is_deleted`,[role,["Recruitment","In Progress","Recruited","Waitlist","Rejected"]]);
  await pool.query("INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,status) VALUES($1,'TEST ONLY remaining','Screening'),($2,'TEST ONLY other','Screening')",[candidate,second]);
  vi.stubEnv("JWT_SECRET",secret);vi.stubEnv("AUTH_BYPASS","false");
  const {authMiddleware}=await import("../../server/middleware/authMiddleware");
  const {tenantConnectionManager}=await import("../../server/utils/tenantConnectionManager");
  const {default:routes}=await import("../../server/routes/v2/recruitment");
  const db=drizzle(pool);
  app=express();app.use(express.json());app.use(authMiddleware);
  app.use((_req,_res,next)=>tenantConnectionManager.tenantStorage.run({db,tenantId:"isolated-remaining-writes"},next));
  app.use("/api/v2/recruitment",routes);
});
afterAll(async()=>{
  await pool.query("DELETE FROM rec_candidate_screening WHERE rec_can_uuid=$1",[candidate]);
  await pool.query(`DELETE FROM cand_assigned_groups WHERE decision_uuid IN(SELECT decision_uuid FROM cand_recruitment_decision WHERE rec_can_uuid=$1)`,[candidate]);
  for(const table of ["cand_suitability_vessel_types","cand_suitability_fleet_groups"])
    await pool.query(`DELETE FROM ${table} WHERE suit_uuid IN(SELECT suit_uuid FROM cand_suitability WHERE rec_can_uuid=$1)`,[candidate]);
  for(const table of ["cand_approvals","cand_suitability","cand_recruitment_decision"])
    await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=$1`,[candidate]);
  for(const [,table,key,attachments] of families){
    await pool.query(`DELETE FROM ${attachments} WHERE ${key} IN(SELECT ${key} FROM ${table} WHERE rec_can_uuid=ANY($1::text[]))`,[[candidate,second]]);
    await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=ANY($1::text[])`,[[candidate,second]]);
  }
  for(const table of ["cand_children","cand_personal_details","cand_addresses","cand_family_info","cand_next_of_kin","cand_vessel_types_applied"])
    await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=ANY($1::text[])`,[[candidate,second]]);
  await pool.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=ANY($1::text[])",[[candidate,second,...created]]);
  await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1",[role]);
  await pool.query("DELETE FROM master_users WHERE user_uuid=$1",[user]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1",[role]);
  await pool.end();vi.unstubAllEnvs();
});
it("requires In Progress Create before manual creation and either import POST parses files",async()=>{
  await grants(false,true,true);
  expect((await call("post","/candidates",{firstName:"TEST ONLY forbidden"})).status).toBe(403);
  for(const action of ["validate","execute"])
    expect((await call("post",`/import/${action}`,{fileData:"malformed"})).status).toBe(403);
  await grants(true,false,false);
  const response=await call("post","/candidates",{firstName:"TEST ONLY permitted",status:"Applied"});
  expect(response.status,JSON.stringify(response.body)).toBe(201);
  created.push(response.body.recCanUuid);
});
it("requires both source and destination Edit, refusing the entire mixed PATCH",async()=>{
  await grants(true,true,true,false);
  const denied=await call("patch",`/candidates/${candidate}`,{status:"Recruited",firstName:"must not change"});
  expect(denied.status).toBe(403);
  expect((await pool.query("SELECT first_name,status FROM recruitment_candidates_v2 WHERE rec_can_uuid=$1",[candidate])).rows[0])
    .toEqual({first_name:"TEST ONLY remaining",status:"Screening"});
  await grants(true,true,true,true);
  expect((await call("patch",`/candidates/${candidate}`,{status:"Recruited"})).status).toBe(200);
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening' WHERE rec_can_uuid=$1",[candidate]);
});
it("uses Delete rather than Edit for candidate removal and rejects forged ownership",async()=>{
  await grants(true,true,false);
  expect((await call("delete",`/candidates/${second}`)).status).toBe(403);
  expect((await call("patch",`/candidates/${candidate}`,{recCanUuid:second})).status).toBe(403);
  await grants(false,false,true);
  expect((await call("delete",`/candidates/${second}`)).status).toBe(200);
  await pool.query("UPDATE recruitment_candidates_v2 SET is_deleted=false WHERE rec_can_uuid=$1",[second]);
});
for(const [family,table,key] of families)it(`authorizes ${family} and files by matching Part A actions before effects`,async()=>{
  await grants(false,true,false);
  expect((await call("post",`/candidates/${candidate}/${family}`,{})).status).toBe(403);
  await grants(true,false,false);
  const record=await call("post",`/candidates/${candidate}/${family}`,{});
  expect(record.status,JSON.stringify(record.body)).toBe(201);
  expect((await call("patch",`/${family}/${record.body.id}`,{sortOrder:7})).status).toBe(403);
  const parent=record.body[key.replace(/_([a-z])/g,(_m:string,c:string)=>c.toUpperCase())];
  const file={fileName:"TEST ONLY remaining.png",fileType:"image/png",
    fileData:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII="};
  await grants(false,true,true);
  expect((await call("post",`/${family}/${parent}/attachments`,file)).status).toBe(403);
  await grants(true,true,true);
  const uploaded=await call("post",`/${family}/${parent}/attachments`,file);
  expect(uploaded.status,JSON.stringify(uploaded.body)).toBe(201);
  expect((await call("patch",`/${family}/${record.body.id}`,{recCanUuid:second})).status).toBe(403);
  await grants(true,true,false);
  expect((await call("delete",`/${family}/attachments/${uploaded.body.id}`)).status).toBe(403);
  expect((await call("delete",`/${family}/${record.body.id}`)).status).toBe(403);
  await grants(false,false,true);
  expect((await call("delete",`/${family}/attachments/${uploaded.body.id}`)).status).toBe(200);
  expect((await call("delete",`/${family}/${record.body.id}`)).status).toBe(200);
  expect((await call("post",`/${family}/${parent}/attachments`,file)).status).toBe(403);
  expect((await pool.query(`SELECT is_deleted FROM ${table} WHERE id=$1`,[record.body.id])).rows[0].is_deleted).toBe(true);
});
it("refuses a mixed child replacement before adding or removing anything",async()=>{
  await grants(true,true,true);
  const child=await call("post",`/candidates/${candidate}/children`,{firstName:"TEST ONLY child"});
  expect(child.status).toBe(201);
  await grants(true,true,false);
  expect((await call("put",`/candidates/${candidate}/children`,[{firstName:"TEST ONLY replacement"}])).status).toBe(403);
  const current=(await pool.query("SELECT first_name FROM cand_children WHERE rec_can_uuid=$1 AND NOT is_deleted",[candidate])).rows;
  expect(current).toEqual([{first_name:"TEST ONLY child"}]);
});
it("lets a Part A denial narrow the matching action without changing its tab grant",async()=>{
  await grants(true,true,true);
  await pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,updated_by_uuid)
    VALUES($1,'recruitment.part_a','create',$2)`,[role,user]);
  try{expect((await call("post",`/candidates/${candidate}/documents`,{})).status).toBe(403);}
  finally{await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);}
});
it("keeps C1 decisions Office-only without adding tab Edit or trusting picked approver names",async()=>{
  await grants(true,true,true);
  const created=await call("post",`/candidates/${candidate}/approvals`,{approverUuid:"Legacy display text"});
  expect(created.status,JSON.stringify(created.body)).toBe(201);
  await grants(false,false,false);
  const decided=await call("patch",`/approvals/${created.body.id}`,{approvalResult:"Yes"});
  expect(decided.status,JSON.stringify(decided.body)).toBe(200);
  const mixed=await call("patch",`/approvals/${created.body.id}`,{approverUuid:"Changed name",approvalResult:"No"});
  expect(mixed.status).toBe(403);
  expect((await pool.query("SELECT approver_uuid,approval_result FROM cand_approvals WHERE id=$1",[created.body.id])).rows[0])
    .toEqual({approver_uuid:"Legacy display text",approval_result:"Yes"});
  try{
    await pool.query("UPDATE master_users SET user_type='Ship' WHERE user_uuid=$1",[user]);
    await pool.query("UPDATE adm_rolemaster_ac SET roletype='Ship' WHERE ruid=$1",[role]);actorType="Ship";
    expect((await call("patch",`/approvals/${created.body.id}`,{approvalResult:"No"})).status).toBe(403);
  }finally{
    actorType="Office";await pool.query("UPDATE master_users SET user_type='Office' WHERE user_uuid=$1",[user]);
    await pool.query("UPDATE adm_rolemaster_ac SET roletype='Office' WHERE ruid=$1",[role]);
  }
});
it("uses matching tab Create and Edit for C2/C3 rather than Part A denials",async()=>{
  await grants(false,true,true);
  for(const path of ["suitability","decision"])
    expect((await call("put",`/candidates/${candidate}/${path}`,{})).status).toBe(403);
  await grants(true,true,true);
  for(const path of ["suitability","decision"]){
    const result=await call("put",`/candidates/${candidate}/${path}`,{});
    expect(result.status,JSON.stringify(result.body)).toBe(200);
  }
  await grants(true,false,true);
  expect((await call("put",`/candidates/${candidate}/decision`,{recruitmentStatus:"Not recruited"})).status).toBe(403);
});
it("authorizes compliance before invocation and rolls back results after an in-flight grant loss",async()=>{
  const {screeningService}=await import("../../server/v2/recruitment/services/complianceScreeningService");
  const {screeningRepository}=await import("../../server/v2/recruitment/repositories/complianceScreeningRepository");
  const spy=vi.spyOn(screeningService,"screen");
  try{
    await grants(true,false,true);
    expect((await call("post",`/candidates/${candidate}/compliance-screening/screen`)).status).toBe(403);
    expect(spy).not.toHaveBeenCalled();
    await grants(true,true,true);
    spy.mockImplementationOnce(async()=>{
      await grants(true,false,true);
      const screening=await screeningRepository.upsert(candidate,{overallStatus:"PENDING"});
      return {screening,validationIssues:[]};
    });
    const result=await call("post",`/candidates/${candidate}/compliance-screening/screen`);
    expect(result.status).toBe(403);
    expect(result.body).not.toHaveProperty("screening");
    expect((await pool.query("SELECT id FROM rec_candidate_screening WHERE rec_can_uuid=$1",[candidate])).rows).toEqual([]);
  }finally{spy.mockRestore();}
});
