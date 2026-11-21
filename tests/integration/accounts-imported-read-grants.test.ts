// @vitest-environment node
import { beforeAll, afterAll, expect, it } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import type { Server } from "node:http";

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const roles = [randomUUID(), randomUUID()], tag = randomUUID();
const vessel = randomUUID(), missingEngagement = randomUUID();
const secret = "isolated-account-read-grant-verification";
let users: number[] = [], server: Server, base: string;
const token = (ship = false) => jwt.sign({
  id: users[ship ? 1 : 0], userType: ship ? "Ship" : "Office", domain: "test.invalid", vessels: [vessel],
}, secret);
const get = (path: string, auth = token()) => fetch(base + path, { headers: auth ? { Authorization: `Bearer ${auth}` } : {} });
const wagePath = `/vessel-portage/${vessel}/2090-01/wage-values`;
const optionsPath = `/engagements/${missingEngagement}/pay-item-options?overrideMode=add_element`;
beforeAll(async () => {
  const vesselId = (await pool.query("INSERT INTO master_vessels(vessel_uuid,vessel,is_active) VALUES($1,$2,true) RETURNING id",
    [vessel, `TEST ONLY Accounts read ${tag}`])).rows[0].id;
  for (let i = 0; i < 2; i++) {
    await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,$3)",
      [roles[i], `TEST ONLY Accounts read ${tag} ${i}`, i ? "Ship" : "Office"]);
    users.push((await pool.query("INSERT INTO master_users(user_uuid,fullname,role,user_type,vessel_ids) VALUES($1,$2,$3,$4,$5) RETURNING id",
      [randomUUID(), "TEST ONLY Accounts reader", `TEST ONLY Accounts read ${tag} ${i}`, i ? "Ship" : "Office", String(vesselId)])).rows[0].id);
  }
  process.env.JWT_SECRET = secret; process.env.AUTH_BYPASS = "false";
  const { authMiddleware } = await import("../../server/middleware/authMiddleware");
  const { default: router } = await import("../../server/v2/accounts/routes");
  const app = express(); app.use(authMiddleware); app.use("/api/v2/accounts", router);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as any).port}/api/v2/accounts`;
});
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await pool.query("DELETE FROM master_users WHERE id=ANY($1::int[])", [users]);
  await pool.query("DELETE FROM master_vessels WHERE vessel_uuid=$1", [vessel]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=ANY($1)", [roles]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=ANY($1)", [roles]);
  await pool.end();
});
it("rejects anonymous and signed-in ungranted reads on both imported endpoints", async () => {
  for (const path of [optionsPath, wagePath]) {
    expect((await get(path, "")).status).toBe(401);
    expect((await get(path)).status).toBe(403);
  }
});
it("allows only the granted menu and retains vessel scope and office-only contracts", async () => {
  for (const role of roles) for (const menu of ["Account Contracts", "Account Vessel Portage"])
    await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview)
      SELECT $1,$2,muid,true FROM adm_menumaster_ac WHERE name=$3 AND is_active AND NOT is_deleted`, [randomUUID(), role, menu]);
  expect((await get(wagePath)).status).toBe(200);
  expect((await get(optionsPath)).status).toBe(404); // Authorized lookup, genuinely missing engagement.
  expect((await get(wagePath, token(true))).status).toBe(200);
  expect((await get(`/vessel-portage/${randomUUID()}/2090-01/wage-values`, token(true))).status).toBe(403);
  expect((await get(optionsPath, token(true))).status).toBe(403);
  await pool.query(`UPDATE adm_roleaccess_ac SET canview=false WHERE role_id=$1
    AND menu_id=(SELECT muid FROM adm_menumaster_ac WHERE name='Account Contracts')`, [roles[0]]);
  expect((await get(optionsPath)).status).toBe(403);
  expect((await get(wagePath)).status).toBe(200);
});
