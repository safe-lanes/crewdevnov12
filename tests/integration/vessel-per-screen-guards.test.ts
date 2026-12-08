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

const schema = `vessel_per_screen_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
let admin: pg.Pool;
let pool: pg.Pool;
let db: any;
let server: http.Server;
let baseUrl: string;

const roleId = "ship-role";
const vesselUuid = "vessel-per-screen-1";
const crewUuid = "crew-per-screen-1";

async function setMenuView(menuName: string, allowed: boolean) {
  await pool.query(
    `UPDATE adm_roleaccess_ac a SET canview=$1 FROM adm_menumaster_ac m
     WHERE a.menu_id=m.muid AND a.role_id=$2 AND m.name=$3`,
    [allowed, roleId, menuName],
  );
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
  db = drizzle(pool);

  for (const table of [
    "master_users", "master_vessels", "master_vessel_types", "master_nationalities", "master_countries",
    "adm_rolemaster_ac", "adm_menumaster_ac", "adm_roleaccess_ac", "adm_available_ranks_v2",
    "adm_crew_section_overrides", "adm_company_trainings_v2", "crew_members_v2", "crew_personal_details", "crew_documents",
    "crew_sea_service", "crew_licenses", "crew_training_courses", "vessel_planning_v2", "oil_major_rules",
  ]) {
    await pool.query(`CREATE TABLE "${table}" (LIKE public."${table}" INCLUDING ALL)`);
  }

  await pool.query(`INSERT INTO adm_rolemaster_ac(ruid, assigned_role, roletype, is_active) VALUES($1, 'TEST ONLY Ship Per-Screen', 'Ship', true)`, [roleId]);
  await pool.query(`INSERT INTO master_users(id, user_uuid, fullname, user_type, role) VALUES(1, 'ship-actor-1', 'TEST ONLY Ship Actor', 'Ship', 'TEST ONLY Ship Per-Screen')`);

  for (const name of ["Crew Database", "Crew List", "Officer Matrix", "Planning"]) {
    const muid = randomUUID();
    await pool.query(`INSERT INTO adm_menumaster_ac(muid, name, route, is_active) VALUES($1, $2, $3, true)`, [muid, name, `/fixture/${name}`]);
    await pool.query(`INSERT INTO adm_roleaccess_ac(rauid, role_id, menu_id, canview, cancreate, canedit, candelete) VALUES($1, $2, $3, false, false, false, false)`, [randomUUID(), roleId, muid]);
  }

  await pool.query(`INSERT INTO master_vessels(vessel_uuid, vessel, imo_number, is_active, is_deleted) VALUES($1, 'MV Per Screen', '9999991', true, false)`, [vesselUuid]);
  await pool.query(`INSERT INTO master_countries(country_uuid, country_name, is_deleted) VALUES('c-1', 'India', false)`);
  await pool.query(`INSERT INTO crew_members_v2(crew_uuid, emp_no, first_name, family_name, present_rank, gender, dob, is_deleted)
    VALUES($1, 'EMP-PS-1', 'Arjun', 'Nair', 'Master', 'Male', '1985-05-12', false)`, [crewUuid]);
  await pool.query(`INSERT INTO crew_personal_details(cpd_uuid, crew_uuid, place_of_birth_city, place_of_birth_country_uuid, english_proficiency, is_deleted)
    VALUES('cpd-1', $1, 'Kochi', 'c-1', 'Fluent', false)`, [crewUuid]);
  await pool.query(`INSERT INTO vessel_planning_v2(plan_uuid, vessel_uuid, rank_id, crew_uuid, rank, sign_on_date, is_deleted, is_archived)
    VALUES('plan-1', $1, 'rank-master-1', $2, 'Master', '2026-01-01', false, false)`, [vesselUuid, crewUuid]);
  await pool.query(`INSERT INTO oil_major_rules(oil_major_name, rules, is_active)
    VALUES('TEST-OM', $1::jsonb, true)`, [JSON.stringify({ englishProficiencyRules: [{ rankPair: "Master", requiredLevel: "Good", label: "Master English" }] })]);

  holder.db = drizzle(pool);
  db = holder.db;

  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.user = { userId: 1, id: 1, role: "TEST ONLY Ship Per-Screen", userType: "Ship", vessels: [vesselUuid] };
    next();
  });
  app.use(personalReadScope);
  app.use("/api/v2/vessel", vesselRoutes);

  server = await new Promise<http.Server>(resolve => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address() as any;
  baseUrl = `http://127.0.0.1:${addr.port}/api/v2/vessel`;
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
  for (const name of ["Crew Database", "Crew List", "Officer Matrix", "Planning"]) {
    await setMenuView(name, false);
  }
});

describe("Vessel per-screen Access Control guards", () => {
  it("guards crew-list-export by Vessel -> Crew List View and returns DOB and place of birth without Crew Database View", async () => {
    await setMenuView("Crew Database", true);
    expect((await req("GET", `/${vesselUuid}/crew-list-export`)).status).toBe(403);

    await setMenuView("Crew Database", false);
    await setMenuView("Crew List", true);
    const res = await req("GET", `/${vesselUuid}/crew-list-export`);
    expect(res.status).toBe(200);
    expect(res.body.crewMembers[0]).toMatchObject({
      dateOfBirth: "1985-05-12",
      placeOfBirth: "Kochi, India",
      gender: "Male",
    });
  });

  it("guards officer-matrix by Vessel -> Officer Matrix View and returns live English proficiency without Crew Database View", async () => {
    await setMenuView("Crew Database", true);
    expect((await req("GET", `/officer-matrix/${crewUuid}`)).status).toBe(403);

    await setMenuView("Crew Database", false);
    await setMenuView("Officer Matrix", true);
    const res = await req("GET", `/officer-matrix/${crewUuid}`);
    expect(res.status).toBe(200);
    expect(res.body.englishProficiency).toBe("Fluent");
  });

  it("guards compliance matrix GET and simulated POST by Vessel -> Planning View and evaluates English proficiency without Crew Database View", async () => {
    await setMenuView("Crew Database", true);
    expect((await req("GET", `/compliance/matrix/${vesselUuid}`)).status).toBe(403);
    expect((await req("POST", `/compliance/matrix/${vesselUuid}/simulated`, { simulatedCrew: [{ rank: "Master", crewUuid }] })).status).toBe(403);

    await setMenuView("Crew Database", false);
    await setMenuView("Planning", true);
    const getRes = await req("GET", `/compliance/matrix/${vesselUuid}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.results[0].results[0]).toMatchObject({ status: "pass" });
    expect(getRes.body.results[0].overallStatus).toBe("green");

    const simRes = await req("POST", `/compliance/matrix/${vesselUuid}/simulated`, { simulatedCrew: [{ rank: "Master", crewMemberId: crewUuid }] });
    expect(simRes.status).toBe(200);
    expect(simRes.body.results[0].results[0]).toMatchObject({ status: "pass" });
  });
});
