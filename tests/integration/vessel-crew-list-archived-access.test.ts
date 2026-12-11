// @vitest-environment node
import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import express from "express";
import { request as httpRequest } from "node:http";
import { bootstrapMissingTestTables } from "../helpers/private-schema";

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock("@server/v2/db", () => ({ getDb: () => holder.db }));

import vesselRoutes from "../../server/v2/vessel/routes";

const schema = `test_vcla_${randomUUID().replaceAll("-", "")}`;
const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  options: `-c search_path=${schema}`,
  max: 4,
});

let server: ReturnType<express.Express["listen"]>;
let origin: string;

const vesselUuid = "22222222-2222-4222-8222-222222222221";
const otherVesselUuid = "22222222-2222-4222-8222-222222222222";
const activePlanUuid = "plan-active-001";
const halfArchivedPlanUuid = "plan-half-arch-002";
const fullyArchivedPlanUuid = "plan-full-arch-003";
const archivedAttUuid = "att-full-arch-001";
const activeAttUuid = "att-active-001";

const ROLE_NO_ARCH = "role-no-archived-view";
const ROLE_WITH_ARCH_NO_EDIT = "role-with-archived-no-edit";
const ROLE_WITH_ARCH_AND_EDIT = "role-with-archived-and-edit";
const ROLE_SHIP_OTHER_VESSEL = "role-ship-other-vessel";
const ROLE_SHIP_NO_HANDOVER = "role-ship-no-handover";

const USER_NO_ARCH = 91001;
const USER_WITH_ARCH_NO_EDIT = 91002;
const USER_WITH_ARCH_AND_EDIT = 91003;
const USER_SHIP_OTHER_VESSEL = 91004;
const USER_SHIP_NO_HANDOVER = 91005;

const call = (method: string, path: string, body?: unknown, user = USER_NO_ARCH) =>
  new Promise<{ status: number; body: any }>((resolve, reject) => {
    const req = httpRequest(
      origin + path,
      {
        method,
        headers: {
          "content-type": "application/json",
          "x-fixture-user": String(user),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString();
          try {
            resolve({ status: res.statusCode ?? 0, body: text ? JSON.parse(text) : null });
          } catch {
            resolve({ status: res.statusCode ?? 0, body: text });
          }
        });
      },
    );
    req.on("error", reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });

beforeAll(async () => {
  await admin.query(`CREATE SCHEMA ${schema}`);
  await bootstrapMissingTestTables(pool, schema);
  holder.db = drizzle(pool);

  // Seed base Vessel menus then run migrations 0295 and 0296
  const vesselMuid = "menu-vessel-root";
  const crewListMuid = "menu-crew-list";
  const planningMuid = "menu-planning";
  const handoverMuid = "menu-handover";
  await pool.query(
    `INSERT INTO adm_menumaster_ac (muid, name, display_name, route, parent_menu, is_active, sort_order, is_deleted)
     VALUES
       ($1, 'Vessel', 'Vessel', '/vessel', NULL, true, 4, false),
       ($2, 'Crew List', 'Crew List', '/vessel/crew-list', $1, true, 2, false),
       ($3, 'Planning', 'Planning', '/vessel/planning', $1, true, 5, false),
       ($4, 'Handover', 'Handover', '/vessel/crew-list/handover', $1, true, 7, false)
     ON CONFLICT (muid) DO NOTHING`,
    [vesselMuid, crewListMuid, planningMuid, handoverMuid],
  );

  // Seed roles BEFORE migrations 0295 and 0296
  await pool.query(
    `INSERT INTO adm_rolemaster_ac (ruid, assigned_role, roletype, is_active, is_deleted)
     VALUES
       ($1, 'Master No Archived', 'Ship', true, false),
       ($2, 'Office Archived View Only', 'Office', true, false),
       ($3, 'Office Archived View And Edit', 'Office', true, false),
       ($4, 'Ship Other Vessel', 'Ship', true, false),
       ($5, 'Ship No Handover', 'Ship', true, false)`,
    [ROLE_NO_ARCH, ROLE_WITH_ARCH_NO_EDIT, ROLE_WITH_ARCH_AND_EDIT, ROLE_SHIP_OTHER_VESSEL, ROLE_SHIP_NO_HANDOVER],
  );

  // Seed vessels first so we have their numeric master_vessels.id for master_users.vessel_ids
  const insertedVessels = await pool.query(
    `INSERT INTO master_vessels (vessel_uuid, vessel, is_active, is_deleted)
     VALUES ($1, 'MV Test One', true, false), ($2, 'MV Test Two', true, false)
     RETURNING id, vessel_uuid`,
    [vesselUuid, otherVesselUuid],
  );
  const vesselNumericId = String(insertedVessels.rows.find((r: any) => r.vessel_uuid === vesselUuid).id);
  const otherVesselNumericId = String(insertedVessels.rows.find((r: any) => r.vessel_uuid === otherVesselUuid).id);

  // Seed master_users
  await pool.query(
    `INSERT INTO master_users (id, user_uuid, user_type, role, fullname, designation, vessel_ids)
     VALUES
       ($1, 'u-no-arch', 'Ship', 'Master No Archived', 'Master One', 'Master', $6),
       ($2, 'u-arch-view', 'Office', 'Office Archived View Only', 'Office View', 'Manager', NULL),
       ($3, 'u-arch-edit', 'Office', 'Office Archived View And Edit', 'Office Edit', 'Manager', NULL),
       ($4, 'u-ship-other', 'Ship', 'Ship Other Vessel', 'Ship Other', 'Master', $7),
       ($5, 'u-ship-no-ho', 'Ship', 'Ship No Handover', 'Ship NoHO', 'Master', $6)`,
    [USER_NO_ARCH, USER_WITH_ARCH_NO_EDIT, USER_WITH_ARCH_AND_EDIT, USER_SHIP_OTHER_VESSEL, USER_SHIP_NO_HANDOVER, vesselNumericId, otherVesselNumericId],
  );

  // Base Crew List + Planning grants
  const seedGrant = async (roleId: string, menuId: string, v: boolean, e: boolean, c = false, d = false) => {
    await pool.query(
      `INSERT INTO adm_roleaccess_ac (rauid, role_id, menu_id, canview, cancreate, canedit, candelete, sort_order, is_deleted)
       VALUES ($1, $2, $3, $4, $6, $5, $7, 0, false)`,
      [randomUUID(), roleId, menuId, v, e, c, d],
    );
  };
  for (const r of [ROLE_NO_ARCH, ROLE_WITH_ARCH_NO_EDIT, ROLE_WITH_ARCH_AND_EDIT, ROLE_SHIP_OTHER_VESSEL, ROLE_SHIP_NO_HANDOVER]) {
    await seedGrant(r, vesselMuid, true, false);
  }
  await seedGrant(ROLE_NO_ARCH, crewListMuid, true, true);
  await seedGrant(ROLE_NO_ARCH, planningMuid, true, true);
  // Seed all-false Handover row for ROLE_NO_ARCH so migration 0296 updates it
  await seedGrant(ROLE_NO_ARCH, handoverMuid, false, false, false, false);
  await seedGrant(ROLE_WITH_ARCH_NO_EDIT, crewListMuid, true, false);
  await seedGrant(ROLE_WITH_ARCH_NO_EDIT, planningMuid, true, false);
  // Office role with all-false Handover must NOT be seeded by migration 0296; we verify then grant View below
  await seedGrant(ROLE_WITH_ARCH_NO_EDIT, handoverMuid, false, false, false, false);
  await seedGrant(ROLE_WITH_ARCH_AND_EDIT, crewListMuid, true, true);
  await seedGrant(ROLE_WITH_ARCH_AND_EDIT, planningMuid, true, false);
  await seedGrant(ROLE_WITH_ARCH_AND_EDIT, handoverMuid, true, false, true, true);
  await seedGrant(ROLE_SHIP_OTHER_VESSEL, crewListMuid, true, true);
  await seedGrant(ROLE_SHIP_OTHER_VESSEL, planningMuid, true, true);
  // ROLE_SHIP_NO_HANDOVER has Crew List View and no Handover row yet; 0296 inserts it, then we revoke to test denial
  await seedGrant(ROLE_SHIP_NO_HANDOVER, crewListMuid, true, false);

  // Run migration 0295 twice (route-only, idempotent)
  const sql0295 = await readFile("migrations/0295_add_crew_list_archived_menu.sql", "utf8");
  await pool.query(sql0295);
  await pool.query(sql0295);

  // Run migration 0296 twice (route-only, idempotent; seeds Ship roles with Crew List View whose Handover row is all-false/absent)
  const sql0296 = await readFile("migrations/0296_seed_ship_handover_access.sql", "utf8");
  await pool.query(sql0296);
  await pool.query(sql0296);

  // Verify 0296 did NOT seed Office role ROLE_WITH_ARCH_NO_EDIT, then grant it Handover View for archived-read tests
  const officeHoAfter0296 = await pool.query(
    `SELECT canview, cancreate, canedit, candelete FROM adm_roleaccess_ac WHERE role_id = $1 AND menu_id = $2`,
    [ROLE_WITH_ARCH_NO_EDIT, handoverMuid],
  );
  if (officeHoAfter0296.rows[0]?.canview !== false) {
    throw new Error("Migration 0296 must not seed Office roles");
  }
  await pool.query(
    `UPDATE adm_roleaccess_ac SET canview = true WHERE role_id = $1 AND menu_id = $2`,
    [ROLE_WITH_ARCH_NO_EDIT, handoverMuid],
  );

  // Untick Crew List archived View for ROLE_NO_ARCH (simulating admin unticking vessel role)
  await pool.query(
    `UPDATE adm_roleaccess_ac SET canview = false
     WHERE role_id = $1 AND menu_id = 'a4790000-0000-4000-8000-000000000002'`,
    [ROLE_NO_ARCH],
  );
  // Untick Handover for ROLE_SHIP_NO_HANDOVER so we can test a Ship role without Handover rights
  await pool.query(
    `UPDATE adm_roleaccess_ac SET canview = false, cancreate = false, canedit = false, candelete = false
     WHERE role_id = $1 AND menu_id = $2`,
    [ROLE_SHIP_NO_HANDOVER, handoverMuid],
  );

  // Seed crew, planning rows (active, half-archived reliever, fully archived), and attachment
  await pool.query(
    `INSERT INTO crew_members_v2 (crew_uuid, emp_no, first_name, family_name, is_deleted)
     VALUES
       ('crew-active-1', 'EMP1', 'Active', 'Sailor', false),
       ('crew-incumbent-2', 'EMP2', 'SignedOff', 'Incumbent', false),
       ('crew-reliever-2', 'EMP3', 'Incoming', 'Reliever', false),
       ('crew-archived-3', 'EMP4', 'Former', 'Master', false)`,
  );
  await pool.query(
    `INSERT INTO vessel_planning_v2
       (plan_uuid, vessel_uuid, rank_id, rank, crew_uuid, crew_status, sign_on_date, relief_status, sign_off_date, reliever_crew_uuid, joining_status, is_archived, is_reliever_archived, is_deleted)
     VALUES
       ($1, $4, 'R1', 'Master', 'crew-active-1', 'primary', '2026-01-01', NULL, NULL, NULL, NULL, false, false, false),
       ($2, $4, 'R2', 'Chief Officer', 'crew-incumbent-2', 'primary', '2025-06-01', 'Signed Off', '2026-02-01', 'crew-reliever-2', 'Planned', true, false, false),
       ($3, $4, 'R3', 'Second Officer', 'crew-archived-3', 'primary', '2025-01-01', 'Signed Off', '2025-12-01', NULL, NULL, true, false, false)`,
    [activePlanUuid, halfArchivedPlanUuid, fullyArchivedPlanUuid, vesselUuid],
  );
  await pool.query(
    `INSERT INTO vessel_planning_attachments_v2
       (att_uuid, plan_uuid, file_name, file_type, file_size, file_data, is_deleted)
     VALUES
       ($1, $2, 'handover.txt', 'text/plain', '5', $4, false),
       ($3, $5, 'active-handover.txt', 'text/plain', '5', $4, false)`,
    [archivedAttUuid, fullyArchivedPlanUuid, activeAttUuid, "data:text/plain;base64,aGVsbG8=", activePlanUuid],
  );

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const id = Number(req.header("x-fixture-user") || USER_NO_ARCH);
    const roleMap: Record<number, { role: string; userType: string; uuid: string; vessels?: string[] }> = {
      [USER_NO_ARCH]: { role: "Master No Archived", userType: "Ship", uuid: "u-no-arch", vessels: [vesselUuid] },
      [USER_WITH_ARCH_NO_EDIT]: { role: "Office Archived View Only", userType: "Office", uuid: "u-arch-view" },
      [USER_WITH_ARCH_AND_EDIT]: { role: "Office Archived View And Edit", userType: "Office", uuid: "u-arch-edit" },
      [USER_SHIP_OTHER_VESSEL]: { role: "Ship Other Vessel", userType: "Ship", uuid: "u-ship-other", vessels: [otherVesselUuid] },
      [USER_SHIP_NO_HANDOVER]: { role: "Ship No Handover", userType: "Ship", uuid: "u-ship-no-ho", vessels: [vesselUuid] },
    };
    const info = roleMap[id];
    (req as any).user = {
      id,
      userUuid: info.uuid,
      role: info.role,
      userType: info.userType,
      vessels: info.vessels ?? [],
    };
    next();
  });
  app.use("/api/v2/vessel", vesselRoutes);
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address() as any;
      origin = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  if (server) await new Promise<void>((r) => server.close(() => r()));
  await pool.end();
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.end();
});

describe("Vessel Crew List archived Access Control enforcement", () => {
  it("omits fully archived rows and keeps half-archived reliever rows when Crew List archived View is OFF", async () => {
    const res = await call("GET", `/api/v2/vessel/${vesselUuid}/planning`, undefined, USER_NO_ARCH);
    expect(res.status).toBe(200);
    const planUuids = (res.body as any[]).map((r) => r.planUuid);
    expect(planUuids).toContain(activePlanUuid);
    expect(planUuids).toContain(halfArchivedPlanUuid);
    expect(planUuids).not.toContain(fullyArchivedPlanUuid);
  });

  it("refuses explicit includeArchived=true and direct archived-row reads/attachments when Crew List archived View is OFF", async () => {
    expect((await call("GET", `/api/v2/vessel/${vesselUuid}/planning?includeArchived=true`, undefined, USER_NO_ARCH)).status).toBe(403);
    expect((await call("GET", `/api/v2/vessel/planning/${fullyArchivedPlanUuid}`, undefined, USER_NO_ARCH)).status).toBe(403);
    expect((await call("GET", `/api/v2/vessel/planning/${halfArchivedPlanUuid}`, undefined, USER_NO_ARCH)).status).toBe(200);
    expect((await call("GET", `/api/v2/vessel/planning/${fullyArchivedPlanUuid}/attachments`, undefined, USER_NO_ARCH)).status).toBe(403);
    expect((await call("GET", `/api/v2/vessel/planning/attachments/${archivedAttUuid}/raw`, undefined, USER_NO_ARCH)).status).toBe(403);
    // Even with Crew List Edit, PATCH on a fully archived row is refused without Crew List archived View
    expect((await call("PATCH", `/api/v2/vessel/planning/${fullyArchivedPlanUuid}`, { travelEndDate: "2025-12-05" }, USER_NO_ARCH)).status).toBe(403);
  });

  it("returns archived rows and allows archived-row reads when Crew List archived View is ON", async () => {
    const listRes = await call("GET", `/api/v2/vessel/${vesselUuid}/planning`, undefined, USER_WITH_ARCH_NO_EDIT);
    expect(listRes.status).toBe(200);
    const planUuids = (listRes.body as any[]).map((r) => r.planUuid);
    expect(planUuids).toContain(activePlanUuid);
    expect(planUuids).toContain(halfArchivedPlanUuid);
    expect(planUuids).toContain(fullyArchivedPlanUuid);

    expect((await call("GET", `/api/v2/vessel/planning/${fullyArchivedPlanUuid}`, undefined, USER_WITH_ARCH_NO_EDIT)).status).toBe(200);
    expect((await call("GET", `/api/v2/vessel/planning/${fullyArchivedPlanUuid}/attachments`, undefined, USER_WITH_ARCH_NO_EDIT)).status).toBe(200);
    expect((await call("GET", `/api/v2/vessel/planning/attachments/${archivedAttUuid}/raw`, undefined, USER_WITH_ARCH_NO_EDIT)).status).toBe(200);
  });

  it("refuses Travel End Date edit without Crew List/Planning Edit and allows it with Edit + Crew List archived View", async () => {
    // View-only role: refused
    const denied = await call(
      "PATCH",
      `/api/v2/vessel/planning/${fullyArchivedPlanUuid}`,
      { travelEndDate: "2025-12-05" },
      USER_WITH_ARCH_NO_EDIT,
    );
    expect(denied.status).toBe(403);

    // Role with Crew List Edit + Crew List archived View: allowed
    const allowed = await call(
      "PATCH",
      `/api/v2/vessel/planning/${fullyArchivedPlanUuid}`,
      { travelEndDate: "2025-12-05" },
      USER_WITH_ARCH_AND_EDIT,
    );
    expect(allowed.status).toBe(200);
    expect(allowed.body.travelEndDate).toBe("2025-12-05");
  });

  it("enforces vessel scope on PATCH /api/v2/vessel/planning/:planUuid for Ship users", async () => {
    const outOfScope = await call(
      "PATCH",
      `/api/v2/vessel/planning/${fullyArchivedPlanUuid}`,
      { travelEndDate: "2025-12-06" },
      USER_SHIP_OTHER_VESSEL,
    );
    expect(outOfScope.status).toBe(403);
  });

  it("seeds Handover View/Create/Delete (Edit false) via migration 0296 for Ship roles with Crew List View", async () => {
    const res = await pool.query(
      `SELECT role_id, canview, cancreate, canedit, candelete
       FROM adm_roleaccess_ac
       WHERE menu_id = 'menu-handover' AND role_id IN ($1, $2)
       ORDER BY role_id`,
      [ROLE_NO_ARCH, ROLE_SHIP_OTHER_VESSEL],
    );
    expect(res.rows).toHaveLength(2);
    for (const row of res.rows) {
      expect(row.canview).toBe(true);
      expect(row.cancreate).toBe(true);
      expect(row.canedit).toBe(false);
      expect(row.candelete).toBe(true);
    }
  });

  it("enforces Handover View/Create/Delete, vessel scope, and archived read-only on attachment endpoints", async () => {
    // Ship role WITHOUT Handover rights: all read/upload/delete refused (403)
    expect((await call("GET", `/api/v2/vessel/planning/${activePlanUuid}/attachments`, undefined, USER_SHIP_NO_HANDOVER)).status).toBe(403);
    expect((await call("GET", `/api/v2/vessel/planning/attachments/${activeAttUuid}/raw`, undefined, USER_SHIP_NO_HANDOVER)).status).toBe(403);
    expect((await call("POST", `/api/v2/vessel/planning/${activePlanUuid}/attachments`, { fileName: "a.txt", fileData: "data:text/plain;base64,aGk=", fileType: "text/plain" }, USER_SHIP_NO_HANDOVER)).status).toBe(403);
    expect((await call("DELETE", `/api/v2/vessel/planning/${activePlanUuid}/attachments/${activeAttUuid}`, undefined, USER_SHIP_NO_HANDOVER)).status).toBe(403);

    // Out-of-scope Ship role WITH Handover rights: refused (403)
    expect((await call("GET", `/api/v2/vessel/planning/${activePlanUuid}/attachments`, undefined, USER_SHIP_OTHER_VESSEL)).status).toBe(403);
    expect((await call("POST", `/api/v2/vessel/planning/${activePlanUuid}/attachments`, { fileName: "a.txt", fileData: "data:text/plain;base64,aGk=", fileType: "text/plain" }, USER_SHIP_OTHER_VESSEL)).status).toBe(403);
    expect((await call("DELETE", `/api/v2/vessel/planning/${activePlanUuid}/attachments/${activeAttUuid}`, undefined, USER_SHIP_OTHER_VESSEL)).status).toBe(403);

    // Office View-only Handover role: upload and delete refused (403)
    expect((await call("POST", `/api/v2/vessel/planning/${activePlanUuid}/attachments`, { fileName: "a.txt", fileData: "data:text/plain;base64,aGk=", fileType: "text/plain" }, USER_WITH_ARCH_NO_EDIT)).status).toBe(403);
    expect((await call("DELETE", `/api/v2/vessel/planning/${activePlanUuid}/attachments/${activeAttUuid}`, undefined, USER_WITH_ARCH_NO_EDIT)).status).toBe(403);

    // Fully archived row: upload and delete refused (403) even with Handover Create/Delete + Crew List archived View
    expect((await call("POST", `/api/v2/vessel/planning/${fullyArchivedPlanUuid}/attachments`, { fileName: "a.txt", fileData: "data:text/plain;base64,aGk=", fileType: "text/plain" }, USER_WITH_ARCH_AND_EDIT)).status).toBe(403);
    expect((await call("DELETE", `/api/v2/vessel/planning/${fullyArchivedPlanUuid}/attachments/${archivedAttUuid}`, undefined, USER_WITH_ARCH_AND_EDIT)).status).toBe(403);

    // Ship role WITH Handover View/Create/Delete (seeded by 0296) on in-scope active row: read/upload/delete succeed
    expect((await call("GET", `/api/v2/vessel/planning/${activePlanUuid}/attachments`, undefined, USER_NO_ARCH)).status).toBe(200);
    expect((await call("GET", `/api/v2/vessel/planning/attachments/${activeAttUuid}/raw`, undefined, USER_NO_ARCH)).status).toBe(200);
    const uploaded = await call(
      "POST",
      `/api/v2/vessel/planning/${activePlanUuid}/attachments`,
      { fileName: "ship-handover.pdf", fileData: "data:application/pdf;base64,JVBERi0xLjQ=", fileType: "application/pdf", fileSize: 8 },
      USER_NO_ARCH,
    );
    expect(uploaded.status).toBe(201);
    const newAttUuid = uploaded.body.attUuid;
    expect(newAttUuid).toBeTruthy();
    const deleted = await call("DELETE", `/api/v2/vessel/planning/${activePlanUuid}/attachments/${newAttUuid}`, undefined, USER_NO_ARCH);
    expect(deleted.status).toBe(204);
  });
});
