// @vitest-environment node
import { beforeAll, afterAll, expect, it } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import JSZip from "jszip";
import type { Server } from "node:http";

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const tag = randomUUID(), roles = [randomUUID(), randomUUID()];
const crews = [randomUUID(), randomUUID(), randomUUID()];
const vessels = [randomUUID(), randomUUID()];
const trainings = [randomUUID(), randomUUID(), randomUUID()];
const names = [`TEST ONLY ${tag} Own`, `TEST ONLY ${tag} Other`, `TEST ONLY ${tag} Deleted`];
const secret = "isolated-bulk-access-verification-key";
let users: number[] = [], vesselIds: number[] = [], menu: string, server: Server, base: string;
const token = (index: number) => jwt.sign({ id: users[index], userType: index ? "Ship" : "Office", domain: "test.invalid" }, secret);
async function request(path: string, method = "GET", body?: Buffer, auth = token(0)) {
  return fetch(base + path, { method, headers: {
    ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
    ...(body ? { "Content-Type": "application/octet-stream" } : {}),
  }, body });
}
async function archive(index: number) {
  const zip = new JSZip();
  zip.file(`${names[index]}/${names[index]}. BASIC.pdf`, "%PDF-1.7\nTEST ONLY\n%%EOF");
  return zip.generateAsync({ type: "nodebuffer" });
}
beforeAll(async () => {
  menu = (await pool.query("SELECT muid FROM adm_menumaster_ac WHERE name='Crew Database' AND NOT is_deleted AND is_active")).rows[0].muid;
  for (let i = 0; i < 2; i++) {
    await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,$3)", [roles[i], `TEST ONLY bulk ${tag} ${i}`, i ? "Ship" : "Office"]);
    await pool.query("INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview,cancreate,canedit) VALUES($1,$2,$3,true,true,true)", [randomUUID(), roles[i], menu]);
    vesselIds.push((await pool.query("INSERT INTO master_vessels(vessel_uuid,vessel,is_active) VALUES($1,$2,true) RETURNING id", [vessels[i], `TEST ONLY bulk ${tag} ${i}`])).rows[0].id);
  }
  for (let i = 0; i < 2; i++) users.push((await pool.query(
    "INSERT INTO master_users(user_uuid,fullname,role,user_type,vessel_ids) VALUES($1,$2,$3,$4,$5) RETURNING id",
    [randomUUID(), `TEST ONLY bulk ${i}`, `TEST ONLY bulk ${tag} ${i}`, i ? "Ship" : "Office", String(vesselIds[0])],
  )).rows[0].id);
  for (let i = 0; i < 3; i++) {
    await pool.query("INSERT INTO crew_members_v2(crew_uuid,emp_no,first_name,is_deleted) VALUES($1,$2,$3,$4)", [crews[i], `BULK_${tag}_${i}`, names[i], i === 2]);
    await pool.query("INSERT INTO crew_training_courses(train_uuid,crew_uuid,training_course,abbr,attachment_ref) VALUES($1,$2,'TEST ONLY course','BASIC',$3)", [trainings[i], crews[i], `REF_${i}`]);
    await pool.query("INSERT INTO crew_assignments(assign_uuid,crew_uuid,vessel_uuid,assignment_type,is_current,sign_on_date) VALUES($1,$2,$3,'OnBoard',true,'2026-01-01')", [randomUUID(), crews[i], vessels[i === 1 ? 1 : 0]]);
  }
  process.env.JWT_SECRET = secret;
  process.env.AUTH_BYPASS = "false";
  const { authMiddleware } = await import("../../server/middleware/authMiddleware");
  const { default: routes } = await import("../../server/v2/crew-pool/routes");
  const app = express();
  app.use(express.json()); app.use(authMiddleware); app.use("/api/v2/crew-pool", routes);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as any).port}/api/v2/crew-pool`;
});
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await pool.query("DELETE FROM crew_training_courses WHERE train_uuid=ANY($1)", [trainings]);
  await pool.query("DELETE FROM crew_assignments WHERE crew_uuid=ANY($1)", [crews]);
  await pool.query("DELETE FROM crew_members_v2 WHERE crew_uuid=ANY($1)", [crews]);
  await pool.query("DELETE FROM master_users WHERE id=ANY($1::int[])", [users]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=ANY($1)", [roles]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=ANY($1)", [roles]);
  await pool.query("DELETE FROM master_vessels WHERE vessel_uuid=ANY($1)", [vessels]);
  await pool.end();
});

it("requires verified sign-in on every converter and import route", async () => {
  for (const path of ["/attachment-converter/profiles", "/import/template"])
    expect((await request(path, "GET", undefined, "")).status).toBe(401);
  for (const path of ["/attachment-converter/analyze", "/attachment-converter/convert", "/import/validate", "/import/execute", "/import/attachments"])
    expect((await request(path, "POST", Buffer.from("invalid"), "")).status).toBe(401);
});
it("uses persisted role grants, not role claims or authenticated status alone", async () => {
  await pool.query("UPDATE adm_roleaccess_ac SET canview=false WHERE role_id=$1", [roles[0]]);
  try {
    expect((await request("/attachment-converter/profiles")).status).toBe(403);
    expect((await request("/attachment-converter/analyze", "POST", await archive(0))).status).toBe(403);
    expect((await request("/attachment-converter/convert", "POST", await archive(0))).status).toBe(403);
    expect((await request("/import/template")).status).toBe(403);
    expect((await request("/import/validate", "POST", Buffer.from("invalid"))).status).toBe(403);
    expect((await request("/import/execute", "POST", Buffer.from("invalid"))).status).toBe(403);
    expect((await request("/import/attachments", "POST", Buffer.from("invalid"))).status).toBe(403);
  } finally { await pool.query("UPDATE adm_roleaccess_ac SET canview=true WHERE role_id=$1", [roles[0]]); }
});
it("allows Office reads and narrows signed-in vessel conversion to current own-vessel crew", async () => {
  expect((await request("/attachment-converter/profiles")).status).toBe(200);
  for (const index of [0, 1, 2]) {
    const path = "/attachment-converter/convert?profileId=rsms-profile-a";
    const response = await request(path, "POST", await archive(index), token(1));
    expect(response.status, await response.clone().text()).toBe(200);
    expect((await response.json()).convertedCount).toBe(index === 0 ? 1 : 0);
  }
  const response = await request("/attachment-converter/convert?profileId=rsms-profile-a", "POST", await archive(1));
  expect((await response.json()).convertedCount).toBe(1);
});
it("requires Create for bulk crew creation and refuses vessel-wide creation even with grants", async () => {
  for (const path of ["/import/validate", "/import/execute"])
    expect((await request(path, "POST", Buffer.from("invalid"), token(1))).status).toBe(403);
  await pool.query("UPDATE adm_roleaccess_ac SET cancreate=false WHERE role_id=$1", [roles[0]]);
  try { expect((await request("/import/template")).status).toBe(403); }
  finally { await pool.query("UPDATE adm_roleaccess_ac SET cancreate=true WHERE role_id=$1", [roles[0]]); }
});
it("requires Edit for attachment import and previews only the vessel's permitted records", async () => {
  const zip = new JSZip();
  for (let i = 0; i < 3; i++) zip.file(`BULK_${tag}_${i}/REF_${i}/certificate.pdf`, "%PDF-1.7\nTEST ONLY\n%%EOF");
  const bytes = await zip.generateAsync({ type: "nodebuffer" });
  const response = await request("/import/attachments?preview=1", "POST", bytes, token(1));
  expect(response.status, await response.clone().text()).toBe(200);
  const result = await response.json();
  expect(result.readyToImport).toBe(1);
  expect(result.skippedCount).toBe(2);
  await pool.query("UPDATE adm_roleaccess_ac SET canedit=false WHERE role_id=$1", [roles[1]]);
  expect((await request("/import/attachments?preview=1", "POST", bytes, token(1))).status).toBe(403);
});
