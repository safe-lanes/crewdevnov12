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
const created:string[]=[];
const call=(method:string,path:string,body:any={})=>(request(app) as any)[method](`/api/v2/recruitment${path}`)
  .set("Authorization",`Bearer ${jwt.sign({id:userId,userType:"Office",domain:"fixture.invalid"},secret)}`).send(body);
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
