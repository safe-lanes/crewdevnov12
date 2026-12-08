// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import http from "node:http";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { randomUUID } from "node:crypto";

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock("@server/v2/db", () => ({ getDb: () => holder.db }));
vi.mock("../../server/v2/db", () => ({ getDb: () => holder.db }));

import { personalReadScope } from "../../server/v2/crew-pool/personalReadScope";
import vesselRoutes from "../../server/v2/vessel/routes";
import rotationRoutes from "../../server/v2/rotation/routes";

const schema = `rotation_per_screen_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
let admin: pg.Pool;
let pool: pg.Pool;
let server: http.Server;
let baseUrl: string;

const roleId = "office-rotation-role";
const vesselUuid = "vessel-rot-ps-1";
const passingCrewUuid = "crew-rot-pass-1";
const failingCrewUuid = "crew-rot-fail-1";

async function setMenuView(menuName: string, allowed: boolean) {
  await pool.query(
    `UPDATE adm_roleaccess_ac a SET canview=$1 FROM adm_menumaster_ac m
     WHERE a.menu_id=m.muid AND a.role_id=$2 AND m.name=$3`,
    [allowed, roleId, menuName],
  );
}

async function setPartBDeny(denied: boolean) {
  await pool.query(`DELETE FROM adm_crew_section_overrides WHERE role_id=$1`, [roleId]);
  if (denied) {
    await pool.query(
      `INSERT INTO adm_crew_section_overrides(override_uuid, role_id, resource_key, action, decision, created_by_uuid, updated_by_uuid, is_deleted)
       VALUES($1, $2, 'crew_database.part_b', 'view', 'deny', 'office-rot-actor-1', 'office-rot-actor-1', false)`,
      [randomUUID(), roleId],
    );
  }
}

async function req(method: "GET" | "POST", path: string, body?: any) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });

  for (const table of [
    "master_users", "master_vessels", "master_vessel_types", "master_nationalities", "master_countries",
    "adm_rolemaster_ac", "adm_menumaster_ac", "adm_roleaccess_ac",
    "adm_crew_section_overrides", "crew_members_v2", "crew_personal_details",
    "crew_sea_service", "vessel_planning_v2", "oil_major_rules",
  ]) {
    await pool.query(`CREATE TABLE "${table}" (LIKE public."${table}" INCLUDING ALL)`);
  }

  await pool.query(
    `INSERT INTO adm_rolemaster_ac(ruid, assigned_role, roletype, is_active) VALUES($1, 'TEST ONLY Office Rotation', 'Office', true)`,
    [roleId],
  );
  await pool.query(
    `INSERT INTO master_users(id, user_uuid, fullname, user_type, role) VALUES(1, 'office-rot-actor-1', 'TEST ONLY Office Actor', 'Office', 'TEST ONLY Office Rotation')`,
  );

  const rotationParentMuid = randomUUID();
  await pool.query(
    `INSERT INTO adm_menumaster_ac(muid, name, route, is_active) VALUES($1, 'Rotation', '/rotation', true)`,
    [rotationParentMuid],
  );
  await pool.query(
    `INSERT INTO adm_roleaccess_ac(rauid, role_id, menu_id, canview, cancreate, canedit, candelete) VALUES($1, $2, $3, false, false, false, false)`,
    [randomUUID(), roleId, rotationParentMuid],
  );

  for (const [name, parentMenu] of [
    ["Plan", rotationParentMuid],
    ["Planning", null],
    ["Crew Database", null],
  ] as const) {
    const muid = randomUUID();
    await pool.query(
      `INSERT INTO adm_menumaster_ac(muid, name, parent_menu, route, is_active) VALUES($1, $2, $3, $4, true)`,
      [muid, name, parentMenu, `/fixture/${name}`],
    );
    await pool.query(
      `INSERT INTO adm_roleaccess_ac(rauid, role_id, menu_id, canview, cancreate, canedit, candelete) VALUES($1, $2, $3, false, false, false, false)`,
      [randomUUID(), roleId, muid],
    );
  }

  await pool.query(
    `INSERT INTO master_vessels(vessel_uuid, vessel, imo_number, is_active, is_deleted) VALUES($1, 'MV Rotation Parity', '9999992', true, false)`,
    [vesselUuid],
  );
  await pool.query(
    `INSERT INTO crew_members_v2(crew_uuid, emp_no, first_name, family_name, present_rank, gender, dob, is_deleted)
     VALUES
       ($1, 'EMP-ROT-1', 'Vikram', 'Mehta', 'Master', 'Male', '1984-03-15', false),
       ($2, 'EMP-ROT-2', 'Rohan', 'Kapoor', 'Master', 'Male', '1988-09-20', false)`,
    [passingCrewUuid, failingCrewUuid],
  );
  await pool.query(
    `INSERT INTO crew_personal_details(cpd_uuid, crew_uuid, english_proficiency, is_deleted)
     VALUES
       ('cpd-rot-pass', $1, 'Fluent', false),
       ('cpd-rot-fail', $2, 'Basic', false)`,
    [passingCrewUuid, failingCrewUuid],
  );
  await pool.query(
    `INSERT INTO vessel_planning_v2(plan_uuid, vessel_uuid, rank_id, crew_uuid, rank, sign_on_date, is_deleted, is_archived)
     VALUES('plan-rot-1', $1, 'rank-master-1', $2, 'Master', '2026-01-01', false, false)`,
    [vesselUuid, passingCrewUuid],
  );
  await pool.query(
    `INSERT INTO oil_major_rules(oil_major_name, rules, is_active)
     VALUES('TEST-OM-ROT', $1::jsonb, true)`,
    [JSON.stringify({ englishProficiencyRules: [{ rankPair: "Master", requiredLevel: "Good", label: "Master English" }] })],
  );

  holder.db = drizzle(pool);

  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.user = { userId: 1, id: 1, role: "TEST ONLY Office Rotation", userType: "Office", vessels: [] };
    next();
  });
  app.use(personalReadScope);
  app.use("/api/v2/vessel", vesselRoutes);
  app.use("/api/v2/rotation", rotationRoutes);

  server = await new Promise<http.Server>(resolve => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address() as any;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  if (pool) await pool.end();
  if (admin) {
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.end();
  }
});

beforeEach(async () => {
  for (const name of ["Rotation", "Plan", "Planning", "Crew Database"]) {
    await setMenuView(name, false);
  }
  await setPartBDeny(false);
});

describe("Rotation compliance filter per-screen Access Control guard", () => {
  it("denies POST /api/v2/rotation/crew/compliance-filter without Rotation -> Plan View even when parent Rotation View and Crew Database View are held", async () => {
    await setMenuView("Rotation", true);
    await setMenuView("Crew Database", true);

    const res = await req("POST", "/api/v2/rotation/crew/compliance-filter", {
      rank: "Master",
      vesselUuids: [vesselUuid],
      ruleNames: ["TEST-OM-ROT"],
      candidateUuids: [passingCrewUuid, failingCrewUuid],
    });
    expect(res.status).toBe(403);
  });

  it("allows POST /api/v2/rotation/crew/compliance-filter with Rotation -> Plan View without Crew Database View or with Part B View denied", async () => {
    await setMenuView("Plan", true);
    await setMenuView("Crew Database", false);

    const withoutCrewDb = await req("POST", "/api/v2/rotation/crew/compliance-filter", {
      rank: "Master",
      vesselUuids: [vesselUuid],
      ruleNames: ["TEST-OM-ROT"],
      candidateUuids: [passingCrewUuid, failingCrewUuid],
    });
    expect(withoutCrewDb.status).toBe(200);
    expect(withoutCrewDb.body.compliantCrewUuids).toEqual([passingCrewUuid]);

    await setMenuView("Crew Database", true);
    await setPartBDeny(true);

    const withPartBDeny = await req("POST", "/api/v2/rotation/crew/compliance-filter", {
      rank: "Master",
      vesselUuids: [vesselUuid],
      ruleNames: ["TEST-OM-ROT"],
      candidateUuids: [passingCrewUuid, failingCrewUuid],
    });
    expect(withPartBDeny.status).toBe(200);
    expect(withPartBDeny.body.compliantCrewUuids).toEqual([passingCrewUuid]);
  });

  it("reaches the same compliance result in Planning and Rotation for the same seafarer and role, including when Crew Database Part B View is denied", async () => {
    await setMenuView("Plan", true);
    await setMenuView("Planning", true);
    await setMenuView("Crew Database", true);
    await setPartBDeny(true);

    const rotationRes = await req("POST", "/api/v2/rotation/crew/compliance-filter", {
      rank: "Master",
      vesselUuids: [vesselUuid],
      ruleNames: ["TEST-OM-ROT"],
      candidateUuids: [passingCrewUuid, failingCrewUuid],
    });
    expect(rotationRes.status).toBe(200);

    const planningPassRes = await req("POST", `/api/v2/vessel/compliance/matrix/${vesselUuid}/simulated`, {
      simulatedCrew: [{ rank: "Master", crewMemberId: passingCrewUuid }],
    });
    expect(planningPassRes.status).toBe(200);
    const planningPassRule = planningPassRes.body.results.find((r: any) => r.oilMajorName === "TEST-OM-ROT");
    expect(planningPassRule.overallStatus).toBe("green");
    expect(planningPassRule.results[0]).toMatchObject({ category: "English Proficiency", status: "pass" });

    const planningFailRes = await req("POST", `/api/v2/vessel/compliance/matrix/${vesselUuid}/simulated`, {
      simulatedCrew: [{ rank: "Master", crewMemberId: failingCrewUuid }],
    });
    expect(planningFailRes.status).toBe(200);
    const planningFailRule = planningFailRes.body.results.find((r: any) => r.oilMajorName === "TEST-OM-ROT");
    expect(planningFailRule.overallStatus).toBe("red");
    expect(planningFailRule.results[0]).toMatchObject({ category: "English Proficiency", status: "fail" });

    // Rotation batch filter agrees with Planning simulated compliance for both seafarers.
    expect(rotationRes.body.compliantCrewUuids.includes(passingCrewUuid)).toBe(planningPassRule.overallStatus === "green");
    expect(rotationRes.body.compliantCrewUuids.includes(failingCrewUuid)).toBe(planningFailRule.overallStatus === "green");
  });
});
