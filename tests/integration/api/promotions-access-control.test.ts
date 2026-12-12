import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { randomUUID } from "node:crypto";
import { bootstrapMissingTestTables } from "../../helpers/private-schema";
import { promotionsAccessReport } from "../../../scripts/promotions-access-report.mjs";

vi.mock("@server/v2/db", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  const context = new AsyncLocalStorage();
  return {
    getDb: () => {
      const db = context.getStore();
      if (!db) throw new Error("Missing isolated promotions AC test tenant");
      return db;
    },
    promoAcTestContext: context,
  };
});

const secret = "isolated-promotions-ac-stage1-key";
const schema = `promo_ac_${randomUUID().replaceAll("-", "")}`;
const control = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
let pool: Pool;
let app: express.Express;
const prior = { secret: process.env.JWT_SECRET, bypass: process.env.AUTH_BYPASS };

const vesselOwn = randomUUID();
const vesselOther = randomUUID();
const crewOnboard = randomUUID();
const crewOnLeave = randomUUID();
const crewSignedOff = randomUUID();
const empOnboard = "PROMO-ONBOARD-01";
const empOnLeave = "PROMO-LEAVE-02";
const empSignedOff = "PROMO-SIGNOFF-03";

const userIds = {
  officeAdmin: 910001,
  officeEditor: 910002,
  officeViewOnly: 910003,
  dashboardOnly: 910004,
  noAccess: 910005,
  shipEditor: 910006,
  shipViewOnly: 910007,
  shipOtherVessel: 910008,
} as const;

const userUuids: Record<keyof typeof userIds, string> = {
  officeAdmin: randomUUID(),
  officeEditor: randomUUID(),
  officeViewOnly: randomUUID(),
  dashboardOnly: randomUUID(),
  noAccess: randomUUID(),
  shipEditor: randomUUID(),
  shipViewOnly: randomUUID(),
  shipOtherVessel: randomUUID(),
};

const ident = (s: string) => {
  if (!/^[a-z][a-z0-9_]*$/.test(s)) throw new Error(`Invalid test identifier: ${s}`);
  return `"${s}"`;
};

async function insert(table: string, supplied: Record<string, unknown>) {
  const columns = (
    await pool.query(
      `SELECT column_name, data_type FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = $2 AND is_nullable = 'NO'
         AND column_default IS NULL AND is_identity = 'NO'`,
      [schema, table],
    )
  ).rows;
  const data: Record<string, unknown> = { ...supplied };
  for (const col of columns) {
    if (!(col.column_name in data)) {
      data[col.column_name] = ["integer", "bigint"].includes(col.data_type)
        ? 1
        : col.data_type === "boolean"
          ? false
          : col.data_type.includes("timestamp")
            ? new Date()
            : col.data_type === "date"
              ? "2026-10-20"
              : randomUUID();
    }
  }
  const keys = Object.keys(data);
  await pool.query(
    `INSERT INTO ${ident(table)} (${keys.map(ident).join(",")})
     VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`,
    Object.values(data),
  );
}

function tokenFor(actor: keyof typeof userIds, vessels?: string[]) {
  const isShip = actor.startsWith("ship");
  return jwt.sign(
    {
      id: userIds[actor],
      userType: isShip ? "Ship" : "Office",
      domain: "promo-ac",
      ...(vessels ? { vessels } : {}),
    },
    secret,
    { expiresIn: "1h" },
  );
}

function req(actor: keyof typeof userIds, vessels?: string[]) {
  const tok = tokenFor(actor, vessels);
  return {
    get: (path: string) => request(app).get(path).set("Authorization", `Bearer ${tok}`),
    post: (path: string, body: unknown = {}) =>
      request(app).post(path).set("Authorization", `Bearer ${tok}`).send(body),
    patch: (path: string, body: unknown = {}) =>
      request(app).patch(path).set("Authorization", `Bearer ${tok}`).send(body),
    delete: (path: string) => request(app).delete(path).set("Authorization", `Bearer ${tok}`),
  };
}

let seededOnboardReviewUuid: string;
let seededOnLeaveReviewUuid: string;
let seededSignedOffReviewUuid: string;

beforeAll(async () => {
  process.env.JWT_SECRET = secret;
  process.env.AUTH_BYPASS = "false";

  await control.query(`CREATE SCHEMA ${ident(schema)}`);
  const tables = [
    "master_users",
    "master_vessels",
    "adm_rolemaster_ac",
    "adm_menumaster_ac",
    "adm_roleaccess_ac",
    "crew_members_v2",
    "crew_assignments",
    "adm_forms",
    "adm_promotion_hierarchies_v2",
    "promo_criteria_master_v2",
    "promotion_reviews_v2",
    "promo_criteria_status_v2",
    "promo_ces_tests_v2",
    "promo_criteria_comments_v2",
    "promo_training_comments_v2",
    "promo_training_needs_v2",
    "promo_approvals_v2",
    "promo_checklist_progress_v2",
    "promo_checklist_attachments_v2",
    "promo_suitability_v2",
    "promo_execution_ledger_v2",
    "vessel_planning_v2",
    "crew_sea_service",
  ];
  for (const table of tables) {
    const exists = await control.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
      [table],
    );
    if (exists.rowCount) {
      await control.query(
        `CREATE TABLE ${ident(schema)}.${ident(table)} (LIKE public.${ident(table)} INCLUDING ALL)`,
      );
    }
  }

  pool = new Pool({
    connectionString: process.env.TEST_DATABASE_URL,
    options: `-c search_path=${schema}`,
  });
  await bootstrapMissingTestTables(pool, schema);

  // Vessels
  await insert("master_vessels", {
    id: 9101,
    vessel_uuid: vesselOwn,
    vessel: "MV Stage1 Own",
    is_active: true,
    is_deleted: false,
  });
  await insert("master_vessels", {
    id: 9102,
    vessel_uuid: vesselOther,
    vessel: "MV Stage1 Other",
    is_active: true,
    is_deleted: false,
  });

  // Menus
  const menuPromotions = randomUUID();
  const menuPromotionsAll = randomUUID();
  const menuDashboard = randomUUID();
  const menuAdmin = randomUUID();
  const menuAccessControl = randomUUID();

  await insert("adm_menumaster_ac", {
    muid: menuPromotions,
    name: "Promotions",
    route: "/promotions",
    parent_menu: null,
    is_active: true,
    is_deleted: false,
  });
  await insert("adm_menumaster_ac", {
    muid: menuPromotionsAll,
    name: "Promotions All",
    route: "/promotions/all",
    parent_menu: menuPromotions,
    is_active: true,
    is_deleted: false,
  });
  await insert("adm_menumaster_ac", {
    muid: menuDashboard,
    name: "Dashboard",
    route: "/dashboard",
    parent_menu: null,
    is_active: true,
    is_deleted: false,
  });
  await insert("adm_menumaster_ac", {
    muid: menuAdmin,
    name: "Admin",
    route: "/admin",
    parent_menu: null,
    is_active: true,
    is_deleted: false,
  });
  await insert("adm_menumaster_ac", {
    muid: menuAccessControl,
    name: "Access Control",
    route: "/admin/access-control",
    parent_menu: menuAdmin,
    is_active: true,
    is_deleted: false,
  });

  // Roles & Grants
  const addRole = async (
    name: string,
    roletype: "Office" | "Ship",
    grants: Array<{
      menu: string;
      v?: boolean;
      c?: boolean;
      e?: boolean;
      d?: boolean;
    }>,
  ) => {
    const ruid = randomUUID();
    await insert("adm_rolemaster_ac", {
      ruid,
      assigned_role: name,
      roletype,
      is_active: true,
      is_deleted: false,
    });
    for (const g of grants) {
      await insert("adm_roleaccess_ac", {
        rauid: randomUUID(),
        role_id: ruid,
        menu_id: g.menu,
        canview: g.v ?? false,
        cancreate: g.c ?? false,
        canedit: g.e ?? false,
        candelete: g.d ?? false,
        is_deleted: false,
      });
    }
    return ruid;
  };

  await addRole("Stage1 Office Admin", "Office", [
    { menu: menuPromotions, v: true, c: true, e: true, d: true },
    { menu: menuPromotionsAll, v: true, c: true, e: true, d: true },
    { menu: menuDashboard, v: true },
    { menu: menuAdmin, v: true },
    { menu: menuAccessControl, v: true, e: true },
  ]);
  await addRole("Stage1 Office Editor", "Office", [
    { menu: menuPromotions, v: true, c: true, e: true, d: true },
    { menu: menuPromotionsAll, v: true, c: true, e: true, d: true },
  ]);
  await addRole("Stage1 Office ViewOnly", "Office", [
    { menu: menuPromotions, v: true },
    { menu: menuPromotionsAll, v: true },
  ]);
  await addRole("Stage1 Dashboard Only", "Office", [{ menu: menuDashboard, v: true }]);
  await addRole("Stage1 No Access", "Office", []);
  await addRole("Stage1 Ship Editor", "Ship", [
    { menu: menuPromotions, v: true, c: true, e: true, d: false },
    { menu: menuPromotionsAll, v: true, c: true, e: true, d: false },
  ]);
  await addRole("Stage1 Ship ViewOnly", "Ship", [
    { menu: menuPromotions, v: true },
    { menu: menuPromotionsAll, v: true },
  ]);

  // Users
  const addUser = async (
    key: keyof typeof userIds,
    role: string,
    userType: "Office" | "Ship",
    vesselIds: string | null = null,
  ) => {
    await insert("master_users", {
      id: userIds[key],
      user_uuid: userUuids[key],
      role,
      user_type: userType,
      vessel_ids: vesselIds,
      fullname: role,
      display_name: role,
    });
  };
  await addUser("officeAdmin", "Stage1 Office Admin", "Office");
  await addUser("officeEditor", "Stage1 Office Editor", "Office");
  await addUser("officeViewOnly", "Stage1 Office ViewOnly", "Office");
  await addUser("dashboardOnly", "Stage1 Dashboard Only", "Office");
  await addUser("noAccess", "Stage1 No Access", "Office");
  await addUser("shipEditor", "Stage1 Ship Editor", "Ship", "9101");
  await addUser("shipViewOnly", "Stage1 Ship ViewOnly", "Ship", "9101");
  await addUser("shipOtherVessel", "Stage1 Ship Editor", "Ship", "9102");

  // Crew members: 1 OnBoard on vesselOwn, 1 On Leave (no OnBoard assignment), 1 Signed Off from vesselOwn
  await insert("crew_members_v2", {
    crew_uuid: crewOnboard,
    emp_no: empOnboard,
    first_name: "Onboard",
    family_name: "Officer",
    present_rank: "2nd Officer",
    status: "On Board",
    is_deleted: false,
  });
  await insert("crew_assignments", {
    assign_uuid: randomUUID(),
    crew_uuid: crewOnboard,
    vessel_uuid: vesselOwn,
    assignment_type: "OnBoard",
    is_current: true,
    sign_on_date: "2026-09-01",
    sign_off_date: null,
    is_deleted: false,
  });

  await insert("crew_members_v2", {
    crew_uuid: crewOnLeave,
    emp_no: empOnLeave,
    first_name: "Leave",
    family_name: "Officer",
    present_rank: "2nd Officer",
    status: "On Leave",
    is_deleted: false,
  });
  await insert("crew_assignments", {
    assign_uuid: randomUUID(),
    crew_uuid: crewOnLeave,
    vessel_uuid: vesselOwn,
    assignment_type: "OnBoard",
    is_current: false,
    sign_on_date: "2026-01-01",
    sign_off_date: "2026-08-15",
    is_deleted: false,
  });

  await insert("crew_members_v2", {
    crew_uuid: crewSignedOff,
    emp_no: empSignedOff,
    first_name: "SignedOff",
    family_name: "Officer",
    present_rank: "2nd Officer",
    status: "On Leave",
    is_deleted: false,
  });
  await insert("crew_assignments", {
    assign_uuid: randomUUID(),
    crew_uuid: crewSignedOff,
    vessel_uuid: vesselOwn,
    assignment_type: "OnBoard",
    is_current: true,
    sign_on_date: "2026-01-01",
    sign_off_date: "2026-09-10",
    is_deleted: false,
  });

  // Promotion hierarchy: 2nd Officer -> Chief Officer
  await insert("adm_promotion_hierarchies_v2", {
    group_name: "Deck Officers",
    rank_path: JSON.stringify(["2nd Officer", "Chief Officer", "Master"]),
    is_active: true,
  });

  // Seed 3 reviews (one for each crew member)
  seededOnboardReviewUuid = randomUUID();
  seededOnLeaveReviewUuid = randomUUID();
  seededSignedOffReviewUuid = randomUUID();

  await insert("promotion_reviews_v2", {
    review_uuid: seededOnboardReviewUuid,
    crew_member_id: empOnboard,
    promotion_to_rank: "Chief Officer",
    status: "draft",
    is_deleted: false,
  });
  await insert("promotion_reviews_v2", {
    review_uuid: seededOnLeaveReviewUuid,
    crew_member_id: empOnLeave,
    promotion_to_rank: "Chief Officer",
    status: "draft",
    is_deleted: false,
  });
  await insert("promotion_reviews_v2", {
    review_uuid: seededSignedOffReviewUuid,
    crew_member_id: empSignedOff,
    promotion_to_rank: "Chief Officer",
    status: "draft",
    is_deleted: false,
  });

  // Express app with real authMiddleware + promotions routes
  const { authMiddleware } = await import("@server/middleware/authMiddleware");
  const promotionsRoutes = (await import("@server/v2/promotions/routes")).default;
  const dbMod = (await import("@server/v2/db")) as any;
  const db = drizzle(pool);

  app = express();
  app.use(express.json());
  app.use((_req, _res, next) => dbMod.promoAcTestContext.run(db, next));
  app.use(authMiddleware);
  app.use("/api/v2/promotions", promotionsRoutes);
});

afterAll(async () => {
  process.env.JWT_SECRET = prior.secret;
  process.env.AUTH_BYPASS = prior.bypass;
  await pool?.end();
  await control.query(`DROP SCHEMA IF EXISTS ${ident(schema)} CASCADE`);
  await control.end();
});

describe("Promotions Access Control — Stage 1", () => {
  it("blocks roles without Promotions All Edit from saving review changes (POST & PATCH)", async () => {
    const createRes = await req("officeViewOnly").post("/api/v2/promotions/reviews", {
      crewMemberId: empOnboard,
      promotionToRank: "Chief Officer",
      status: "draft",
    });
    expect(createRes.status).toBe(403);

    const patchRes = await req("officeViewOnly").patch(
      `/api/v2/promotions/reviews/${seededOnboardReviewUuid}`,
      {
        criteriaVerifiedStatus: JSON.stringify({ "a2.1": "yes" }),
      },
    );
    expect(patchRes.status).toBe(403);

    const noAccessRead = await req("noAccess").get("/api/v2/promotions/reviews");
    expect(noAccessRead.status).toBe(403);
  });

  it("allows a View-only vessel role (onboard crew) to save a checklist verification but blocks A2 criteria edits", async () => {
    const checklistPayload = JSON.stringify({
      sections: [
        {
          id: "sec-1",
          title: "Navigation",
          assessmentPoints: [
            {
              id: "pt-1",
              text: "Bridge watchkeeping",
              completed: true,
              verifications: [
                {
                  id: "ver-1",
                  verifierName: "Capt. Test",
                  rank: "Master",
                  date: "2026-12-12",
                },
              ],
              attachments: [],
              comments: [],
            },
          ],
        },
      ],
    });

    const checklistOk = await req("shipViewOnly", [vesselOwn]).patch(
      `/api/v2/promotions/reviews/${seededOnboardReviewUuid}`,
      { checklistProgressData: checklistPayload },
    );
    expect(checklistOk.status).toBe(200);

    const a2Blocked = await req("shipViewOnly", [vesselOwn]).patch(
      `/api/v2/promotions/reviews/${seededOnboardReviewUuid}`,
      {
        checklistProgressData: checklistPayload,
        criteriaVerifiedStatus: JSON.stringify({ "a2.1": "yes" }),
      },
    );
    expect(a2Blocked.status).toBe(403);
  });

  it("restricts vessel logins to currently OnBoard crew only (blocks on-leave, signed-off, and other-vessel crew)", async () => {
    // GET /reviews returns ONLY onboard crew for shipEditor
    const listRes = await req("shipEditor", [vesselOwn]).get("/api/v2/promotions/reviews");
    expect(listRes.status).toBe(200);
    const crewIds = listRes.body.map((r: any) => r.crewMemberId);
    expect(crewIds).toEqual([empOnboard]);

    // Detail reads for on-leave and signed-off crew are 403
    expect(
      (await req("shipEditor", [vesselOwn]).get(`/api/v2/promotions/reviews/by-uuid/${seededOnLeaveReviewUuid}`))
        .status,
    ).toBe(403);
    expect(
      (await req("shipEditor", [vesselOwn]).get(`/api/v2/promotions/reviews/by-uuid/${seededSignedOffReviewUuid}`))
        .status,
    ).toBe(403);
    expect(
      (await req("shipEditor", [vesselOwn]).get(`/api/v2/promotions/reviews/crew/${empOnLeave}`)).status,
    ).toBe(403);

    // PATCH on on-leave and signed-off crew is 403
    expect(
      (
        await req("shipEditor", [vesselOwn]).patch(
          `/api/v2/promotions/reviews/${seededOnLeaveReviewUuid}`,
          { partANotes: "Should fail" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await req("shipEditor", [vesselOwn]).patch(
          `/api/v2/promotions/reviews/${seededSignedOffReviewUuid}`,
          { partANotes: "Should fail" },
        )
      ).status,
    ).toBe(403);

    // Ship user on a different vessel gets empty list and 403 on detail
    const otherList = await req("shipOtherVessel", [vesselOther]).get("/api/v2/promotions/reviews");
    expect(otherList.status).toBe(200);
    expect(otherList.body).toEqual([]);
    expect(
      (await req("shipOtherVessel", [vesselOther]).get(`/api/v2/promotions/reviews/by-uuid/${seededOnboardReviewUuid}`))
        .status,
    ).toBe(403);
  });

  it("blocks vessel logins from writing Part B (Approval) or Part C (Execution), while allowing Part A saves", async () => {
    // Part A edit by shipEditor on onboard crew succeeds
    const partAOk = await req("shipEditor", [vesselOwn]).patch(
      `/api/v2/promotions/reviews/${seededOnboardReviewUuid}`,
      { partANotes: "Master Part A comment" },
    );
    expect(partAOk.status).toBe(200);

    // Part B writes blocked
    expect(
      (
        await req("shipEditor", [vesselOwn]).patch(
          `/api/v2/promotions/reviews/${seededOnboardReviewUuid}`,
          { partBNotes: "Ship trying Part B" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await req("shipEditor", [vesselOwn]).patch(
          `/api/v2/promotions/reviews/${seededOnboardReviewUuid}`,
          { promotionConfirmed: "yes" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await req("shipEditor", [vesselOwn]).patch(
          `/api/v2/promotions/reviews/${seededOnboardReviewUuid}`,
          { status: "approved" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await req("shipEditor", [vesselOwn]).patch(
          `/api/v2/promotions/reviews/${seededOnboardReviewUuid}`,
          {
            approvalData: JSON.stringify([
              { id: "approver-1", approver: "Office Mgr", approval: "approved", status: "Approved", isFromPartA: true },
            ]),
          },
        )
      ).status,
    ).toBe(403);

    // Part C writes blocked
    expect(
      (
        await req("shipEditor", [vesselOwn]).patch(
          `/api/v2/promotions/reviews/${seededOnboardReviewUuid}`,
          { partCNotes: "Ship trying Part C" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await req("shipEditor", [vesselOwn]).patch(
          `/api/v2/promotions/reviews/${seededOnboardReviewUuid}`,
          { promotionDate: "2026-12-10" },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await req("shipEditor", [vesselOwn]).patch(
          `/api/v2/promotions/reviews/${seededOnboardReviewUuid}`,
          { status: "completed" },
        )
      ).status,
    ).toBe(403);
  });

  it("allows Office Editor to write Part A/B/C and derives actor strictly from req.user (ignoring req.body.auditUserUuid)", async () => {
    const spoofedActor = "00000000-0000-0000-0000-00000000dead";

    // PATCH with spoofed auditUserUuid
    const patchRes = await req("officeEditor").patch(
      `/api/v2/promotions/reviews/${seededOnLeaveReviewUuid}`,
      {
        partANotes: "Office Part A",
        partBNotes: "Office Part B",
        partCNotes: "Office Part C",
        auditUserUuid: spoofedActor,
      },
    );
    expect(patchRes.status).toBe(200);

    const dbRow = (
      await pool.query(
        `SELECT updated_by_uuid FROM promotion_reviews_v2 WHERE review_uuid = $1`,
        [seededOnLeaveReviewUuid],
      )
    ).rows[0];
    expect(dbRow.updated_by_uuid).toBe(userUuids.officeEditor);
    expect(dbRow.updated_by_uuid).not.toBe(spoofedActor);

    // DELETE also records actor from login and requires Promotions All Delete
    expect(
      (await req("shipEditor", [vesselOwn]).delete(`/api/v2/promotions/reviews/${seededOnboardReviewUuid}`)).status,
    ).toBe(403);

    const delRes = await req("officeEditor").delete(`/api/v2/promotions/reviews/${seededSignedOffReviewUuid}`);
    expect(delRes.status).toBe(200);
    const delRow = (
      await pool.query(
        `SELECT is_deleted, updated_by_uuid FROM promotion_reviews_v2 WHERE review_uuid = $1`,
        [seededSignedOffReviewUuid],
      )
    ).rows[0];
    expect(delRow.is_deleted).toBe(true);
    expect(delRow.updated_by_uuid).toBe(userUuids.officeEditor);
  });

  it("allows Dashboard View to read GET /reviews but blocks detail reads, criteria-master, and writes", async () => {
    const listRes = await req("dashboardOnly").get("/api/v2/promotions/reviews");
    expect(listRes.status).toBe(200);
    expect(Array.isArray(listRes.body)).toBe(true);
    expect(listRes.body.length).toBeGreaterThanOrEqual(2);

    expect((await req("dashboardOnly").get("/api/v2/promotions/criteria-master")).status).toBe(403);
    expect(
      (await req("dashboardOnly").get(`/api/v2/promotions/reviews/by-uuid/${seededOnboardReviewUuid}`)).status,
    ).toBe(403);
    expect(
      (
        await req("dashboardOnly").patch(`/api/v2/promotions/reviews/${seededOnboardReviewUuid}`, {
          partANotes: "Denied",
        })
      ).status,
    ).toBe(403);
  });

  it("gates POST /reviews/backfill to Office + Admin View + Access Control Edit only", async () => {
    expect((await req("shipEditor", [vesselOwn]).post("/api/v2/promotions/reviews/backfill?dryRun=true")).status).toBe(
      403,
    );
    expect((await req("officeEditor").post("/api/v2/promotions/reviews/backfill?dryRun=true")).status).toBe(403);
    expect((await req("officeViewOnly").post("/api/v2/promotions/reviews/backfill?dryRun=true")).status).toBe(403);

    const adminRes = await req("officeAdmin").post("/api/v2/promotions/reviews/backfill?dryRun=true");
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.dryRun).toBe(true);
  });

  it("reports affected roles accurately in the read-only promotionsAccessReport", async () => {
    const report = await promotionsAccessReport(pool);
    expect(report.missingMenus).toEqual([]);
    expect(report.stopRequired).toBe(false);
    expect(report.rolesLosingReviewEdit.map((r: any) => r.role)).toContain("Stage1 Office ViewOnly");
    expect(report.rolesLosingReviewEdit.map((r: any) => r.role)).toContain("Stage1 Ship ViewOnly");
    expect(report.shipRolesApprovedNarrowing.map((r: any) => r.role)).toEqual(
      expect.arrayContaining(["Stage1 Ship Editor", "Stage1 Ship ViewOnly"]),
    );
    expect(report.rolesLosingBackfill.map((r: any) => r.role)).not.toContain("Stage1 Office Admin");
    expect(report.rolesLosingBackfill.map((r: any) => r.role)).toContain("Stage1 Office Editor");
  });
});
