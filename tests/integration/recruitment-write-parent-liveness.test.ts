// @vitest-environment node
import {beforeAll,afterAll,afterEach,it,expect,vi} from "vitest";
import {Pool} from "pg";
import {randomUUID} from "node:crypto";
import {drizzle} from "drizzle-orm/node-postgres";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
const role=randomUUID(),user=randomUUID(),candidate=randomUUID(),other=randomUUID();
const child=randomUUID(),applied=randomUUID(),approval=randomUUID();
const roleName=`TEST ONLY liveness ${role}`,secret="synthetic-liveness-key";
let app:express.Express,userId:number,childId:number,appliedId:number,approvalId:number;
const families=[
  ["documents","cand_documents","doc_uuid","cand_documents_attachments"],
  ["visas","cand_visas","visa_uuid","cand_visas_attachments"],
  ["education","cand_education","edu_uuid","cand_education_attachments"],
  ["licenses","cand_licenses","lic_uuid","cand_licenses_attachments"],
  ["training","cand_training_courses","train_uuid","cand_training_attachments"],
  ["sea-service","cand_sea_service","sea_uuid","cand_sea_service_attachments"],
  ["additional-info","cand_additional_info","info_uuid","cand_additional_info_attachments"],
];
const parents=new Map<string,any>(),attachments=new Map<string,any>();
const call=(method:string,path:string,body:any={})=>(request(app) as any)[method](`/api/v2/recruitment${path}`)
  .set("Authorization",`Bearer ${jwt.sign({id:userId,userType:"Office",domain:"fixture.invalid"},secret)}`).send(body);
afterEach(()=>vi.restoreAllMocks());
beforeAll(async()=>{
  await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')",[role,roleName]);
  userId=(await pool.query("INSERT INTO master_users(user_uuid,fullname,user_type,role) VALUES($1,'TEST ONLY liveness','Office',$2) RETURNING id",[user,roleName])).rows[0].id;
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,$1,muid,true,true,true,true FROM adm_menumaster_ac
    WHERE name=ANY($2::text[]) AND NOT is_deleted`,[role,["Recruitment","In Progress","Recruited","Waitlist","Rejected"]]);
  await pool.query("INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,status) VALUES($1,'TEST ONLY live','Applied'),($2,'TEST ONLY other owner','Applied')",[candidate,other]);
  for(const [family,table,key,attTable] of families){
    const parent=(await pool.query(`INSERT INTO ${table}(${key},rec_can_uuid) VALUES($1,$2) RETURNING *`,[randomUUID(),candidate])).rows[0];
    parents.set(family,parent);
    const att=(await pool.query(`INSERT INTO ${attTable}(att_uuid,${key},file_name,file_path) VALUES($1,$2,'TEST ONLY metadata','test-only-never-unlink') RETURNING *`,
      [randomUUID(),parent[key]])).rows[0];
    attachments.set(family,att);
  }
  childId=(await pool.query("INSERT INTO cand_children(child_uuid,rec_can_uuid,first_name) VALUES($1,$2,'TEST ONLY child') RETURNING id",[child,candidate])).rows[0].id;
  appliedId=(await pool.query("INSERT INTO cand_vessel_types_applied(cvta_uuid,rec_can_uuid) VALUES($1,$2) RETURNING id",[applied,candidate])).rows[0].id;
  approvalId=(await pool.query(`INSERT INTO cand_approvals(approval_uuid,rec_can_uuid,approver_uuid,
    assigned_name,assigned_designation,assigned_at,assigned_by_uuid)
    VALUES($1,$2,$3::text,'TEST ONLY liveness','Fixture reviewer',now(),$3::uuid) RETURNING id`,[approval,candidate,user])).rows[0].id;
  vi.stubEnv("JWT_SECRET",secret);vi.stubEnv("AUTH_BYPASS","false");
  const {authMiddleware}=await import("../../server/middleware/authMiddleware");
  const {tenantConnectionManager}=await import("../../server/utils/tenantConnectionManager");
  const {default:routes}=await import("../../server/routes/v2/recruitment");
  const db=drizzle(pool);
  app=express();app.use(express.json());app.use(authMiddleware);
  app.use((_req,_res,next)=>tenantConnectionManager.tenantStorage.run({db,tenantId:"liveness-fixture"},next));
  app.use("/api/v2/recruitment",routes);
});
afterAll(async()=>{
  for(const [family,table,key,attTable] of families){
    await pool.query(`DELETE FROM ${attTable} WHERE id=$1`,[attachments.get(family)?.id??-1]);
    await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=$1`,[candidate]);
  }
  for(const table of ["cand_children","cand_vessel_types_applied","cand_approvals"])
    await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=$1`,[candidate]);
  await pool.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=ANY($1::text[])",[[candidate,other]]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1",[role]);
  await pool.query("DELETE FROM master_users WHERE user_uuid=$1",[user]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1",[role]);
  await pool.end();vi.unstubAllEnvs();
});
for(const [family,table,key,attTable] of families){
  it(`permits a real ${family} field change with matching Part A Edit`,async()=>{
    const parent=parents.get(family);
    const response=await call("patch",`/${family}/${parent.id}`,{sortOrder:2});
    expect(response.status,JSON.stringify(response.body)).toBe(200);
    expect((await pool.query(`SELECT sort_order FROM ${table} WHERE id=$1`,[parent.id])).rows[0].sort_order).toBe(2);
  });
  it(`refuses ${family} file removal through a deleted parent despite every grant`,async()=>{
    const {fileStorageService}=await import("../../server/v2/shared/fileStorageService");
    const unlink=vi.spyOn(fileStorageService,"deleteAttachment"),parent=parents.get(family),att=attachments.get(family);
    await pool.query(`UPDATE ${table} SET is_deleted=true WHERE id=$1`,[parent.id]);
    try{
      expect((await call("delete",`/${family}/attachments/${att.id}`)).status).toBe(403);
      expect(unlink).not.toHaveBeenCalled();
      expect((await pool.query(`SELECT is_deleted FROM ${attTable} WHERE id=$1`,[att.id])).rows[0].is_deleted).toBe(false);
    }finally{await pool.query(`UPDATE ${table} SET is_deleted=false WHERE id=$1`,[parent.id]);}
  });
  it(`refuses orphaned ${family} attachment removal without unlinking its stored path`,async()=>{
    const {fileStorageService}=await import("../../server/v2/shared/fileStorageService");
    const unlink=vi.spyOn(fileStorageService,"deleteAttachment"),uuid=randomUUID();
    const att=(await pool.query(`INSERT INTO ${attTable}(att_uuid,${key},file_name,file_path)
      VALUES($1,$2,'TEST ONLY orphan liveness','test-only-never-unlink') RETURNING *`,[uuid,randomUUID()])).rows[0];
    try{
      expect((await call("delete",`/${family}/attachments/${att.id}`)).status).toBe(403);
      expect(unlink).not.toHaveBeenCalled();
      expect((await pool.query(`SELECT att_uuid FROM ${attTable} WHERE att_uuid=$1`,[uuid])).rows).toHaveLength(1);
    }finally{await pool.query(`DELETE FROM ${attTable} WHERE att_uuid=$1`,[uuid]);}
  });
}
it("refuses lifecycle, profile and C1 decisions for a deleted candidate",async()=>{
  await pool.query("UPDATE recruitment_candidates_v2 SET is_deleted=true WHERE rec_can_uuid=$1",[candidate]);
  try{
    expect((await call("patch",`/candidates/${candidate}`,{firstName:"refused"})).status).toBe(403);
    expect((await call("post",`/candidates/${candidate}/documents`,{})).status).toBe(403);
    expect((await call("patch",`/approvals/${approvalId}`,{approvalResult:"Yes"})).status).toBe(403);
  }finally{await pool.query("UPDATE recruitment_candidates_v2 SET is_deleted=false WHERE rec_can_uuid=$1",[candidate]);}
});
it("refuses a mismatched candidate path for child and applied-vessel ID routes",async()=>{
  expect((await call("patch",`/candidates/${other}/children/${childId}`,{firstName:"refused"})).status).toBe(403);
  expect((await call("delete",`/candidates/${other}/children/${childId}`)).status).toBe(403);
  expect((await call("delete",`/candidates/${other}/vessel-types/${appliedId}`)).status).toBe(403);
  expect((await pool.query("SELECT first_name,is_deleted FROM cand_children WHERE child_uuid=$1",[child])).rows[0])
    .toEqual({first_name:"TEST ONLY child",is_deleted:false});
});
it("permits a child replacement with the matching actual-change right",async()=>{
  const response=await call("put",`/candidates/${candidate}/children`,[{childUuid:child,firstName:"TEST ONLY permitted replacement"}]);
  expect(response.status,JSON.stringify(response.body)).toBe(200);
  expect((await pool.query("SELECT first_name FROM cand_children WHERE child_uuid=$1",[child])).rows[0].first_name).toBe("TEST ONLY permitted replacement");
});
