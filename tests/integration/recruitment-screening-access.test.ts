// @vitest-environment node
import { beforeAll, afterAll, it, expect, vi } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import express from "express";
import request from "supertest";
import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import { recruitmentTab, recruitmentStatusTabs, screeningParents, screeningChildren } from "../../shared/recruitment-screening-access.mjs";
import { STATUS_MAPPING } from "../../client/src/modules/recruitment/statusBuckets";
import { recruitmentAccessReport, IncompleteAccessReport } from "../../scripts/recruitment-production-access-check.mjs";
import { cleanupRecruitmentTestHistory } from "../helpers/recruitment-history-cleanup";

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const candidate = randomUUID(), second = randomUUID(), role = randomUUID(), user = randomUUID(), vesselRole = randomUUID(), vesselUser = randomUUID();
const roleName = `TEST ONLY screening editor ${role}`, vesselName = `TEST ONLY screening vessel ${vesselRole}`;
const secret = "synthetic-screening-authorization-secret";
const tabs = ["In Progress", "Recruited", "Waitlist", "Rejected"];
const statuses = ["Screening", "Recruited", "Waitlisted", "Rejected"];
const schema = `screening_${randomUUID().replaceAll("-", "")}`;
let app: express.Express, userId: number, vesselId: number, otherPool: Pool;
const parents: string[] = [], children = new Map<string, any>();
const token = (vessel = false) => jwt.sign({ id: vessel ? vesselId : userId, userType: vessel ? "Ship" : "Office", domain: "fixture.invalid" }, secret);
const req = (method: string, path: string, body: any = {}, vessel = false) =>
  (request(app) as any)[method.toLowerCase()](`/api/v2/recruitment${path}`).set("Authorization", `Bearer ${token(vessel)}`).send(method.toLowerCase()==="head"?undefined:body);
async function grants(tab: string | null, edit: boolean, create = edit, remove = edit) {
  await pool.query("UPDATE adm_roleaccess_ac SET canedit=false,cancreate=false,candelete=false WHERE role_id=$1", [role]);
  if (tab) await pool.query(`UPDATE adm_roleaccess_ac a SET canedit=$3,cancreate=$4,candelete=$5 FROM adm_menumaster_ac m
    WHERE a.menu_id=m.muid AND a.role_id=$1 AND m.name=$2`, [role, tab, edit, create, remove]);
}
beforeAll(async () => {
  await pool.query(`INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office'),($3,$4,'Ship')`,
    [role, roleName, vesselRole, vesselName]);
  userId = (await pool.query(`INSERT INTO master_users(user_uuid,fullname,user_type,role) VALUES($1,'TEST ONLY editor','Office',$2) RETURNING id`, [user, roleName])).rows[0].id;
  vesselId = (await pool.query(`INSERT INTO master_users(user_uuid,fullname,user_type,role) VALUES($1,'TEST ONLY vessel','Ship',$2) RETURNING id`, [vesselUser, vesselName])).rows[0].id;
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    SELECT gen_random_uuid()::text,$1,muid,true,(name<>'Recruitment'),(name<>'Recruitment'),(name<>'Recruitment') FROM adm_menumaster_ac
    WHERE name=ANY($2::text[]) AND NOT is_deleted`, [role, [...tabs, "Recruitment"]]);
  for (const id of [candidate, second])
    await pool.query(`INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,status) VALUES($1,'TEST ONLY screening','Screening')`, [id]);
  for (let n = 1; n <= 8; n++) {
    const parent = randomUUID(); parents.push(parent);
    await pool.query(`INSERT INTO ${screeningParents[n - 1]}(b${n}_uuid,rec_can_uuid) VALUES($1,$2)`, [parent, candidate]);
  }
  for (const child of screeningChildren) {
    const column = child.key === "id" ? "att_uuid" : child.key;
    const row = (await pool.query(`INSERT INTO ${child.table}(${column},b${child.section}_uuid) VALUES($1,$2) RETURNING *`,
      [randomUUID(), parents[child.section - 1]])).rows[0];
    children.set(child.table, row);
  }
  // A second tenant context with only its own candidate table; no public search_path fallback.
  await pool.query(`CREATE SCHEMA "${schema}"`);
  await pool.query(`CREATE TABLE "${schema}".recruitment_candidates_v2 (LIKE public.recruitment_candidates_v2 INCLUDING ALL)`);
  otherPool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
  vi.stubEnv("JWT_SECRET", secret); vi.stubEnv("AUTH_BYPASS", "false");
  const { authMiddleware } = await import("../../server/middleware/authMiddleware");
  const { default: routes } = await import("../../server/routes/v2/recruitment");
  const { tenantConnectionManager } = await import("../../server/utils/tenantConnectionManager");
  app = express(); app.use(express.json()); app.use(authMiddleware);
  app.get("/api/v2/fixture-b5-report",async(req,res,next)=>{
    try{
      const {b5VisibleStatuses}=await import("../../server/v2/recruitment/sectionReportAccess");
      const {recMedicalPendingReport}=await import("../../server/v2/reports/handlers/recruitment");
      const {recruitmentReadScope}=await import("../../server/v2/recruitment/remainingReadAccess");
      const statuses=await b5VisibleStatuses(req);
      res.json({...await recMedicalPendingReport.run({rank:String(req.query.rank),withinDays:30},{
        recruitmentB5Statuses:statuses,recruitmentReads:await recruitmentReadScope(req),page:1,pageSize:1,sort:null,
      }),fixtureStatuses:statuses});
    }catch(error){next(error);}
  });
  app.use((req, _res, next) => req.headers["x-other-fixture-tenant"]
    ? tenantConnectionManager.tenantStorage.run({ db: drizzle(otherPool), tenantId: "other-fixture" }, next) : next());
  app.use("/api/v2/recruitment", routes);
});

it("filters B5-derived report rows and totals before pagination using section and current-tab View",async()=>{
  const extra=randomUUID(),rank=`TEST ONLY report ${randomUUID()}`;
  const original=(await pool.query("SELECT status,rank_applied_for FROM recruitment_candidates_v2 WHERE rec_can_uuid=$1",[second])).rows[0];
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening',rank_applied_for=$2 WHERE rec_can_uuid=$1",[second,rank]);
  await pool.query("INSERT INTO recruitment_candidates_v2(rec_can_uuid,first_name,status,rank_applied_for) VALUES($1,'TEST ONLY report','Recruited',$2)",[extra,rank]);
  const run=()=>request(app).get("/api/v2/fixture-b5-report").query({rank}).set("Authorization",`Bearer ${token()}`);
  try{
    let result=await run();expect(result.status).toBe(200);expect(result.body.fixtureStatuses).toContain("Screening");expect(result.body.total).toBe(2);expect(result.body.rows).toHaveLength(1);
    await pool.query(`UPDATE adm_roleaccess_ac a SET canview=false FROM adm_menumaster_ac m
      WHERE a.role_id=$1 AND a.menu_id=m.muid AND m.name='In Progress'`,[role]);
    result=await run();expect(result.status).toBe(200);expect(result.body.total).toBe(1);expect(result.body.rows[0].name).toContain("TEST ONLY report");
    await pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,updated_by_uuid) VALUES($1,'recruitment.part_b.b5','view',$2)`,[role,user]);
    result=await run();expect(result.status).toBe(200);expect(result.body.total).toBe(0);expect(result.body.rows).toEqual([]);
  }finally{
    await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);
    await pool.query("UPDATE adm_roleaccess_ac SET canview=true WHERE role_id=$1",[role]);
    await pool.query("UPDATE recruitment_candidates_v2 SET status=$2,rank_applied_for=$3 WHERE rec_can_uuid=$1",[second,original.status,original.rank_applied_for]);
    await pool.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=$1",[extra]);
  }
});
afterAll(async () => {
  await otherPool?.end(); await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await cleanupRecruitmentTestHistory(pool,[candidate,second]);
  for (const child of [...screeningChildren].reverse())
    await pool.query(`DELETE FROM ${child.table} WHERE b${child.section}_uuid IN (
      SELECT b${child.section}_uuid FROM ${screeningParents[child.section-1]} WHERE rec_can_uuid=ANY($1::text[]))`, [[candidate,second]]);
  for (const table of screeningParents) await pool.query(`DELETE FROM ${table} WHERE rec_can_uuid=ANY($1::text[])`, [[candidate, second]]);
  await pool.query("DELETE FROM recruitment_candidates_v2 WHERE rec_can_uuid=ANY($1::text[])", [[candidate, second]]);
  await pool.query("DELETE FROM master_users WHERE user_uuid=ANY($1::text[])", [[user, vesselUser]]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=ANY($1::text[])", [[role, vesselRole]]);
  await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=ANY($1::text[])", [[role,vesselRole]]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=ANY($1::text[])", [[role, vesselRole]]);
  await pool.end(); vi.unstubAllEnvs();
});

it("uses the exact existing status buckets without inventing Draft or unknown mappings", () => {
  expect(Object.values(recruitmentStatusTabs)).toEqual(Object.values(STATUS_MAPPING));
  expect(recruitmentTab("Draft")).toBe("In Progress");
  for (const value of [null, "", "New unknown", " Screening "]) expect(recruitmentTab(value)).toBeNull();
});
it.each(screeningParents.flatMap((_, i) => tabs.map((tab, t) => ({ n: i + 1, tab, status: statuses[t] }))))(
  "B$n authorizes only current $tab Edit, not View, Create, another tab or an ungranted vessel", async ({ n, tab, status }) => {
    await pool.query("UPDATE recruitment_candidates_v2 SET status=$2 WHERE rec_can_uuid=$1", [candidate, status]);
    const path = `/candidates/${candidate}/screening/b${n}`;
    await grants(tab, false, true);
    expect((await req("PUT", path)).status).toBe(403);
    await grants(tabs.find(t => t !== tab)!, true);
    expect((await req("PUT", path, { role: "Super Admin", status: "Recruited" })).status).toBe(403);
    await grants(tab, true);
    const ok = await req("PUT", path); expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await req("PUT", path, {}, true)).status).toBe(403);
  });

it("refuses every inventoried mutation including alternate spellings before any child or file side effect", async () => {
  const { fileStorageService } = await import("../../server/v2/shared/fileStorageService");
  const write = vi.spyOn(fileStorageService, "writeAttachment");
  const remove = vi.spyOn(fileStorageService, "deleteAttachment");
  const source = readFileSync("server/routes/v2/recruitment.ts", "utf8");
  const routes = [...source.matchAll(/router\.(put|post|delete)\("([^"]+)",\s*(screeningB([1-8])Controller)\.(\w+)/g)]
    .filter(m => /^(upsert$|create|update|delete)/.test(m[5]));
  expect(routes.length).toBe(70);
  await grants(null, false);
  for (const m of routes) {
    const n = Number(m[4]);
    const path = m[2].replace(/:([A-Za-z0-9]+)/g, (_match, param) => {
      if (param === "recCanUuid") return candidate;
      if (param === `b${n}Uuid`) return parents[n - 1];
      const child = screeningChildren.find(c => c.section === n && c.param === param)!;
      return String(children.get(child.table)[child.key]);
    });
    const response = await req(m[1], path, { commentText: "must not write", fileName: "must-not-write.png",
      fileData: "data:image/png;base64,iVBORw0KGgo=", fileType: "image/png" });
    expect(response.status, `${m[1]} ${path}: ${JSON.stringify(response.body)}`).toBe(403);
  }
  for (const child of screeningChildren) {
    const original = children.get(child.table);
    const current = (await pool.query(`SELECT * FROM ${child.table} WHERE ${child.key}=$1`, [original[child.key]])).rows[0];
    expect(current).toEqual(original);
  }
  expect(write).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  write.mockRestore(); remove.mockRestore();
});

it("applies section narrowing to all 70 mutations even with valid tab Edit, before row/file effects", async()=>{
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening' WHERE rec_can_uuid=$1",[candidate]);
  await grants("In Progress",true);
  await pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,updated_by_uuid)
    SELECT $1,'recruitment.part_b.b'||n,action,'test fixture' FROM generate_series(1,8) n
    CROSS JOIN unnest(ARRAY['create','edit','delete']) action`,[role]);
  const {fileStorageService}=await import("../../server/v2/shared/fileStorageService");
  const write=vi.spyOn(fileStorageService,"writeAttachment"),remove=vi.spyOn(fileStorageService,"deleteAttachment");
  const hash=async()=> (await pool.query(`SELECT md5(string_agg(t::text,'' ORDER BY t::text)) AS hash FROM (
    ${[...screeningParents,...screeningChildren.map(c=>c.table),"recruitment_screening_section_state","recruitment_screening_submissions","recruitment_screening_submission_files"].map(t=>`SELECT row_to_json(r)::text AS t FROM ${t} r`).join(" UNION ALL ")}
  ) rows`)).rows[0].hash;
  const before=await hash();
  try {
    const routes=[...readFileSync("server/routes/v2/recruitment.ts","utf8").matchAll(/router\.(put|post|delete)\("([^"]+)",\s*screeningB([1-8])Controller\.(\w+)/g)]
      .filter(m=>/^(upsert$|create|update|delete)/.test(m[4]));
    expect(routes).toHaveLength(70);
    for(const m of routes){
      const n=Number(m[3]),path=m[2].replace(/:([A-Za-z0-9]+)/g,(_,p)=>{
        if(p==="recCanUuid")return candidate;if(p===`b${n}Uuid`)return parents[n-1];
        const c=screeningChildren.find(c=>c.section===n&&c.param===p)!;
        return String(children.get(c.table)[c.key]);
      });
      const response=await req(m[1],path,m[4]==="updateAggregate"?{answers:{},submitSection:true}:{});
      expect(response.status,`${m[1]} ${path}: ${JSON.stringify(response.body)}`).toBe(403);
    }
    expect(await hash()).toBe(before);expect(write).not.toHaveBeenCalled();expect(remove).not.toHaveBeenCalled();
  } finally {
    write.mockRestore();remove.mockRestore();
    await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);
  }
});

it("requires aggregate Create, Edit and Delete from actual comment deltas, not an omitted child list",async()=>{
  await grants("In Progress",true);
  const path=`/candidates/${candidate}/screening/b1/aggregate`;
  const comment=children.get("screening_b1_comments");
  for(const action of ["create","edit","delete"]){
    await pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,updated_by_uuid)
      VALUES($1,'recruitment.part_b.b1',$2,'test fixture')`,[role,action]);
    try {
      const comments=action==="create"?[{values:{fieldKey:"new",commentText:"new"}}]:
        action==="delete"?[]:[{id:comment.comment_uuid,values:{commentText:"changed"}}];
      expect((await req("PUT",path,{answers:{},comments})).status).toBe(403);
      expect((await req("PUT",path,{answers:{}})).status).toBe(200);
    } finally {await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);}
  }
});

it("filters legacy reads, summary, exports, raw bytes and the approver read POST by section View",async()=>{
  await grants("In Progress",true);
  await pool.query(`INSERT INTO adm_recruitment_section_overrides(role_id,resource_key,action,updated_by_uuid)
    SELECT $1,'recruitment.part_b.b'||n,'view','test fixture' FROM generate_series(1,8) n`,[role]);
  try {
    const routes=[...readFileSync("server/routes/v2/recruitment.ts","utf8").matchAll(/router\.get\("([^"]+)",\s*screeningB([1-8])Controller\.(\w+)/g)];
    expect(routes.length).toBeGreaterThan(30);
    for(const m of routes){
      const n=Number(m[2]),path=m[1].replace(/:([A-Za-z0-9]+)/g,(_,p)=>{
        if(p==="recCanUuid")return candidate;if(p===`b${n}Uuid`)return parents[n-1];
        const c=screeningChildren.find(c=>c.section===n&&(c.param===p||(p==="attUuid"&&c.key==="id")))!;
        return String(children.get(c.table)[p==="attUuid"?"att_uuid":c.key]);
      });
      expect((await req("GET",path)).status,path).toBe(403);
      expect((await req("HEAD",path)).status,path).toBe(403);
    }
    expect((await req("POST","/screening/b8/approver-details",{candidateUuid:candidate,userUuids:[user]})).status).toBe(403);
    expect((await req("GET",`/candidates/${candidate}/screening/summary`)).body).toEqual([]);
    const exported=await req("GET",`/candidates/${candidate}/screening/export`);
    expect(exported.status).toBe(200);expect(exported.body.sections).toEqual({});
    for(let n=1;n<=8;n++)for(const suffix of ["aggregate","history",`history/${randomUUID()}`,`history/${randomUUID()}/attachments/${randomUUID()}`])
      expect((await req("GET",`/candidates/${candidate}/screening/b${n}/${suffix}`)).status).toBe(403);
    // Blind Edit remains possible under the approved tab cap, but echoes no facts.
    const blind=await req("PUT",`/candidates/${candidate}/screening/b1`,{});
    expect(blind.status).toBe(200);expect(blind.body).toEqual({saved:true});
    await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1 AND resource_key='recruitment.part_b.b6'",[role]);
    const partial=await req("GET",`/candidates/${candidate}/screening/export`);
    expect(Object.keys(partial.body.sections)).toEqual(["6"]);
    expect((await req("GET",`/candidates/${candidate}/screening/summary`)).body.map((r:any)=>r.stage)).toEqual(["B6"]);
  } finally {await pool.query("DELETE FROM adm_recruitment_section_overrides WHERE role_id=$1",[role]);}
});

it("closes the direct-request legacy read gap without current-tab View and preserves Edit only responses",async()=>{
  await grants("In Progress",true);
  await pool.query(`UPDATE adm_roleaccess_ac a SET canview=false FROM adm_menumaster_ac m
    WHERE a.role_id=$1 AND a.menu_id=m.muid AND m.name='In Progress'`,[role]);
  try {
    expect((await req("GET",`/candidates/${candidate}/screening/b2`)).status).toBe(403);
    const blind=await req("PUT",`/candidates/${candidate}/screening/b2`,{});
    expect(blind.status).toBe(200);expect(blind.body).toEqual({saved:true});
  } finally {await pool.query("UPDATE adm_roleaccess_ac SET canview=true WHERE role_id=$1",[role]);}
});

it("preserves existing mutation response access for tab-View holders without widening module-guarded reads",async()=>{
  await grants("In Progress",true);
  await pool.query(`UPDATE recruitment_candidates_v2 SET status='Screening' WHERE rec_can_uuid=$1`,[candidate]);
  await pool.query(`UPDATE adm_roleaccess_ac a SET canview=false FROM adm_menumaster_ac m
    WHERE a.role_id=$1 AND a.menu_id=m.muid AND m.name='Recruitment'`,[role]);
  try{
    const saved=await req("put",`/candidates/${candidate}/screening/b1`,{});
    expect(saved.status).toBe(200);expect(saved.body.b1Uuid).toBe(parents[0]);
    expect((await req("get",`/candidates/${candidate}/screening/b1`)).status).toBe(403);
  }finally{
    await pool.query(`UPDATE adm_roleaccess_ac a SET canview=true FROM adm_menumaster_ac m
      WHERE a.role_id=$1 AND a.menu_id=m.muid AND m.name='Recruitment'`,[role]);
  }
});

it("denies reparenting, deleted, orphaned, unmapped and other-tenant records without changes", async () => {
  await grants("In Progress", true);
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening' WHERE rec_can_uuid=$1", [candidate]);
  const child = children.get("screening_b2_reference_items");
  expect((await req("PUT", `/screening/b2/items/${child.ref_uuid}`, { b2Uuid: randomUUID() })).status).toBe(403);
  expect((await req("PUT", `/screening/b2/items/${randomUUID()}`)).status).toBe(403);
  await pool.query("UPDATE screening_b2_reference_items SET is_deleted=true WHERE ref_uuid=$1", [child.ref_uuid]);
  expect((await req("PUT", `/screening/b2/items/${child.ref_uuid}`)).status).toBe(403);
  await pool.query("UPDATE screening_b2_reference_items SET is_deleted=false,b2_uuid=$2 WHERE ref_uuid=$1", [child.ref_uuid, randomUUID()]);
  expect((await req("PUT", `/screening/b2/items/${child.ref_uuid}`)).status).toBe(403);
  await pool.query("UPDATE screening_b2_reference_items SET b2_uuid=$2 WHERE ref_uuid=$1", [child.ref_uuid, parents[1]]);
  await pool.query("UPDATE screening_b2_references SET is_deleted=true WHERE b2_uuid=$1", [parents[1]]);
  expect((await req("PUT", `/screening/b2/items/${child.ref_uuid}`)).status).toBe(403);
  await pool.query("UPDATE screening_b2_references SET is_deleted=false WHERE b2_uuid=$1", [parents[1]]);
  await pool.query("UPDATE recruitment_candidates_v2 SET status='unmapped' WHERE rec_can_uuid=$1", [candidate]);
  expect((await req("PUT", `/screening/b2/items/${child.ref_uuid}`)).status).toBe(403);
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening',is_deleted=true WHERE rec_can_uuid=$1", [candidate]);
  expect((await req("PUT", `/candidates/${candidate}/screening/b1`)).status).toBe(403);
  await pool.query("UPDATE recruitment_candidates_v2 SET is_deleted=false WHERE rec_can_uuid=$1", [candidate]);
  const foreign = await request(app).put(`/api/v2/recruitment/candidates/${candidate}/screening/b1`)
    .set("Authorization", `Bearer ${token()}`).set("x-other-fixture-tenant", "1").send({});
  expect(foreign.status).toBe(403);
});

it("waits for a concurrent status change and checks the committed tab instead of a stale tab", async () => {
  await grants("In Progress", true);
  const lock = await pool.connect();
  try {
    await lock.query("BEGIN");
    await lock.query("UPDATE recruitment_candidates_v2 SET status='Recruited' WHERE rec_can_uuid=$1", [candidate]);
    let finished = false;
    const pending = req("PUT", `/candidates/${candidate}/screening/b1`).then((r: any) => { finished = true; return r; });
    // Observe the database wait, not a guessed sleep or a timeout/retry.
    for (let i = 0; i < 100; i++) {
      const waits = await pool.query(`SELECT 1 FROM pg_stat_activity WHERE datname=current_database()
        AND wait_event_type='Lock' AND query LIKE '%recruitment_candidates_v2%' AND pid<>pg_backend_pid()`);
      if (waits.rowCount) break;
      await new Promise(resolve => setImmediate(resolve));
      if (i === 99) throw Error("Expected screening candidate-lock wait was not observed");
    }
    expect(finished).toBe(false);
    await lock.query("COMMIT");
    const response = await pending;
    expect(response.status).toBe(403); expect(response.body.message).toContain("Recruited");
  } finally { await lock.query("ROLLBACK"); lock.release(); }
});

it("allows authorized child updates and file creation, while the approver-details POST stays a read", async () => {
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening' WHERE rec_can_uuid=$1", [candidate]);
  await grants("In Progress", true);
  const child = children.get("screening_b2_reference_items");
  const update = await req("PUT", `/screening/b2/items/${child.ref_uuid}`, { nameDesignation: "Authorized update" });
  expect(update.status, JSON.stringify(update.body)).toBe(200);
  expect((await pool.query("SELECT name_designation FROM screening_b2_reference_items WHERE ref_uuid=$1", [child.ref_uuid])).rows[0].name_designation).toBe("Authorized update");
  const response = await req("POST", `/screening/b1/${parents[0]}/attachments`, {
    fileName: "authorized-screening-fixture.png", fileType: "image/png",
    fileData: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=",
  });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  const storedFile = (await pool.query("SELECT file_path,att_uuid FROM screening_b1_attachments WHERE id=$1", [response.body.id])).rows[0];
  try {
    const open = await req("GET", `/screening/b1/attachments/${storedFile.att_uuid}/raw`);
    expect(open.status).toBe(200);
    expect(open.headers["content-type"]).toContain("image/png");
  } finally {
    const { fileStorageService } = await import("../../server/v2/shared/fileStorageService");
    await fileStorageService.deleteAttachment(storedFile.file_path);
  }
  await grants(null, false);
  // Empty selection is a real read and needs no Edit; non-empty selection has
  // an existing SQL-array binding defect, recorded separately rather than fixed here.
  const read = await req("POST", "/screening/b8/approver-details", { userUuids: [],candidateUuid:candidate });
  expect(read.status).toBe(200); expect(read.body).toEqual([]);
});

it("refuses additions with Edit but no tab Create, on direct and aggregate paths",async()=>{
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening' WHERE rec_can_uuid=$1",[candidate]);
  await grants("In Progress",true,false,true);
  const before=await screeningFingerprint();
  expect((await req("post",`/screening/b1/${parents[0]}/comments`,{commentText:"must not add"})).status).toBe(403);
  expect((await req("put",`/candidates/${candidate}/screening/b1/aggregate`,{
    answers:{},comments:[{values:{commentText:"must not add"}}]})).status).toBe(403);
  expect(await screeningFingerprint()).toBe(before);
});
it("refuses removals with Edit but no tab Delete, on direct and aggregate paths",async()=>{
  await grants("In Progress",true,true,false);
  const comment=children.get("screening_b1_comments");
  const before=await screeningFingerprint();
  expect((await req("delete",`/screening/b1/comments/${comment.comment_uuid}`)).status).toBe(403);
  expect((await req("put",`/candidates/${candidate}/screening/b1/aggregate`,{answers:{},comments:[]})).status).toBe(403);
  expect(await screeningFingerprint()).toBe(before);
});
it("allows Submit with Edit alone and no child additions or removals",async()=>{
  // The main candidate deliberately contains blank legacy attachment rows for
  // access-denial probes. Use a clean section for a successful retained snapshot.
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening' WHERE rec_can_uuid=$1",[second]);
  await grants("In Progress",true,false,false);
  const response=await req("put",`/candidates/${second}/screening/b2/aggregate`,{answers:{},submitSection:true});
  expect(response.status,JSON.stringify(response.body)).toBe(200);
  expect(response.body.parent.submittedByUuid).toBe(user);
  expect(response.body.history.entries).toHaveLength(1);
});
it("permits direct Create-only and Delete-only comment operations without a blanket Edit requirement",async()=>{
  await grants("In Progress",false,true,false);
  const created=await req("post",`/screening/b1/${parents[0]}/comments`,{commentText:"Create-only fixture"});
  expect(created.status,JSON.stringify(created.body)).toBe(201);
  await grants("In Progress",false,false,true);
  const removed=await req("delete",`/screening/b1/comments/${created.body.commentUuid}`);
  expect(removed.status,JSON.stringify(removed.body)).toBe(200);
  expect((await pool.query("SELECT is_deleted FROM screening_b1_comments WHERE comment_uuid=$1",[created.body.commentUuid])).rows[0].is_deleted).toBe(true);
});
it("classifies direct approver-selection additions and removals by Create and Delete rather than Edit",async()=>{
  await pool.query("UPDATE screening_b8_shortlisting SET selected_approver_uuids='{}' WHERE rec_can_uuid=$1",[candidate]);
  await grants("In Progress",false,true,false);
  const path=`/candidates/${candidate}/screening/b8`;
  const added=await req("put",path,{selectedApproverUuids:[user]});
  expect(added.status,JSON.stringify(added.body)).toBe(200);
  expect(added.body.selectedApproverUuids).toEqual([user]);
  await grants("In Progress",false,false,true);
  const removed=await req("put",path,{selectedApproverUuids:[]});
  expect(removed.status,JSON.stringify(removed.body)).toBe(200);
  expect(removed.body.selectedApproverUuids).toEqual([]);
});
it("refuses a mixed save missing Delete before any row, stamp, history or file effect",async()=>{
  await grants("In Progress",true,true,false);
  const {fileStorageService}=await import("../../server/v2/shared/fileStorageService");
  const write=vi.spyOn(fileStorageService,"writeAttachment"),remove=vi.spyOn(fileStorageService,"deleteAttachment");
  const before=await screeningFingerprint();
  try{
    const response=await req("put",`/candidates/${candidate}/screening/b3/aggregate`,{
      answers:{},submitSection:true,comments:[{values:{commentText:"new item omits the existing comment"}}],
      attachments:[{values:{fileName:"never-written.pdf",fileType:"application/pdf",fileSize:"9",fileData:"data:application/pdf;base64,JVBERi0xLjQK"}}]});
    expect(response.status).toBe(403);expect(response.body.message).toContain("Delete");
    expect(await screeningFingerprint()).toBe(before);
    expect(write).not.toHaveBeenCalled();expect(remove).not.toHaveBeenCalled();
  }finally{write.mockRestore();remove.mockRestore();}
});
it("allows a Create-only aggregate addition to create its empty parent container without requiring Edit",async()=>{
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Screening' WHERE rec_can_uuid=$1",[second]);
  await grants("In Progress",false,true,false);
  const response=await req("put",`/candidates/${second}/screening/b1/aggregate`,{
    answers:{},comments:[{values:{commentText:"Create-only aggregate fixture"}}]});
  expect(response.status,JSON.stringify(response.body)).toBe(200);
  expect(response.body.comments.some((c:any)=>c.commentText==="Create-only aggregate fixture")).toBe(true);
  expect(response.body.history.entries).toHaveLength(0);
});
async function screeningFingerprint(){
  const tables=[...screeningParents,...screeningChildren.map(c=>c.table),
    "recruitment_candidates_v2","recruitment_screening_section_state","recruitment_screening_submissions","recruitment_screening_submission_files"];
  return(await pool.query(`SELECT md5(string_agg(t,'' ORDER BY t)) AS hash FROM (
    ${tables.map(table=>`SELECT row_to_json(r)::text AS t FROM ${table} r`).join(" UNION ALL ")}
  ) snapshot`)).rows[0].hash;
}

it("produces the production report read-only, flags missing grants and identities, and counts unmapped candidates", async () => {
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Recruited' WHERE rec_can_uuid=$1", [candidate]);
  await grants("Recruited", true, false, false);
  await pool.query("UPDATE screening_b1_initial SET created_by_uuid=$2 WHERE rec_can_uuid=$1", [candidate, vesselUser]);
  await pool.query("UPDATE screening_b2_references SET updated_by_uuid='unknown-writer' WHERE rec_can_uuid=$1", [candidate]);
  await pool.query(`UPDATE screening_b3_security SET submitted_by_uuid=$2,submitted_at=now(),
    submitted_by_name='TEST ONLY verified',submitted_by_designation='Test role' WHERE rec_can_uuid=$1`, [candidate, user]);
  await pool.query("UPDATE recruitment_candidates_v2 SET status='Unmapped report fixture' WHERE rec_can_uuid=$1", [second]);
  const fingerprints = async () => {
    const result: Record<string, any> = {};
    for (const table of ["recruitment_candidates_v2","master_users","adm_rolemaster_ac","adm_roleaccess_ac","adm_menumaster_ac",
      ...screeningParents,...screeningChildren.map(c => c.table)]) {
      result[table] = (await pool.query(`SELECT count(*)::int AS count,
        md5(COALESCE(string_agg(row_to_json(t)::text,'' ORDER BY row_to_json(t)::text),'')) AS hash FROM "${table}" t`)).rows[0];
    }
    return result;
  };
  const before = await fingerprints();
  const client = await pool.connect();
  try {
    let rejected = false;
    const original = client.query.bind(client);
    const proxy = { query: async (...args: any[]) => {
      const result = await (original as any)(...args);
      if (String(args[0]).startsWith("BEGIN")) {
        await original("SAVEPOINT write_probe");
        try { await original("UPDATE master_users SET fullname=fullname WHERE false"); }
        catch (e: any) { expect(e.code).toBe("25006"); rejected = true; }
        await original("ROLLBACK TO SAVEPOINT write_probe");
      }
      return result;
    }};
    const report = await recruitmentAccessReport(proxy);
    expect(rejected).toBe(true); expect(report.readOnly).toBe(true);
    expect(report.roles.some((r: any) => r.ruid === vesselRole && !r.edit)).toBe(true);
    expect(report.statuses.reduce((n: number, s: any) => n + s.candidates, 0)).toBeGreaterThanOrEqual(2);
    expect(report.writerImpact.some((w: any) => w.pointer === vesselUser && w.reasons.includes("No Edit grant on Recruited"))).toBe(true);
    expect(report.writerImpact.some((w: any) => w.pointer === "unknown-writer" && w.reasons.includes("Writer identity missing or ambiguous"))).toBe(true);
    expect(report.writerImpact.some((w: any) => w.pointer === user && w.provenance === "verified server submission stamp" && w.result === "ALLOWED_BY_CURRENT_GRANT")).toBe(true);
    expect(report.unmappedStatuses.some((s: any) => s.status === "Unmapped report fixture" && s.candidates === 1)).toBe(true);
    expect(report.reviewRequired).toBe(true);
    expect(report.sectionCreateDeleteLosses.filter((change:any)=>change.roleId===role&&change.tab==="Recruited")
      .map((change:any)=>change.action).sort()).toEqual(["create","delete"]);
    expect(report.sectionCreateDeleteGains.filter((change:any)=>change.roleId===role)).toEqual([]);
    const missing = { query: async (query: string) => query.includes("information_schema.columns")
      ? { rows: [] } : original(query) };
    await expect(recruitmentAccessReport(missing)).rejects.toBeInstanceOf(IncompleteAccessReport);
  } finally { client.release(); }
  expect(await fingerprints()).toEqual(before);
});
