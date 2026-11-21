// @vitest-environment node
import { beforeAll, afterAll, expect, it } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import type { Server } from "node:http";

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const role = randomUUID(), userUuid = randomUUID(), tag = randomUUID();
const secret = "isolated-approval-configuration-read-test";
let userId: number, server: Server, base: string;
const token = () => jwt.sign({ id: userId, userType: "Office", domain: "test.invalid" }, secret);
const get = (path: string, auth = token(), method = "GET") => fetch(base + path, {
  method, headers: auth ? { Authorization: `Bearer ${auth}` } : {},
});
beforeAll(async () => {
  await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,'Office')", [role, `TEST ONLY approval read ${tag}`]);
  userId = (await pool.query("INSERT INTO master_users(user_uuid,fullname,role,user_type) VALUES($1,'TEST ONLY approval reader',$2,'Office') RETURNING id", [userUuid, `TEST ONLY approval read ${tag}`])).rows[0].id;
  process.env.JWT_SECRET = secret; process.env.AUTH_BYPASS = "false";
  const { authMiddleware } = await import("../../server/middleware/authMiddleware");
  const { mountCrewingApprovals } = await import("../../server/v2/approvals/mount");
  const app = express(); app.use(express.json()); app.use(authMiddleware);
  mountCrewingApprovals(app, []);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await pool.query("DELETE FROM master_users WHERE id=$1", [userId]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=$1", [role]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=$1", [role]);
  await pool.end();
});
it("denies signed-in ungranted configuration reads, including HEAD and case variants", async () => {
  for (const path of ["/registry", "/roles", "/workflows", "/workflows/missing", "/scopes/enabled", "/REGISTRY/"]) {
    expect((await get(`/api/v2/approval-engine${path}`)).status).toBe(403);
    expect((await get(`/api/v2/approval-engine${path}`, token(), "HEAD")).status).toBe(403);
  }
  expect((await get("/api/v2/approval-engine/registry", "")).status).toBe(401);
});
it("permits participant pending reads without configuration View and keeps generic writes closed", async () => {
  expect((await get("/api/v2/approval-engine/pending")).status).toBe(200);
  for (const path of ["/requests", "/requests/missing/decide"])
    expect((await get(`/api/v2/approval-engine${path}`, token(), "POST")).status).toBe(405);
});
it("allows registry configuration with the explicit View grant", async () => {
  await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview)
    SELECT $1,$2,muid,true FROM adm_menumaster_ac WHERE name='Approval Workflow' AND is_active AND NOT is_deleted`, [randomUUID(), role]);
  expect((await get("/api/v2/approval-engine/registry")).status).toBe(200);
});
