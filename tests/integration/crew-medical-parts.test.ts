// @vitest-environment node
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import express from "express";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
const holder = vi.hoisted(() => ({ db: null as any, scoped: null as any }));
vi.mock("@server/v2/db", () => ({ getDb: () => holder.scoped(holder.db) }));
import { crewWriteDb } from "../../server/v2/crew-pool/middleware/writeDbScope";
import { medicalReadScope, operationalFitnessVisible, withMedicalReadState, legacyMedicalColumns } from "../../server/v2/crew-pool/medicalReadScope";
import { roleMedicalPermissions } from "../../server/v2/crew-pool/medicalPermissions";
import { pgTable, text } from "drizzle-orm/pg-core";
import { medicalClinicalReference } from "../../server/v2/crew-pool/medicalClinicalReference";
import { crewWriteAccess } from "../../server/v2/crew-pool/middleware/writeAccess";
import { CrewMedicalRepository } from "../../server/v2/crew-pool/repositories/crewMedicalRepository";
import { crewAttachmentAccess } from "../../server/v2/shared/attachmentAccess";
import { writeMedicalDenials } from "../../server/v2/admin/services/medicalSectionGrants";
import { FITNESS_RESOURCE, CLINICAL_RESOURCE, DOCTOR_VISITS_RESOURCE } from "../../shared/crew-medical-permissions";
import { presentAccessAudit } from "../../shared/v2/admin/accessAuditPresentation";

const schema = `test_medical_parts_${randomUUID().replaceAll("-", "")}`;
const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
let server: any, base: string, effects = 0;
const actor = { masterUserId: 1, roleId: "office", roleName: "TEST ONLY Medical", userType: "Office", source: "fixture" };
const repo = new CrewMedicalRepository();
const legacyFixture = pgTable("test_f2_legacy_projection", {
  preJoiningMedicals:text("pre_joining_medicals"),
  doctorVisits:text("doctor_visits"),
});
async function request(path: string, method = "GET", body?: any, user = 1) {
  return fetch(`${base}/api/v2/crew-pool${path}`, {
    method, headers: { "Content-Type": "application/json", "x-fixture-user": String(user) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function deny(resource: string, action: string) {
  await pool.query(`INSERT INTO adm_crew_medical_overrides(role_id,resource_key,action,updated_by_uuid)
    VALUES('office',$1,$2,'1')`, [resource, action]);
}
beforeAll(async () => {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  for (const table of ["master_users", "master_vessels", "adm_rolemaster_ac", "adm_menumaster_ac", "adm_roleaccess_ac",
    "adm_access_control_audit", "crew_members_v2", "crew_pre_joining_medicals", "crew_medical_attachments",
    "crew_doctor_visits", "crew_doctor_visits_attachments"])
    await pool.query(`CREATE TABLE "${table}" (LIKE public."${table}" INCLUDING ALL)`);
  await pool.query(await fs.readFile("migrations/0289_crew_medical_overrides.sql", "utf8"));
  await pool.query(await fs.readFile("migrations/0290_crew_medical_override_check.sql", "utf8"));
  await pool.query(await fs.readFile("migrations/0291_crew_medical_doctor_visits.sql", "utf8"));
  await pool.query("CREATE TABLE test_f2_legacy_projection(pre_joining_medicals text,doctor_visits text)");
  await pool.query(`INSERT INTO test_f2_legacy_projection VALUES($1,$2)`,
    ['[{"bp":"PRIVATE LEGACY BP","expiry":"2027-12-31"}]','[{"reason":"PRIVATE LEGACY VISIT"}]']);
  await pool.query(`INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype)
    VALUES('office','TEST ONLY Medical','Office'),('ship','TEST ONLY Vessel','Ship')`);
  await pool.query(`INSERT INTO master_users(id,user_uuid,fullname,user_type,role)
    VALUES(1,'medical-actor','TEST ONLY frozen actor','Office','TEST ONLY Medical'),
    (2,'medical-ship','TEST ONLY vessel actor','Ship','TEST ONLY Vessel')`);
  for (const name of ["CP Medical", "Crew Database", "Vessel", "Vessel Database"]) {
    await pool.query("INSERT INTO adm_menumaster_ac(muid,name,route) VALUES($1,$1,$2)", [name, `/fixture/${name}`]);
    for (const role of ["office", "ship"])
      await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
        VALUES($1,$2,$3,true,true,true,true)`, [randomUUID(), role, name]);
  }
  await pool.query(`INSERT INTO crew_members_v2(crew_uuid,emp_no,first_name)
    VALUES('crew-a','TEST-MED-A','TEST ONLY'),('crew-b','TEST-MED-B','TEST ONLY')`);
  await pool.query(`INSERT INTO crew_pre_joining_medicals(med_uuid,crew_uuid,bp,expiry_date)
    VALUES('med-a','crew-a','PRIVATE BP','2027-12-31'),('med-b','crew-b','OTHER BP','2027-12-31')`);
  await pool.query(`INSERT INTO crew_medical_attachments(att_uuid,med_uuid,file_name,file_data)
    VALUES('att-a','med-a','PRIVATE FILE.txt','PRIVATE BYTES')`);
  await pool.query(`INSERT INTO crew_doctor_visits(visit_uuid,crew_uuid,reason)
    VALUES('visit-a','crew-a','PRIVATE VISIT')`);
  await pool.query(`INSERT INTO crew_doctor_visits_attachments(att_uuid,visit_uuid,file_name,file_data)
    VALUES('visit-att-a','visit-a','PRIVATE VISIT.txt','PRIVATE VISIT BYTES')`);
  holder.db = drizzle(pool); holder.scoped = crewWriteDb;
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    const id = Number(req.headers["x-fixture-user"]);
    req.user = { id, userType: id === 2 ? "Ship" : "Office" }; next();
  });
  app.use(medicalReadScope);
  app.use("/api/v2/crew-pool", medicalClinicalReference, crewWriteAccess, crewAttachmentAccess);
  app.get("/api/v2/crew-pool/crew/:crewUuid/medicals", async (req, res) =>
    res.json(await repo.findMedicalsByCrewUuidWithAttachments(req.params.crewUuid)));
  app.get("/api/v2/crew-pool/crew/:crewUuid/doctor-visits", async (req, res) =>
    res.json(await repo.findVisitsByCrewUuidWithAttachments(req.params.crewUuid)));
  app.get("/api/v2/crew-pool/operational-expiry", (_req, res) =>
    res.json({ medicalExpiring: operationalFitnessVisible() ? "31-Dec-27" : "Restricted" }));
  app.use(async (req, res) => {
    effects++;
    if (req.method === "PATCH") {
      const row = await repo.updateMedical(req.params.medUuid ?? req.path.split("/")[7],
        req.body, crewWriteDb(holder.db));
      return res.json(row);
    }
    res.json({ reached: true });
  });
  // Explicit route keeps the test handler's UUID resolution identical to Express.
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterEach(async () => {
  await pool.query("DELETE FROM adm_crew_medical_overrides");
  await pool.query("DELETE FROM adm_access_control_audit");
  await pool.query("UPDATE adm_roleaccess_ac SET canview=true,cancreate=true,canedit=true,candelete=true");
  await pool.query("UPDATE crew_pre_joining_medicals SET bp='PRIVATE BP' WHERE med_uuid='med-a'");
});
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(resolve));
  await pool.end(); await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await admin.end();
});
it("projects Clinical data and files out of PostgreSQL for Fitness-only readers", async () => {
  await deny(CLINICAL_RESOURCE, "view");
  const response = await request("/crew/crew-a/medicals");
  expect(response.headers.get("x-medical-clinical")).toBe("Restricted");
  const rows = await response.json();
  expect(rows[0]).toMatchObject({ bp: null, expiryDate: "2027-12-31", attachments: null });
  expect(JSON.stringify(rows)).not.toContain("PRIVATE");
  const raw = await request("/medical/attachments/att-a/raw");
  expect(raw.status).toBe(403);
});
it("keeps clinical-only files and an opaque handle without exposing Fitness fields", async () => {
  await deny(FITNESS_RESOURCE, "view");
  const rows = await (await request("/crew/crew-a/medicals")).json();
  expect(rows[0]).toMatchObject({ medUuid: null, expiryDate: null, bp: "PRIVATE BP" });
  expect(rows[0].clinicalRef).toMatch(/^clinical:[a-f0-9]{32}$/);
  expect(rows[0].attachments[0].fileName).toBe("PRIVATE FILE.txt");
});
it("denies F2 rows and files without narrowing F1 Clinical details", async () => {
  await deny(DOCTOR_VISITS_RESOURCE, "view");
  const visits = await request("/crew/crew-a/doctor-visits");
  expect(visits.headers.get("x-medical-doctor-visits")).toBe("Restricted");
  expect(await visits.json()).toEqual([]);
  expect((await request("/doctor-visits/attachments/visit-att-a/raw")).status).toBe(403);
  const medicals = await (await request("/crew/crew-a/medicals")).json();
  expect(medicals[0].bp).toBe("PRIVATE BP");
  expect((await request("/medical/attachments/att-a/raw")).status).toBe(200);
});
it("keeps F2 rows and files available when only F1 Clinical details is denied", async () => {
  await deny(CLINICAL_RESOURCE, "view");
  const visits = await (await request("/crew/crew-a/doctor-visits")).json();
  expect(visits[0].reason).toBe("PRIVATE VISIT");
  expect(visits[0].attachments[0].fileName).toBe("PRIVATE VISIT.txt");
  expect((await request("/doctor-visits/attachments/visit-att-a/raw")).status).toBe(200);
});
it("checks every F2 matching write action before handler or attachment effects", async () => {
  for (const [action, method, path, body] of [
    ["create", "POST", "/crew/crew-a/doctor-visits", { reason: "changed" }],
    ["edit", "PATCH", "/crew/crew-a/doctor-visits/visit-a", { reason: "changed" }],
    ["delete", "DELETE", "/crew/crew-a/doctor-visits/visit-a", undefined],
    ["create", "POST", "/crew/crew-a/doctor-visits/visit-a/attachments", { fileName: "test.txt", fileData: "test" }],
    ["delete", "DELETE", "/crew/crew-a/doctor-visits/visit-a/attachments/visit-att-a", undefined],
  ] as const) {
    await pool.query("DELETE FROM adm_crew_medical_overrides");
    await deny(DOCTOR_VISITS_RESOURCE, action);
    const before = effects;
    expect((await request(path,method,body)).status).toBe(403);
    expect(effects).toBe(before);
  }
});
it("projects legacy doctorVisits independently in SQL and still rejects unknown F1 properties", async () => {
  await deny(DOCTOR_VISITS_RESOURCE,"view");
  let state = await roleMedicalPermissions(holder.db,"office");
  let rows = await withMedicalReadState(state,() => holder.db.select(legacyMedicalColumns(legacyFixture)).from(legacyFixture));
  expect(rows[0].doctorVisits).toBeNull();
  expect(JSON.parse(rows[0].preJoiningMedicals)[0].bp).toBe("PRIVATE LEGACY BP");
  await pool.query("DELETE FROM adm_crew_medical_overrides");
  await deny(CLINICAL_RESOURCE,"view");
  state = await roleMedicalPermissions(holder.db,"office");
  rows = await withMedicalReadState(state,() => holder.db.select(legacyMedicalColumns(legacyFixture)).from(legacyFixture));
  expect(JSON.parse(rows[0].doctorVisits)[0].reason).toBe("PRIVATE LEGACY VISIT");
  expect(JSON.parse(rows[0].preJoiningMedicals)[0].bp).toBeUndefined();
  await expect(pool.query("SELECT crew_medical_legacy_projection($1,true,true)",
    ['[{"unexpected":"PRIVATE"}]'])).rejects.toMatchObject({code:"P0001"});
});
it("saves all three leaf denials atomically with frozen F2 audit wording", async () => {
  const denies = [FITNESS_RESOURCE,CLINICAL_RESOURCE,DOCTOR_VISITS_RESOURCE]
    .map(resource => ({resource,action:"view" as const}));
  await expect(holder.db.transaction(async (tx: any) => {
    await writeMedicalDenials(tx,actor,"office",denies);
    throw new Error("fixture rollback");
  })).rejects.toThrow("fixture rollback");
  expect((await pool.query("SELECT * FROM adm_crew_medical_overrides")).rowCount).toBe(0);
  await holder.db.transaction((tx: any) => writeMedicalDenials(tx,actor,"office",denies));
  const entries = (await pool.query("SELECT * FROM adm_access_control_audit")).rows;
  expect(entries).toHaveLength(3);
  expect(entries.every(e => e.actor_display_name === "TEST ONLY frozen actor")).toBe(true);
  expect(entries.map(e => presentAccessAudit(e).sentence).join(" ")).toContain("F2 — Doctor visits");
});
it("refuses a mixed write and attachment side effect before reaching the handler", async () => {
  await deny(CLINICAL_RESOURCE, "edit");
  await deny(CLINICAL_RESOURCE, "create");
  const before = effects;
  expect((await request("/crew/crew-a/medicals/med-a", "PATCH", { expiryDate: "2028-01-01", bp: "changed" })).status).toBe(403);
  expect((await request("/crew/crew-a/medicals/med-a/attachments", "POST", { fileName: "x", fileUrl: "data:x" })).status).toBe(403);
  expect(effects).toBe(before);
  expect((await pool.query("SELECT expiry_date FROM crew_pre_joining_medicals WHERE med_uuid='med-a'")).rows[0].expiry_date).toBe("2027-12-31");
});
it("keeps Vessel operational expiry unaffected by CP Medical or a Fitness denial", async () => {
  await pool.query("UPDATE adm_roleaccess_ac SET canview=false WHERE menu_id='CP Medical'");
  expect(await (await request("/operational-expiry", "GET", undefined, 2)).json()).toEqual({ medicalExpiring: "31-Dec-27" });
  await pool.query(`INSERT INTO adm_crew_medical_overrides(role_id,resource_key,action,updated_by_uuid)
    VALUES('ship',$1,'view','1'),('office',$1,'view','1')`, [FITNESS_RESOURCE]);
  expect(await (await request("/operational-expiry", "GET", undefined, 2)).json()).toEqual({ medicalExpiring: "31-Dec-27" });
  expect(await (await request("/operational-expiry", "GET", undefined, 1)).json()).toEqual({ medicalExpiring: "31-Dec-27" });
  await pool.query("UPDATE adm_roleaccess_ac SET canview=true WHERE role_id='office' AND menu_id='CP Medical'");
  const crewRes = await request("/crew/crew-a/medicals", "GET", undefined, 1);
  expect(crewRes.headers.get("x-medical-fitness")).toBe("Restricted");
  expect((await crewRes.json())[0].expiryDate).toBeNull();
  await pool.query("DELETE FROM adm_crew_medical_overrides");
  await pool.query("UPDATE adm_roleaccess_ac SET canview=false WHERE role_id='ship' AND menu_id='Vessel Database'");
  expect(await (await request("/operational-expiry", "GET", undefined, 2)).json()).toEqual({ medicalExpiring: "Restricted" });
});
it("keeps ownership and the all-vessel write prohibition when Medical bits allow", async () => {
  expect((await request("/crew/crew-a/medicals/med-b", "PATCH", { bp: "changed" })).status).toBe(404);
  expect((await request("/crew/crew-a/medicals/med-a", "PATCH", { bp: "changed" }, 2)).status).toBe(403);
});
it("allows a Clinical-only edit through its handle without returning Fitness data", async () => {
  await deny(FITNESS_RESOURCE, "view");
  await deny(FITNESS_RESOURCE, "edit");
  const rows = await (await request("/crew/crew-a/medicals")).json();
  const response = await request(`/crew/crew-a/medicals/${encodeURIComponent(rows[0].clinicalRef)}`, "PATCH", { bp: "UPDATED CLINICAL" });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ medUuid: null, expiryDate: null, bp: "UPDATED CLINICAL" });
  expect((await pool.query("SELECT bp FROM crew_pre_joining_medicals WHERE med_uuid='med-a'")).rows[0].bp).toBe("UPDATED CLINICAL");
});
it("rolls back denials and their audit together and freezes labels on a successful save", async () => {
  await expect(holder.db.transaction(async (tx: any) => {
    await writeMedicalDenials(tx, actor, "office", [{ resource: CLINICAL_RESOURCE, action: "view" }]);
    throw new Error("fixture rollback");
  })).rejects.toThrow("fixture rollback");
  expect((await pool.query("SELECT * FROM adm_crew_medical_overrides")).rowCount).toBe(0);
  expect((await pool.query("SELECT * FROM adm_access_control_audit")).rowCount).toBe(0);
  await holder.db.transaction((tx: any) =>
    writeMedicalDenials(tx, actor, "office", [{ resource: CLINICAL_RESOURCE, action: "view" }]));
  const [entry] = (await pool.query("SELECT * FROM adm_access_control_audit")).rows;
  expect(entry.actor_display_name).toBe("TEST ONLY frozen actor");
  expect(entry.affected_role_name).toBe("TEST ONLY Medical");
  expect(presentAccessAudit(entry).sentence).toContain("Clinical details");
  expect(presentAccessAudit(entry).sentence).toContain("denied");
  await expect(pool.query(`INSERT INTO adm_crew_medical_overrides(role_id,resource_key,action,decision,updated_by_uuid)
    VALUES('office',$1,'edit','allow','1')`, [FITNESS_RESOURCE])).rejects.toMatchObject({ code: "23514" });
});
