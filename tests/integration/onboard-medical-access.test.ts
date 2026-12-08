// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import express from "express";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock("@server/v2/db", () => ({ getDb: () => holder.db }));
import { onboardMedical } from "../../server/v2/vessel/onboardMedical";
import { withoutVisitProvenance } from "../../server/v2/crew-pool/utils/visitProvenance";
import { crewMedicalService } from "../../server/v2/crew-pool/services/crewMedicalService";

const schema = `test_onboard_medical_${randomUUID().replaceAll("-", "")}`;
const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}`, max: 6 });
let server: any, base: string, visitId: string, attachmentId: string;
const menu = "a4790000-0000-4000-8000-000000000001";
async function request(path = "", method = "GET", body?: unknown, user = 1) {
  return fetch(`${base}/vessel-a/onboard-medical${path}`, {
    method,headers: { "Content-Type": "application/json", "x-user": String(user) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
beforeAll(async () => {
  if (process.env.TEST_DATABASE_VERIFIED !== "true") throw new Error("Isolated test database required.");
  await admin.query(`CREATE SCHEMA ${schema}`);
  for (const table of ["master_users", "master_vessels", "adm_rolemaster_ac", "adm_roleaccess_ac",
    "adm_menumaster_ac", "crew_members_v2", "crew_assignments", "crew_doctor_visits", "crew_doctor_visits_attachments",
    "adm_crew_medical_overrides"])
    await pool.query(`CREATE TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
  await pool.query("INSERT INTO adm_menumaster_ac(muid,name,route) VALUES('vessel-menu','Vessel','/vessel')");
  await pool.query(readFileSync("migrations/0287_vessel_onboard_medical.sql", "utf8"));
  await pool.query(readFileSync("migrations/0291_crew_medical_doctor_visits.sql", "utf8"));
  await pool.query(`INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype)
    VALUES('ship-role','Test Master','Ship'),('office-role','Test Office','Office')`);
  // The approved Stage 2 Office doorway additionally requires F2 View.
  // Vessel authority deliberately does not inherit this CP source.
  await pool.query("INSERT INTO adm_menumaster_ac(muid,name,route) VALUES('medical-menu','CP Medical','/fixture-medical')");
  await pool.query(`INSERT INTO master_vessels(id,vessel_uuid,vessel) VALUES(1,'vessel-a','TEST A'),(2,'vessel-b','TEST B')`);
  await pool.query(`INSERT INTO master_users(id,user_uuid,fullname,user_type,designation,role,vessel_ids) VALUES
    (1,'actor-ship','TEST Master','Ship','Master','Test Master','1'),
    (2,'actor-office','TEST Office','Office','Manager','Test Office','1'),
    (3,'actor-mismatch','TEST Wrong','Office','Master','Test Master','1')`);
  await pool.query(`INSERT INTO crew_members_v2(crew_uuid,emp_no,first_name,family_name) VALUES
    ('crew-a','TEST-A','TEST','Onboard'),('crew-b','TEST-B','TEST','Other vessel'),('crew-off','TEST-C','TEST','Signed off')`);
  await pool.query(`INSERT INTO crew_assignments(assign_uuid,crew_uuid,vessel_uuid,is_current,assignment_type,sign_on_date,sign_off_date)
    VALUES('assignment-a','crew-a','vessel-a',true,'OnBoard','2026-01-01',null),
    ('assignment-b','crew-b','vessel-b',true,'OnBoard','2026-01-01',null),
    ('assignment-off','crew-off','vessel-a',true,'OnBoard','2026-01-01','2026-01-02')`);
  await pool.query(`INSERT INTO crew_doctor_visits(visit_uuid,crew_uuid,visit_date,recording_origin,reason)
    VALUES('office-visit','crew-a','2026-01-04','office','TEST Office'),
    ('legacy-visit','crew-a','2026-01-05',null,'TEST Legacy'),
    ('old-visit','crew-a','2025-01-01',null,'TEST Earlier'),
    ('undated','crew-a','',null,'TEST No date')`);
  holder.db = drizzle(pool);
  const app = express(); app.use(express.json({ limit: "9mb" }));
  app.use((req: any, _res, next) => {
    const id = Number(req.headers["x-user"]);
    if (id) req.user = { id,userType: id === 1 ? "Ship" : "Office" };
    next();
  });
  app.use("/:vesselUuid/onboard-medical", onboardMedical);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await pool.end(); await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await admin.end();
});
it("registers a stable child resource with no grants, and refuses default/anonymous access", async () => {
  expect((await pool.query("SELECT parent_menu FROM adm_menumaster_ac WHERE muid=$1", [menu])).rows[0].parent_menu)
    .toBe("vessel-menu");
  expect(Number((await pool.query("SELECT count(*) FROM adm_roleaccess_ac")).rows[0].count)).toBe(0);
  expect((await request()).status).toBe(403);
  expect((await request("", "GET", undefined, 0)).status).toBe(403);
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
    VALUES('ship-grant','ship-role',$1,true,true,true,true),('office-grant','office-role',$1,true,true,true,true)`, [menu]);
});
it("requires Vessel View for Office medical reads and refuses mismatched classifications", async () => {
  expect((await request("", "GET", undefined, 2)).status).toBe(403);
  expect((await request("", "GET", undefined, 3)).status).toBe(403);
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview)
    VALUES('office-vessel','office-role','vessel-menu',true)`);
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview)
    VALUES('office-medical','office-role','medical-menu',true)`);
  expect((await request("", "GET", undefined, 2)).status).toBe(200);
  expect((await request("/crew/crew-a/visits/office-visit", "GET", undefined, 2)).status).toBe(200);
  // Office may open only the same active, non-deleted vessels as the Vessel list.
  await pool.query("UPDATE master_vessels SET is_active=false WHERE vessel_uuid='vessel-a'");
  expect((await request("", "GET", undefined, 2)).status).toBe(404);
  await pool.query("UPDATE master_vessels SET is_active=true WHERE vessel_uuid='vessel-a'");
  for (const [path, method] of [
    ["/crew/crew-a/visits", "POST"],
    ["/crew/crew-a/visits/office-visit", "PATCH"],
    ["/crew/crew-a/visits/office-visit", "DELETE"],
    ["/crew/crew-a/visits/office-visit/attachments", "POST"],
    ["/crew/crew-a/visits/office-visit/attachments/missing", "DELETE"],
  ]) expect((await request(path, method, {}, 2)).status).toBe(403);
  await pool.query("UPDATE adm_roleaccess_ac SET canview=false WHERE rauid='office-grant'");
  expect((await request("", "GET", undefined, 2)).status).toBe(403);
  await pool.query("UPDATE adm_roleaccess_ac SET canview=true WHERE rauid='office-grant'");
});
it("filters reads in SQL to current own-vessel assignment period and excludes undated/old visits", async () => {
  const response = await request(); expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.crew.map((c: any) => c.crewUuid)).toEqual(["crew-a"]);
  expect(body.visits.map((v: any) => v.visitUuid).sort()).toEqual(["legacy-visit", "office-visit"]);
  expect(body.visits.every((v: any) => !v.editableOrigin)).toBe(true);
  expect((await request("/crew/crew-a/visits/office-visit")).status).toBe(200);
  expect((await request("/crew/crew-a/visits/old-visit")).status).toBe(404);
  expect((await fetch(`${base}/vessel-b/onboard-medical`, { headers: { "x-user": "1" } })).status).toBe(403);
});
it("keeps Office and vessel Doctor Visits governed by Onboard Medical View independently of Crew Database F2 denials", async () => {
  await pool.query(`INSERT INTO adm_crew_medical_overrides(role_id,resource_key,action,updated_by_uuid)
    VALUES('office-role','crew_database.medical.doctor_visits','view','1'),
      ('ship-role','crew_database.medical.doctor_visits','view','1'),
      ('ship-role','crew_database.medical.fitness','view','1')`);
  try {
    expect((await request("", "GET", undefined, 2)).status).toBe(200);
    expect((await request("", "GET", undefined, 1)).status).toBe(200);
  } finally { await pool.query("DELETE FROM adm_crew_medical_overrides"); }
});
it("checks each matching action before effects, with View independently required", async () => {
  for (const action of ["canview", "cancreate"]) {
    await pool.query(`UPDATE adm_roleaccess_ac SET ${action}=false WHERE rauid='ship-grant'`);
    expect((await request("/crew/crew-a/visits", "POST", { visitDate: "2026-02-01" })).status).toBe(403);
    await pool.query(`UPDATE adm_roleaccess_ac SET ${action}=true WHERE rauid='ship-grant'`);
  }
  expect(Number((await pool.query("SELECT count(*) FROM crew_doctor_visits")).rows[0].count)).toBe(4);
});
it("records verified frozen onboard actor and assignment facts, not submitted identities", async () => {
  expect((await request("/crew/crew-a/visits", "POST", {
    visitDate: "2026-02-01",recordedByName: "FORGED",
  })).status).toBe(400);
  const response = await request("/crew/crew-a/visits", "POST", { visitDate: "2026-02-01",reason: "TEST Visit" });
  expect(response.status).toBe(201);
  const visit = await response.json(); visitId = visit.visitUuid;
  expect(visit).toMatchObject({ recordingOrigin: "onboard",recordedByUuid: "actor-ship",
    recordedByName: "TEST Master",recordedByDesignation: "Master",recordedAssignmentUuid: "assignment-a",
    recordedVesselUuid: "vessel-a",vessel: "TEST A" });
  expect(visit.recordedAt).toBeTruthy();
});
it("rejects cross-vessel/signed-off crew, impossible dates and earlier-contract dates", async () => {
  for (const crew of ["crew-b", "crew-off"])
    expect((await request(`/crew/${crew}/visits`, "POST", { visitDate: "2026-02-01" })).status).toBe(404);
  for (const date of ["2025-12-01", "2026-02-30", "2999-01-01"])
    expect((await request("/crew/crew-a/visits", "POST", { visitDate: date })).status).toBe(400);
});
it("keeps Office and legacy visits read-only, including attachment operations", async () => {
  for (const id of ["office-visit", "legacy-visit"]) {
    expect((await request(`/crew/crew-a/visits/${id}`, "PATCH", { reason: "WRONG" })).status).toBe(403);
    expect((await request(`/crew/crew-a/visits/${id}`, "DELETE")).status).toBe(403);
    expect((await request(`/crew/crew-a/visits/${id}/attachments`, "POST",
      { fileName: "x.pdf",fileData: "data:application/pdf;base64,JVBERi0xLjQK" })).status).toBe(403);
  }
});
it("checks Edit, refuses owner/provenance injection and preserves the original stamp", async () => {
  const path = `/crew/crew-a/visits/${visitId}`;
  await pool.query("UPDATE adm_roleaccess_ac SET canedit=false WHERE rauid='ship-grant'");
  expect((await request(path, "PATCH", { reason: "WRONG" })).status).toBe(403);
  await pool.query("UPDATE adm_roleaccess_ac SET canedit=true WHERE rauid='ship-grant'");
  expect((await request(path, "PATCH", { crewUuid: "crew-b" })).status).toBe(400);
  expect((await request(path, "PATCH", { recordedAt: "2020-01-01" })).status).toBe(400);
  const result = await request(path, "PATCH", { reason: "TEST Changed" });
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ reason: "TEST Changed",recordedByName: "TEST Master" });
});
it("authorises attachments before decoding, validates bytes and guards nested raw ownership", async () => {
  const path = `/crew/crew-a/visits/${visitId}/attachments`;
  await pool.query("UPDATE adm_roleaccess_ac SET cancreate=false WHERE rauid='ship-grant'");
  expect((await request(path, "POST", { fileName: "test.pdf",fileData: "bad" })).status).toBe(403);
  await pool.query("UPDATE adm_roleaccess_ac SET cancreate=true WHERE rauid='ship-grant'");
  expect((await request(path, "POST", { fileName: "test.pdf",fileData: "data:text/html;base64,PGh0bWw+" })).status).toBe(400);
  const added = await request(path, "POST", { fileName: "test.pdf",fileData: "data:application/pdf;base64,JVBERi0xLjQK" });
  expect(added.status).toBe(201); attachmentId = (await added.json()).attUuid;
  const raw = await request(`${path}/${attachmentId}/raw`);
  expect(raw.status).toBe(200); expect(await raw.text()).toContain("%PDF-1.4");
  expect((await request(`/crew/crew-a/visits/office-visit/attachments/${attachmentId}/raw`)).status).toBe(404);
  await pool.query("UPDATE adm_roleaccess_ac SET canview=false WHERE rauid='ship-grant'");
  expect((await request(`${path}/${attachmentId}/raw`)).status).toBe(403);
  await pool.query("UPDATE adm_roleaccess_ac SET canview=true WHERE rauid='ship-grant'");
});
it("refuses writes while a concurrent sign-off commits, without an orphan visit", async () => {
  const connection = await pool.connect();
  try {
    await connection.query("BEGIN");
    await connection.query("UPDATE crew_assignments SET sign_off_date='2026-02-01' WHERE assign_uuid='assignment-a'");
    const waiting = request("/crew/crew-a/visits", "POST", { visitDate: "2026-02-01",reason: "MUST NOT SAVE" });
    await connection.query("COMMIT");
    expect((await waiting).status).toBe(404);
    expect(Number((await pool.query("SELECT count(*) FROM crew_doctor_visits WHERE reason='MUST NOT SAVE'")).rows[0].count)).toBe(0);
  } finally { connection.release(); }
  expect((await request(`/crew/crew-a/visits/${visitId}/attachments/${attachmentId}/raw`)).status).toBe(404);
  await pool.query("UPDATE crew_assignments SET sign_off_date=null WHERE assign_uuid='assignment-a'");
});
it("checks Delete separately, then removes only the owned attachment and visit", async () => {
  const path = `/crew/crew-a/visits/${visitId}`;
  await pool.query("UPDATE adm_roleaccess_ac SET candelete=false WHERE rauid='ship-grant'");
  expect((await request(`${path}/attachments/${attachmentId}`, "DELETE")).status).toBe(403);
  expect((await request(path, "DELETE")).status).toBe(403);
  await pool.query("UPDATE adm_roleaccess_ac SET candelete=true WHERE rauid='ship-grant'");
  expect((await request(`${path}/attachments/wrong`, "DELETE")).status).toBe(404);
  expect((await request(`${path}/attachments/${attachmentId}`, "DELETE")).status).toBe(204);
  expect((await request(path, "DELETE")).status).toBe(204);
});
it("protects provenance from the existing Office update service too", async () => {
  expect(withoutVisitProvenance({ reason: "changed",recordingOrigin: "onboard",recordedByUuid: "forged" }))
    .toEqual({ reason: "changed" });
  const result = await crewMedicalService.updateVisit("office-visit", {
    reason: "TEST Office changed",recordingOrigin: "onboard",recordedByName: "FORGED",
  });
  expect(result).toMatchObject({ recordingOrigin: "office",recordedByName: null,reason: "TEST Office changed" });
});
