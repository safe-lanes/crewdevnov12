// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import express from "express";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
const holder = vi.hoisted(() => ({ db: null as any, scoped: null as any }));
vi.mock("@server/v2/db", () => ({ getDb: () => holder.scoped(holder.db) }));
import { crewWriteDb } from "../../server/v2/crew-pool/middleware/writeDbScope";
import { crewWriteAccess } from "../../server/v2/crew-pool/middleware/writeAccess";
import { crewFormWriteAccess } from "../../server/v2/crew-pool/middleware/formWriteAccess";
import { crewReactivationController } from "../../server/v2/crew-pool/controllers/crewReactivationController";
import { crewWriteFamilies, crewWriteMenus } from "../../shared/crew-write-policy.mjs";
import { sql } from "drizzle-orm";

const schema = `test_crew_write_${randomUUID().replaceAll("-", "")}`;
const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}`, max: 6 });
let server: any, realServer: any, base: string, realBase: string, effects = 0, formEffects = 0;
async function request(path: string, method = "PATCH", body: any = {}, user = 1) {
  return fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json", "x-fixture-user": String(user) },
    body: ["GET", "HEAD"].includes(method) ? undefined : JSON.stringify(body) });
}
beforeAll(async () => {
  await admin.query(`CREATE SCHEMA ${schema}`);
  const tables = new Set(["master_users", "adm_rolemaster_ac", "adm_roleaccess_ac", "adm_menumaster_ac", "adm_crew_medical_overrides",
    "crew_members_v2", "crew_personal_details", "crew_addresses", "crew_family_info", "crew_next_of_kin",
    "crew_vessel_types_applied", "vessel_planning_v2", ...Object.values(crewWriteFamilies).flatMap(f => [f.table, ...(f.attachment ? [f.attachment] : [])])]);
  for (const table of tables) await pool.query(`CREATE TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
  for (const [index, menu] of crewWriteMenus.entries()) {
    await pool.query("INSERT INTO adm_menumaster_ac(muid,name,route) VALUES($1,$2,$3)", [`menu${index}`, menu, `/fixture-${index}`]);
    await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit,candelete)
      VALUES($1,'office',$2,true,true,true,true),($3,'ship',$2,true,true,true,true)`,
    [randomUUID(), `menu${index}`, randomUUID()]);
  }
  await pool.query(`INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES
    ('office','Writer','Office'),('ship','Vessel writer','Ship'),('ship-mismatch','Vessel categorized office','Ship')`);
  await pool.query(`INSERT INTO master_users(id,user_uuid,fullname,user_type,role) VALUES
    (1,'writer','Fixture','Office','Writer'),(2,'ship','Fixture','Ship','Vessel writer'),
    (3,'mismatch','Fixture','Office','Vessel categorized office')`);
  await pool.query(`INSERT INTO crew_members_v2(crew_uuid,emp_no,first_name) VALUES
    ('crew-a','CW-A','Fixture'),('crew-b','CW-B','Fixture')`);
  for (const family of Object.values(crewWriteFamilies)) {
    const extra = family.table === "crew_assignments" ? ",assignment_type" : "";
    const value = extra ? ",'Planned'" : "";
    await pool.query(`INSERT INTO ${family.table}(${family.key},crew_uuid${extra}) VALUES($1,'crew-a'${value}),($2,'crew-b'${value})`,
      [`a-${family.key}`, `b-${family.key}`]);
    if (family.attachment) await pool.query(`INSERT INTO ${family.attachment}(att_uuid,${family.key}) VALUES($1,$2)`,
      [`a-${family.attachment}`, `a-${family.key}`]);
  }
  holder.db = drizzle(pool);
  holder.scoped = crewWriteDb;
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    const id = Number(req.headers["x-fixture-user"]);
    req.user = { id, userType: id === 2 ? "Ship" : "Office" }; next();
  });
  app.use(crewWriteAccess);
  app.post("/crew/:crewUuid/reactivate", crewReactivationController.reactivate);
  app.use(async (_req, res) => {
    // Handler effects stand for database/file persistence, reached only after
    // authorization. Also prove that the handler shares the locked transaction.
    effects++;
    await holder.scoped(holder.db).execute(sql`UPDATE crew_members_v2 SET middle_name='effect' WHERE crew_uuid='crew-a'`);
    res.json({ saved: true });
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const realApp = express();
  realApp.use(express.json());
  realApp.use((req: any, _res, next) => {
    const id = Number(req.headers["x-fixture-user"] || 1);
    req.user = { id, userType: id === 2 ? "Ship" : "Office" }; next();
  });
  for (const kind of ["briefing", "debriefing"] as const) realApp.use(`/api/v2/${kind}s`, crewFormWriteAccess(kind),
    (_req, res) => { formEffects++; res.json({ saved: true }); });
  const { default: routes } = await import("../../server/v2/crew-pool/routes");
  realApp.use(routes);
  realServer = realApp.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => realServer.once("listening", resolve));
  realBase = `http://127.0.0.1:${realServer.address().port}`;
});
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  if (realServer) await new Promise<void>(resolve => realServer.close(() => resolve()));
  await pool.end();
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.end();
});

it.each(Object.entries(crewWriteFamilies))("checks all three actions and persisted ownership for %s", async (name, config) => {
  const menu = crewWriteMenus.indexOf(config.menu);
  for (const [method, action, suffix] of [["POST", "cancreate", ""], ["PATCH", "canedit", `/a-${config.key}`],
    ["DELETE", "candelete", `/a-${config.key}`]]) {
    await pool.query(`UPDATE adm_roleaccess_ac SET ${action}=false WHERE role_id='office' AND menu_id=$1`, [`menu${menu}`]);
    const before = effects;
    expect((await request(`/crew/crew-a/${name}${suffix}`, method)).status).toBe(403);
    expect(effects).toBe(before);
    await pool.query(`UPDATE adm_roleaccess_ac SET ${action}=true WHERE role_id='office' AND menu_id=$1`, [`menu${menu}`]);
    expect((await request(`/crew/crew-a/${name}${suffix}`, method)).status).toBe(200);
  }
  const before = effects;
  expect((await request(`/crew/crew-b/${name}/a-${config.key}`)).status).toBe(404);
  expect((await request(`/crew/crew-a/${name}/a-${config.key}`, "PATCH", { crewUuid: "crew-b" })).status).toBe(403);
  expect(effects).toBe(before);
});

it.each(Object.entries(crewWriteFamilies).filter(([, f]) => f.attachment))("checks nested file ownership and actions for %s", async (name, config) => {
  const path = `/crew/crew-a/${name}/a-${config.key}/attachments`;
  const menu = `menu${crewWriteMenus.indexOf(config.menu)}`;
  const before = effects;
  expect((await request(`${path}/wrong-attachment`, "DELETE")).status).toBe(404);
  await pool.query("UPDATE adm_roleaccess_ac SET cancreate=false,candelete=false WHERE role_id='office' AND menu_id=$1", [menu]);
  try {
    expect((await request(path, "POST", { fileData: "must not be stored" })).status).toBe(403);
    expect((await request(`${path}/a-${config.attachment}`, "DELETE")).status).toBe(403);
    expect(effects).toBe(before);
  } finally {
    await pool.query("UPDATE adm_roleaccess_ac SET cancreate=true,candelete=true WHERE role_id='office' AND menu_id=$1", [menu]);
  }
});

it("refuses all vessel writes even with every stored action, including a vessel-classified Office identity", async () => {
  const before = effects;
  for (const user of [2, 3])
    for (const path of ["/crew", "/crew/with-data", "/crew/crew-a", "/crew/crew-a/personal",
      "/crew/crew-a/doctor-visits", "/crew/crew-a/training", "/import/attachments", "/import/execute",
      "/transfer/recruitment", "/crew/crew-a/reactivate"])
      expect((await request(path, path.endsWith("personal") ? "PUT" : "POST", {}, user)).status).toBe(403);
  expect(effects).toBe(before);
});

it("requires Delete for archive and soft-delete payloads, refusing the whole mixed request", async () => {
  await pool.query("UPDATE adm_roleaccess_ac SET candelete=false WHERE role_id='office'");
  const before = effects;
  try {
    expect((await request("/crew/crew-a/licenses/a-lic_uuid/archive")).status).toBe(403);
    expect((await request("/crew/crew-a/training/a-train_uuid", "PATCH", { certificateNo: "changed", isDeleted: true })).status).toBe(403);
    expect((await request("/crew/crew-a/licenses/a-lic_uuid", "PATCH", { archivedAt: "2026-12-01T00:00:00.000Z" })).status).toBe(403);
    expect(effects).toBe(before);
  } finally { await pool.query("UPDATE adm_roleaccess_ac SET candelete=true WHERE role_id='office'"); }
});

it("classifies singleton creation using the locked persisted state, not the HTTP verb", async () => {
  await pool.query("UPDATE adm_roleaccess_ac SET cancreate=false WHERE role_id='office' AND menu_id='menu0'");
  expect((await request("/crew/crew-a/address", "PUT")).status).toBe(403);
  await pool.query("INSERT INTO crew_addresses(addr_uuid,crew_uuid) VALUES('address-a','crew-a')");
  expect((await request("/crew/crew-a/address", "PUT")).status).toBe(200);
  await pool.query("UPDATE adm_roleaccess_ac SET cancreate=true WHERE role_id='office' AND menu_id='menu0'");
});

it("classifies photo addition, replacement and removal by matching action", async () => {
  const before = effects;
  await pool.query("UPDATE adm_roleaccess_ac SET cancreate=false,candelete=false WHERE role_id='office' AND menu_id='menu0'");
  try {
    expect((await request("/crew/crew-a", "PATCH", { uploadedPhoto: "new" })).status).toBe(403);
    await pool.query("UPDATE crew_members_v2 SET uploaded_photo='stored' WHERE crew_uuid='crew-a'");
    expect((await request("/crew/crew-a", "PATCH", { uploadedPhoto: null })).status).toBe(403);
    expect(effects).toBe(before);
    expect((await request("/crew/crew-a", "PATCH", { uploadedPhoto: "replacement" })).status).toBe(200);
  } finally {
    await pool.query("UPDATE adm_roleaccess_ac SET cancreate=true,candelete=true WHERE role_id='office' AND menu_id='menu0'");
    await pool.query("UPDATE crew_members_v2 SET uploaded_photo=NULL WHERE crew_uuid='crew-a'");
  }
});

it("closes every separate G-form mutation to vessel actors and requires its matching Office action before handlers", async () => {
  const operations = [
    ["POST", "/submissions", "cancreate"],
    ["PUT", "/submissions/fixture/part-a", "canedit"],
    ["PUT", "/submissions/fixture/part-c", "canedit"],
    ["PUT", "/submissions/fixture/sections/section/answers", "canedit"],
    ["POST", "/submissions/fixture/sections/section/submit", "canedit"],
    ["POST", "/submissions/fixture/sections/section/signature", "cancreate"],
    ["DELETE", "/submissions/fixture/sections/section/signature/officer", "candelete"],
  ];
  const before = formEffects;
  for (const kind of ["briefings", "debriefings"]) for (const [method, path, action] of operations) {
    const send = (id: number) => fetch(`${realBase}/api/v2/${kind}${path}`, {
      method, headers: { "Content-Type": "application/json", "x-fixture-user": String(id) },
      body: JSON.stringify({ type: "officer" }),
    });
    expect((await send(2)).status).toBe(403);
    await pool.query(`UPDATE adm_roleaccess_ac SET ${action}=false WHERE role_id='office' AND menu_id='menu0'`);
    try { expect((await send(1)).status).toBe(403); }
    finally { await pool.query(`UPDATE adm_roleaccess_ac SET ${action}=true WHERE role_id='office' AND menu_id='menu0'`); }
  }
  expect(formEffects).toBe(before);
});

it("protects actual training and licence controllers and leaves compliance evidence unchanged on refusal", async () => {
  const { calculateTrainingCompliance } = await import("../../server/v2/shared/training-compliance/calculator");
  const outcome = async () => {
    const certificates = (await pool.query("SELECT * FROM crew_training_courses WHERE crew_uuid='crew-a' AND NOT is_deleted")).rows;
    return calculateTrainingCompliance({ assignmentUuid: "fixture", vesselUuid: "fixture", contractRankUuid: "rank",
      plannedJoiningDate: "2026-12-01", contractRangeEndMonths: 6,
      matrix: { revisionUuid: "revision", revision: "1", requirements: [
        { courseUuid: "course", courseName: "Safety", obligation: "mandatory", noExpiry: false } as any,
      ], equivalents: [] },
      certificates: certificates.map(row => ({ certificateUuid: row.train_uuid, courseUuid: row.training_course,
        name: "Safety", number: row.certificate_no, issued: row.issued, expiry: row.expiry })),
    });
  };
  await pool.query("UPDATE crew_training_courses SET training_course='course',issued='2026-01-01',expiry='2027-12-01',certificate_no='original'");
  const before = await outcome();
  expect(before.summary.mandatory.status).toBe("valid");
  const send = (family: string, key: string, body: any) => fetch(`${realBase}/crew/crew-a/${family}/${key}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  await pool.query("UPDATE adm_roleaccess_ac SET canedit=false WHERE role_id='office' AND menu_id='menu3'");
  try {
    expect((await send("training", "a-train_uuid", { expiry: "2025-01-01" })).status).toBe(403);
    expect((await send("licenses", "a-lic_uuid", { certificateNo: "tampered" })).status).toBe(403);
    expect(await outcome()).toEqual(before);
    expect((await pool.query("SELECT certificate_no FROM crew_licenses WHERE lic_uuid='a-lic_uuid'")).rows[0].certificate_no).toBeNull();
  } finally { await pool.query("UPDATE adm_roleaccess_ac SET canedit=true WHERE role_id='office' AND menu_id='menu3'"); }
  const { crewCertificatesService } = await import("../../server/v2/crew-pool/services/crewCertificatesService");
  const update = crewCertificatesService.updateTraining.bind(crewCertificatesService);
  let serviceError: unknown;
  const observation = vi.spyOn(crewCertificatesService, "updateTraining").mockImplementation(async (...args) => {
    try { return await update(...args); } catch (error) { serviceError = error; throw error; }
  });
  let saved: Response;
  try { saved = await send("training", "a-train_uuid", { expiry: "2025-01-01" }); }
  finally { observation.mockRestore(); }
  expect(saved.status, `${await saved.clone().text()}\n${String(serviceError)}\n${String((serviceError as any)?.cause)}`).toBe(200);
  expect((await outcome()).summary.mandatory.status).toBe("gap");
});

it("does not require replacement rights for skipped ZIP duplicates, but preflights confirmed replacements", async () => {
  const { default: JSZip } = await import("jszip");
  const { importAttachmentsZip } = await import("../../server/v2/crew-pool/services/crewAttachmentImportService");
  await pool.query("UPDATE crew_documents SET attachment_ref='CW-DOC' WHERE doc_uuid='a-doc_uuid'");
  await pool.query("UPDATE crew_documents_attachments SET file_name='existing.pdf' WHERE att_uuid='a-crew_documents_attachments'");
  const zip = new JSZip();
  zip.file("CW-A/CW-DOC/existing.pdf", "%PDF-1.4\nfixture\n");
  zip.file("CW-A/CW-DOC/new.pdf", "%PDF-1.4\nfixture\n");
  const buffer = await zip.generateAsync({ type: "nodebuffer" });
  const calls: boolean[] = [];
  const authorizeRecord = async (_crew: string, _table: any, replacing: boolean) => {
    calls.push(replacing);
    if (replacing) throw Error("Replacement requires Delete");
  };
  const options = { previewOnly: true, authorizeRecord, canAccessCrew: async (uuid: string) => uuid === "crew-a" };
  await importAttachmentsZip(buffer, { ...options, replaceExisting: false });
  expect(calls).toEqual([false]);
  await expect(importAttachmentsZip(buffer, { ...options, replaceExisting: true }))
    .rejects.toThrow("Replacement requires Delete");
  expect((await pool.query("SELECT count(*)::int AS n FROM crew_documents_attachments")).rows[0].n).toBe(1);
});
