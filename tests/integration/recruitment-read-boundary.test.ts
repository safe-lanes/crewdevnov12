// @vitest-environment node
import {beforeAll,afterAll,afterEach,it,expect} from "vitest";
import {Pool} from "pg";
import {randomUUID} from "node:crypto";
import {drizzle} from "drizzle-orm/node-postgres";
import express from "express";
import request from "supertest";
import {recruitmentReadImpact} from "../../scripts/recruitment-read-access-check.mjs";
const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
const role=randomUUID(),user=randomUUID(),name=`TEST ONLY read boundary ${role}`;
const candidates=Array.from({length:6},()=>randomUUID());
const families=[
  ["documents","cand_documents","doc_uuid","cand_documents_attachments"],
  ["visas","cand_visas","visa_uuid","cand_visas_attachments"],
  ["education","cand_education","edu_uuid","cand_education_attachments"],
  ["licenses","cand_licenses","lic_uuid","cand_licenses_attachments"],
  ["training","cand_training_courses","train_uuid","cand_training_attachments"],
  ["sea-service","cand_sea_service","sea_uuid","cand_sea_service_attachments"],
  ["additional-info","cand_additional_info","info_uuid","cand_additional_info_attachments"],
];
const children:Record<string,{parent:string;file:string}>={};
let app:express.Express,id:number,actorType="Office";
const get=(path:string)=>request(app).get(`/api/v2/recruitment${path}`);
const deny=()=>pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,decision,updated_by_uuid)
  VALUES($1,'recruitment.part_a','view','deny',$2)`,[role,user]);
beforeAll(async()=>{
  await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')",[role,name]);
  id=(await pool.query("INSERT INTO master_users(user_uuid,fullname,role,user_type) VALUES($1,'TEST ONLY read actor',$2,'Office') RETURNING id",[user,name])).rows[0].id;
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,$1,muid,true,true,true,true FROM adm_menumaster_ac
    WHERE name=ANY($2::text[]) AND is_active AND NOT is_deleted`,[role,["Recruitment","In Progress","Recruited","Waitlist","Rejected"]]);
  for(const [i,status] of ["Applied","Recruited","Waitlisted","Rejected","unmapped","Applied"].entries())
    await pool.query(`INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,status,is_deleted)
      VALUES($1,$2,$3,$4)`,[candidates[i],`TEST ONLY private ${role} ${i}`,status,i===5]);
  for(const [family,table,key,files] of families){
    const parent=randomUUID(),file=randomUUID();children[family]={parent,file};
    await pool.query(`INSERT INTO ${table}(${key},rec_can_uuid) VALUES($1,$2)`,[parent,candidates[0]]);
    await pool.query(`INSERT INTO ${files}(att_uuid,${key},file_name,file_type,file_path)
      VALUES($1,$2,'TEST ONLY private.png','image/png',$3)`,[file,parent,
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII="]);
  }
  const {tenantConnectionManager}=await import("../../server/utils/tenantConnectionManager");
  const {default:routes}=await import("../../server/routes/v2/recruitment");
  const {default:reports}=await import("../../server/v2/reports/routes");
  app=express();app.use(express.json());const db=drizzle(pool);
  app.use((req,_res,next)=>{(req as any).user={id,userType:actorType};
    tenantConnectionManager.tenantStorage.run({db,tenantId:"read-boundary-test"},next);});
  app.use("/api/v2/recruitment",routes);app.use("/api/v2/reports",reports);
});
afterEach(async()=>{
  actorType="Office";
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Applied' WHERE rec_can_uuid=$1",[candidates[0]]);
  await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);
  await pool.query("UPDATE adm_roleaccess_ac SET canview=true WHERE role_id=$1",[role]);
  await pool.query("UPDATE master_users SET user_type='Office' WHERE id=$1",[id]);
  await pool.query("UPDATE adm_rolemaster_ac SET roletype='Office' WHERE ruid=$1",[role]);
});
afterAll(async()=>{
  for(const [,table,key,files] of families){
    await pool.query(`DELETE FROM ${files} WHERE ${key} IN(SELECT ${key} FROM ${table} WHERE rec_can_uuid=ANY($1::text[]))`,[candidates]);
    await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=ANY($1::text[])`,[candidates]);
  }
  await pool.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=ANY($1::text[])",[candidates]);
  await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1",[role]);
  await pool.query("DELETE FROM master_users WHERE id=$1",[id]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1",[role]);await pool.end();
});
it("keeps the earliest eligible crew pool without duplicates or denied Part A enrichment",async()=>{
  const crews=Array.from({length:3},()=>randomUUID());
  try{
    for(let n=0;n<crews.length;n++)await pool.query(`INSERT INTO crew_members_v2
      (crew_uuid,emp_no,first_name,source_rec_can_uuid,is_deleted) VALUES($1,$2,'TEST ONLY crew enrichment',$3,$4)`,
      [crews[n],`TEST-${crews[n]}`,candidates[0],[false,null,true][n]]);
    for(const [crew,poolName,deleted] of [
      [crews[2],"DELETED CREW",false],[crews[0],"DELETED PROFILE",true],
      [crews[1],"EARLIEST LIVE",null],[crews[0],"LATER LIVE",false],
    ])await pool.query(`INSERT INTO crew_personal_details(cpd_uuid,crew_uuid,crew_pool,is_deleted)
      VALUES($1,$2,$3,$4)`,[randomUUID(),crew,poolName,deleted]);
    const list=await get("/candidates");
    expect(list.status).toBe(200);
    const matches=list.body.filter((r:any)=>r.recCanUuid===candidates[0]);
    expect(matches).toHaveLength(1);expect(matches[0].crewPool).toBe("EARLIEST LIVE");
    expect((await get(`/candidates/${candidates[0]}`)).body.crewPool).toBe("EARLIEST LIVE");
    await deny();
    const withheld=(await get("/candidates")).body.find((r:any)=>r.recCanUuid===candidates[0]);
    expect(withheld.partAView).toBe(false);expect(withheld).not.toHaveProperty("crewPool");
  }finally{
    await pool.query("DELETE FROM crew_personal_details WHERE crew_uuid=ANY($1::text[])",[crews]);
    await pool.query("DELETE FROM crew_members_v2 WHERE crew_uuid=ANY($1::text[])",[crews]);
  }
});
it("filters collection/search in SQL by current tab, without leaking deleted or unmapped rows",async()=>{
  await pool.query(`UPDATE adm_roleaccess_ac a SET canview=false FROM adm_menumaster_ac m
    WHERE a.menu_id=m.muid AND a.role_id=$1 AND m.name IN('Recruited','Waitlist','Rejected')`,[role]);
  const list=await get("/candidates");
  expect(list.status,JSON.stringify(list.body)).toBe(200);
  const own=list.body.filter((r:any)=>candidates.includes(r.recCanUuid));
  expect(own.map((r:any)=>r.recCanUuid)).toEqual([candidates[0]]);
  expect((await get(`/candidates?search=${encodeURIComponent(role)}`)).body).toHaveLength(1);
  for(const c of candidates.slice(1))expect((await get(`/candidates/${c}`)).status).toBe(404);
});
it("returns only the routing envelope with Part A denied, while keeping permitted B/C accessible",async()=>{
  await deny();
  const core=await get(`/candidates/${candidates[0]}`);
  expect(core.body).toEqual({id:expect.any(Number),recCanUuid:candidates[0],status:"Applied",partAView:false});
  const list=await get("/candidates");
  for(const r of list.body)expect(Object.keys(r).sort()).toEqual(["id","partAView","recCanUuid","status"]);
  expect((await get(`/candidates?search=${role}`)).body).toEqual([]);
  expect((await get(`/candidates/${candidates[0]}/screening/access`)).body.rights.every((r:any)=>r.view)).toBe(true);
  expect((await get(`/candidates/${candidates[0]}/approvals`)).status).toBe(200);
});
it("withholds C3 recruitment dates in collection and individual responses independently of allowed Part A",async()=>{
  const decision=randomUUID();
  await pool.query(`INSERT INTO cand_recruitment_decision(decision_uuid,rec_can_uuid,recruitment_date)
    VALUES($1,$2,'2026-04-16')`,[decision,candidates[0]]);
  try{
    expect((await get(`/candidates/${candidates[0]}`)).body.recruitmentDate).toBe("2026-04-16");
    await pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,decision,updated_by_uuid)
      VALUES($1,'recruitment.part_c.c3','view','deny',$2)`,[role,user]);
    const detail=await get(`/candidates/${candidates[0]}`);
    expect(detail.status).toBe(200);expect(detail.body.partAView).toBe(true);
    expect(detail.body.firstName).toContain("TEST ONLY private");expect(detail.body.recruitmentDate).toBeNull();
    const list=await get("/candidates");
    expect(list.body.find((r:any)=>r.recCanUuid===candidates[0]).recruitmentDate).toBeNull();
    expect(JSON.stringify(list.body)).not.toContain("2026-04-16");
    expect((await get(`/candidates/${candidates[0]}/decision`)).status).toBe(403);
  }finally{await pool.query("DELETE FROM cand_recruitment_decision WHERE decision_uuid=$1",[decision]);}
});
it("retains the module boundary even when every current-tab View grant is present",async()=>{
  await pool.query(`UPDATE adm_roleaccess_ac a SET canview=false FROM adm_menumaster_ac m
    WHERE a.menu_id=m.muid AND a.role_id=$1 AND m.name='Recruitment'`,[role]);
  expect((await get("/candidates")).status).toBe(403);
  expect((await get(`/candidates/${candidates[0]}/documents`)).status).toBe(403);
});
it("uses persisted status after a candidate changes tabs, never the caller's old status",async()=>{
  await pool.query(`UPDATE adm_roleaccess_ac a SET canview=false FROM adm_menumaster_ac m
    WHERE a.menu_id=m.muid AND a.role_id=$1 AND m.name='Recruited'`,[role]);
  expect((await get(`/candidates/${candidates[0]}/documents`)).status).toBe(200);
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Recruited' WHERE rec_can_uuid=$1",[candidates[0]]);
  expect((await get(`/candidates/${candidates[0]}/documents?status=Applied`)).status).toBe(404);
  const listed=await get("/candidates");expect(listed.body.some((r:any)=>r.recCanUuid===candidates[0])).toBe(false);
});
it("refuses missing child/file owners and files belonging to a deleted candidate",async()=>{
  expect((await get(`/documents/${randomUUID()}/attachments`)).status).toBe(404);
  expect((await get(`/documents/attachments/${randomUUID()}/raw`)).status).toBe(404);
  const child=children.documents;
  await pool.query("UPDATE recruitment_candidates_v2 SET is_deleted=true WHERE rec_can_uuid=$1",[candidates[0]]);
  try{
    expect((await get(`/documents/${child.parent}/attachments`)).status).toBe(404);
    expect((await get(`/documents/attachments/${child.file}/raw`)).status).toBe(404);
  }finally{await pool.query("UPDATE recruitment_candidates_v2 SET is_deleted=false WHERE rec_can_uuid=$1",[candidates[0]]);}
});
for(const path of ["vessel-types","personal-details","address","family-info","children","next-of-kin",
  ...families.map(f=>f[0]),"compliance-screening","part-a/export"])it(`enforces Part A View for ${path}`,async()=>{
  await deny();const r=await get(`/candidates/${candidates[0]}/${path}`);
  expect(r.status).toBe(403);expect(JSON.stringify(r.body)).not.toContain("TEST ONLY private");
});
for(const [family] of families)it(`resolves ${family} parent/file owners and checks current-tab rights before bytes`,async()=>{
  const {parent,file}=children[family];
  const allowed=await get(`/${family}/${parent}/attachments`);
  expect(allowed.status,JSON.stringify(allowed.body)).toBe(200);
  const raw=await get(`/${family}/attachments/${file}/raw`);
  expect(raw.status,JSON.stringify(raw.body)).toBe(200);
  await pool.query(`UPDATE adm_roleaccess_ac a SET canview=false FROM adm_menumaster_ac m
    WHERE a.menu_id=m.muid AND a.role_id=$1 AND m.name='In Progress'`,[role]);
  expect((await get(`/${family}/${parent}/attachments?recCanUuid=${candidates[1]}`)).status).toBe(404);
  expect((await get(`/${family}/attachments/${file}/raw`)).status).toBe(404);
  await pool.query("UPDATE adm_roleaccess_ac SET canview=true WHERE role_id=$1",[role]);
  await deny();
  expect((await get(`/${family}/${parent}/attachments`)).status).toBe(403);
  expect((await get(`/${family}/attachments/${file}/raw`)).status).toBe(403);
});
for(const category of ["Ship","External"])it(`does not widen ${category} access`,async()=>{
  actorType=category;
  await pool.query("UPDATE master_users SET user_type=$2 WHERE id=$1",[id,category]);
  await pool.query("UPDATE adm_rolemaster_ac SET roletype=$2 WHERE ruid=$1",[role,category]);
  expect((await get("/candidates")).status).toBe(403);
  expect((await get(`/candidates/${candidates[0]}`)).status).toBe(403);
  expect((await request(app).post("/api/v2/reports/run").send({
    reportId:"rec-applications-by-source",page:1,pageSize:50,filters:{},
  })).status).toBe(403);
});
it("exports a fresh authorized Part A bundle and refuses it after the role changes",async()=>{
  const r=await get(`/candidates/${candidates[0]}/part-a/export`);
  expect(r.status,JSON.stringify(r.body)).toBe(200);
  expect(r.body.core.firstName).toContain(role);expect(r.body.documents).toHaveLength(1);
  await deny();expect((await get(`/candidates/${candidates[0]}/part-a/export`)).status).toBe(403);
});
it("scopes read-like report POST counts, fields and source grouping in SQL",async()=>{
  await deny();
  for(const reportId of ["rec-recruited","rec-applications-by-source","rec-document-pending"]){
    const r=await request(app).post("/api/v2/reports/run").send({reportId,page:1,pageSize:50,filters:{}});
    expect(r.status,JSON.stringify(r.body)).toBe(200);
    expect(JSON.stringify(r.body.rows)).not.toContain("TEST ONLY");
    if(reportId==="rec-recruited")for(const row of r.body.rows){expect(row.name).toBeNull();expect(row.fileNo).toBeNull();}
    if(reportId==="rec-document-pending"){expect(r.body.rows).toEqual([]);expect(r.body.total).toBe(0);}
  }
});
it("reports legacy decisions informationally, but flags an active undecided legacy row",()=>{
  const candidate={rec_can_uuid:"candidate",status:"Applied",is_deleted:false};
  const result=recruitmentReadImpact({roles:[],users:[],menus:[],grants:[],denials:[],candidates:[candidate],
    approvals:[{id:1,rec_can_uuid:"candidate",approver_uuid:"Legacy Name",approval_result:"Yes",status:"Review Pending"},
      {id:2,rec_can_uuid:"candidate",approver_uuid:"Legacy Name",approval_result:null}]});
  expect(result.legacy.count).toBe(2);
  expect(result.legacyNeedingVerifiedReplacement.map((r:any)=>r.id)).toEqual([2]);
  expect(result.legacy.rows[0].blocker).toBe(false);
});
