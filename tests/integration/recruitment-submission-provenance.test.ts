// @vitest-environment node
import { beforeAll, afterAll, it, expect } from "vitest";
import { cleanupRecruitmentTestHistory } from "../helpers/recruitment-history-cleanup";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import express from "express";
import type { Server } from "node:http";

const pool = new Pool({connectionString:process.env.TEST_DATABASE_URL});
const candidate = randomUUID(), userUuid = randomUUID(), shipUuid = randomUUID();
const officeRole = randomUUID(), shipRole = randomUUID();
const officeRoleName = `TEST ONLY provenance office ${officeRole}`;
const shipRoleName = `TEST ONLY provenance vessel ${shipRole}`;
const tables = ["screening_b1_initial","screening_b2_references","screening_b3_security",
  "screening_b4_certificates","screening_b5_tests","screening_b6_interviews","screening_b7_training","screening_b8_shortlisting"];
const secret = "isolated-test-only-recruitment-signing-key";
let server: Server, base: string, userId: number, shipId: number;
const token = (id: number, userType="Office") => jwt.sign({id,userType,domain:"test.invalid"},secret);
const request = (section: number, body: unknown, auth = token(userId)) => fetch(`${base}/candidates/${candidate}/screening/b${section}`,{
  method:"PUT",headers:{"Content-Type":"application/json",...(auth ? {Authorization:`Bearer ${auth}`} : {})},body:JSON.stringify(body),
});
const stored = async (section: number) => (await pool.query(`SELECT * FROM ${tables[section-1]} WHERE rec_can_uuid=$1`,[candidate])).rows[0];

beforeAll(async () => {
  await pool.query(`INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES
    ($1,$2,'Office'),($3,$4,'Ship')`, [officeRole,officeRoleName,shipRole,shipRoleName]);
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,$1,muid,true,true,true,true FROM adm_menumaster_ac
    WHERE name IN ('In Progress','Recruited','Waitlist','Rejected') AND NOT is_deleted`,[officeRole]);
  userId=(await pool.query(`INSERT INTO master_users(user_uuid,fullname,user_type,role,designation)
    VALUES($1,'Snapshot Tester','Office',$2,'Crew Executive') RETURNING id`,[userUuid,officeRoleName])).rows[0].id;
  shipId=(await pool.query(`INSERT INTO master_users(user_uuid,fullname,user_type,role,designation)
    VALUES($1,'Vessel Snapshot Tester','Ship',$2,'Master') RETURNING id`,[shipUuid,shipRoleName])).rows[0].id;
  await pool.query(`INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,family_name)
    VALUES($1,'TEST ONLY','Submission provenance')`,[candidate]);
  // This app uses the real JWT verification middleware: no AUTH_BYPASS.
  process.env.JWT_SECRET=secret;
  process.env.AUTH_BYPASS="false";
  const {authMiddleware}=await import("../../server/middleware/authMiddleware");
  const {default:routes}=await import("../../server/routes/v2/recruitment");
  const app=express();
  app.use(express.json());
  app.use(authMiddleware);
  app.use("/api/v2/recruitment",routes);
  server=app.listen(0,"127.0.0.1");
  await new Promise<void>(resolve=>server.once("listening",resolve));
  base=`http://127.0.0.1:${(server.address() as any).port}/api/v2/recruitment`;
});
afterAll(async () => {
  if(server) await new Promise<void>(resolve=>server.close(()=>resolve()));
  await cleanupRecruitmentTestHistory(pool,[candidate]);
  for(const table of tables) await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=$1`,[candidate]);
  await pool.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=$1",[candidate]);
  await pool.query("DELETE FROM master_users WHERE id=ANY($1::int[])",[[userId,shipId].filter(Boolean)]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=ANY($1::text[])",[[officeRole,shipRole]]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=ANY($1::text[])",[[officeRole,shipRole]]);
  await pool.end();
});

it.each(tables.map((_,i)=>i+1))("B%i captures server identity/time, freezes snapshots and preserves ordinary saves",async section=>{
  await pool.query("UPDATE master_users SET fullname='Snapshot Tester',designation='Crew Executive' WHERE id=$1",[userId]);
  const start=Date.now();
  const response=await request(section,{submitSection:true});
  expect(response.status,await response.clone().text()).toBe(200);
  const stamp=await response.json();
  expect(stamp).toMatchObject({submittedByUuid:userUuid,submittedByName:"Snapshot Tester",submittedByDesignation:"Crew Executive"});
  expect(new Date(stamp.submittedAt).getTime()).toBeGreaterThanOrEqual(start-1000);
  expect(new Date(stamp.submittedAt).getTime()).toBeLessThanOrEqual(Date.now()+1000);
  await pool.query("UPDATE master_users SET fullname='Later name',designation='Later designation' WHERE id=$1",[userId]);
  expect((await request(section,{})).status).toBe(200);
  let row=await stored(section);
  expect(row.submitted_by_name).toBe("Snapshot Tester");
  expect(row.submitted_by_designation).toBe("Crew Executive");
  expect(row.submitted_at.toISOString()).toBe(stamp.submittedAt);
  // All eight requests still occur in the client fan-out; none may reset this stamp.
  for(let other=1;other<=8;other++) expect((await request(other,{submitSection:false})).status).toBe(200);
  row=await stored(section);
  expect(row.submitted_at.toISOString()).toBe(stamp.submittedAt);
  expect((await request(section,{submitSection:true})).status).toBe(200);
  row=await stored(section);
  expect(row.submitted_by_name).toBe("Later name");
  expect(row.submitted_by_designation).toBe("Later designation");
});

it.each(tables.map((_,i)=>i+1))("B%i refuses every forged identity/date alias without any write",async section=>{
  const original=await stored(section);
  for(const field of ["submittedByUuid","submittedByName","submittedByDesignation","submittedAt","submittedDate",
    "legacySubmittedBy","auditUserUuid","createdByUuid","updatedByUuid","createdAt","updatedAt",
    "submitted_by_uuid","submitted_by_name","submitted_by_designation","submitted_at","submitted_date","legacy_submitted_by",
    "audit_user_uuid","created_by_uuid","updated_by_uuid","created_at","updated_at"]){
    expect((await request(section,{[field]:"forged",submitSection:true})).status,field).toBe(400);
    expect((await request(section,{[field]:null})).status,field).toBe(400);
  }
  expect(await stored(section)).toEqual(original);
});

it.each(tables.map((_,i)=>i+1))("B%i retains legacy text/date through saves and verified resubmission",async section=>{
  await pool.query(`UPDATE ${tables[section-1]} SET legacy_submitted_by=$1,submitted_date=$2,
    submitted_by_uuid=NULL,submitted_by_name=NULL,submitted_by_designation=NULL,submitted_at=NULL WHERE rec_can_uuid=$3`,
    [" Original Legacy, Title ","13-Oct-2026",candidate]);
  expect((await request(section,{})).status).toBe(200);
  expect((await stored(section)).legacy_submitted_by).toBe(" Original Legacy, Title ");
  expect((await request(section,{submitSection:true})).status).toBe(200);
  expect(await stored(section)).toMatchObject({legacy_submitted_by:" Original Legacy, Title ",submitted_date:"13-Oct-2026",submitted_by_uuid:userUuid});
});

it("records missing designation without using role and refuses unverifiable identities",async()=>{
  await pool.query("UPDATE master_users SET designation='  ' WHERE id=$1",[userId]);
  expect((await (await request(1,{submitSection:true})).json()).submittedByDesignation).toBe("designation not recorded");
  expect((await request(1,{submitSection:true},token(2147483000))).status).toBe(403);
  expect((await request(1,{submitSection:true},token(userId,"Ship"))).status).toBe(403);
  await pool.query("UPDATE master_users SET user_uuid='invalid' WHERE id=$1",[userId]);
  expect((await request(1,{submitSection:true})).status).toBe(403);
  await pool.query("UPDATE master_users SET user_uuid=$1 WHERE id=$2",[shipUuid,userId]);
  expect((await request(1,{submitSection:true})).status).toBe(403);
  await pool.query("UPDATE master_users SET user_uuid=$1 WHERE id=$2",[userUuid,userId]);
});

it.each(tables.map((_,i)=>i+1))("B%i requires tab Edit and rejects ungranted vessel and unauthenticated callers",async section=>{
  expect((await request(section,{submitSection:true})).status).toBe(200);
  const ship=await request(section,{submitSection:true},token(shipId,"Ship"));
  expect(ship.status,await ship.clone().text()).toBe(403);
  expect((await stored(section)).submitted_by_uuid).toBe(userUuid);
  expect((await request(section,{submitSection:true},"")).status).toBe(401);
  expect((await request(section,{submitSection:true},"bad-token")).status).toBe(401);
});
