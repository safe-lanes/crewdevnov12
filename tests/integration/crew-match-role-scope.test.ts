// @vitest-environment node
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import ExcelJS from "exceljs";
import type { Server } from "node:http";

const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const tag = randomUUID(), roles = [randomUUID(), randomUUID()], vessels = [randomUUID(), randomUUID()];
const crews = [randomUUID(), randomUUID()], names = [`TEST ONLY ${tag} Own`, `TEST ONLY ${tag} Other`];
const secret = "isolated-crew-match-real-sign-in";
let users: number[] = [], ids: number[] = [], server: Server, base: string;
const token = (ship = false) => jwt.sign({ id: users[ship ? 1 : 0], userType: ship ? "Ship" : "Office",
  domain: "test.invalid", role: "Super Admin", vessels: [vessels[1]] }, secret); // Deliberately false browser claims.
const get = (auth = token()) => fetch(`${base}/template`, { headers: auth ? { Authorization: `Bearer ${auth}` } : {} });
beforeAll(async () => {
  for (let i = 0; i < 2; i++) {
    await pool.query("INSERT INTO adm_rolemaster_ac(ruid,assigned_role,roletype) VALUES($1,$2,$3)", [roles[i], `TEST ONLY matcher ${tag} ${i}`, i ? "Ship" : "Office"]);
    ids.push((await pool.query("INSERT INTO master_vessels(vessel_uuid,vessel,is_active) VALUES($1,$2,true) RETURNING id", [vessels[i], `TEST ONLY matcher ${tag} ${i}`])).rows[0].id);
    await pool.query("INSERT INTO crew_members_v2(crew_uuid,emp_no,first_name,is_active,status) VALUES($1,$2,$3,true,'On Board')", [crews[i], `MATCH_${tag}_${i}`, names[i]]);
    await pool.query("INSERT INTO crew_assignments(assign_uuid,crew_uuid,vessel_uuid,assignment_type,is_current,sign_on_date) VALUES($1,$2,$3,'OnBoard',true,'2026-01-01')", [randomUUID(), crews[i], vessels[i]]);
  }
  for (let i = 0; i < 2; i++) {
    users.push((await pool.query("INSERT INTO master_users(user_uuid,fullname,role,user_type,vessel_ids) VALUES($1,'TEST ONLY matcher',$2,$3,$4) RETURNING id",
      [randomUUID(), `TEST ONLY matcher ${tag} ${i}`, i ? "Ship" : "Office", String(ids[0])])).rows[0].id);
    await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview)
      SELECT $1,$2,muid,true FROM adm_menumaster_ac WHERE name='Crew Database' AND NOT is_deleted AND is_active`, [randomUUID(), roles[i]]);
  }
  vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("AUTH_BYPASS", "true"); vi.stubEnv("JWT_SECRET", secret);
  vi.resetModules();
  const { authMiddleware } = await import("../../server/middleware/authMiddleware");
  const { crewNameMatchRouter } = await import("../../server/v2/crew-pool/controllers/crewNameMatchController");
  const app = express(); app.use(authMiddleware); app.use("/api/v2/crew-pool/crew-name-match", crewNameMatchRouter);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as any).port}/api/v2/crew-pool/crew-name-match`;
});
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await pool.query("DELETE FROM crew_assignments WHERE crew_uuid=ANY($1)", [crews]);
  await pool.query("DELETE FROM crew_members_v2 WHERE crew_uuid=ANY($1)", [crews]);
  await pool.query("DELETE FROM master_users WHERE id=ANY($1::int[])", [users]);
  await pool.query("DELETE FROM adm_roleaccess_ac WHERE role_id=ANY($1)", [roles]);
  await pool.query("DELETE FROM adm_rolemaster_ac WHERE ruid=ANY($1)", [roles]);
  await pool.query("DELETE FROM master_vessels WHERE vessel_uuid=ANY($1)", [vessels]);
  await pool.end(); vi.unstubAllEnvs();
});
it("production rejects anonymous access even with AUTH_BYPASS=true, and rejects a missing second grant", async () => {
  expect((await get("")).status).toBe(401);
  const response = await get();
  expect(response.status, await response.text()).toBe(403);
  expect((await get(token(true))).status).toBe(403);
});
it("resolves the persisted parent role UUID and limits Ship reports to trusted membership, not claims", async () => {
  for (const role of roles) await pool.query(`INSERT INTO adm_roleaccess_ac(rauid,role_id,menu_id,canview)
    SELECT $1,$2,muid,true FROM adm_menumaster_ac WHERE name='Terminated' AND NOT is_deleted AND is_active`, [randomUUID(), role]);
  expect((await get()).status).toBe(200);
  const input = new ExcelJS.Workbook(), sheet = input.addWorksheet("Names");
  sheet.addRow(["Crew Name"]); names.forEach(name => sheet.addRow([name]));
  const bytes = Buffer.from(await input.xlsx.writeBuffer());
  for (const ship of [false, true]) {
    const response = await fetch(`${base}/report?sheet=Names&filename=fixture.xlsx`, { method: "POST",
      headers: { Authorization: `Bearer ${token(ship)}`, "Content-Type": "application/octet-stream" }, body: bytes });
    expect(response.status, await response.clone().text()).toBe(200);
    const report = new ExcelJS.Workbook(); await report.xlsx.load(Buffer.from(await response.arrayBuffer()));
    expect(report.getWorksheet("Active")!.rowCount).toBe(ship ? 2 : 3);
    if (ship) {
      expect(report.getWorksheet("Active")!.getCell("A2").value).toBe(`MATCH_${tag}_0`);
      expect(report.getWorksheet("Not Found")!.getCell("A2").value).toBe("");
      expect(JSON.stringify(report.model)).not.toContain(`MATCH_${tag}_1`);
    }
  }
});
