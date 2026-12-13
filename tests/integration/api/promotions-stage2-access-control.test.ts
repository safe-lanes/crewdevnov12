import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { bootstrapMissingTestTables } from "../../helpers/private-schema";

vi.mock("@server/v2/db", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  const context = new AsyncLocalStorage();
  return {
    getDb: () => {
      const db = context.getStore();
      if (!db) throw new Error("Missing isolated promotions Stage 2 AC test tenant");
      return db;
    },
    promoStage2TestContext: context,
  };
});

const secret = "isolated-promotions-ac-stage2-key";
const schema = `promo_s2_${randomUUID().replaceAll("-", "")}`;
const control = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
let pool: Pool;
let app: express.Express;
const prior = { secret: process.env.JWT_SECRET, bypass: process.env.AUTH_BYPASS };

const vesselOwn = randomUUID();
const crewOnboard = randomUUID();
const empOnboard = "PROMO-S2-ONBOARD-01";

const roleIds = {
  admin: randomUUID(),
  officeTester: randomUUID(),
  officeViewOnly: randomUUID(),
  shipMaster: randomUUID(),
  legacyDeniedRole: randomUUID(),
};

const menuIds = {
  admin: randomUUID(),
  accessControl: randomUUID(),
  promotions: randomUUID(),
  promotionsAll: randomUUID(),
  pmCriteria: randomUUID(),
  pmApproval: randomUUID(),
  pmExecution: randomUUID(),
};

const userIds = {
  admin: 920001,
  officeTester: 920002,
  officeOther: 920003,
  officeViewOnly: 920004,
  shipMaster: 920005,
  legacyDeniedUser: 920006,
} as const;

const userUuids: Record<keyof typeof userIds, string> = {
  admin: randomUUID(),
  officeTester: randomUUID(),
  officeOther: randomUUID(),
  officeViewOnly: randomUUID(),
  shipMaster: randomUUID(),
  legacyDeniedUser: randomUUID(),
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
  const isShip = actor === "shipMaster";
  return jwt.sign(
    {
      id: userIds[actor],
      userType: isShip ? "Ship" : "Office",
      domain: "promo-s2",
      ...(vessels ? { vessels } : {}),
    },
    secret,
    { expiresIn: "1h" },
  );
}

function asActor(actor: keyof typeof userIds, vessels?: string[]) {
  const tok = tokenFor(actor, vessels);
  return {
    get: (p: string) => request(app).get(p).set("Authorization", `Bearer ${tok}`),
    post: (p: string, body: unknown = {}) => request(app).post(p).set("Authorization", `Bearer ${tok}`).send(body),
    put: (p: string, body: unknown = {}) => request(app).put(p).set("Authorization", `Bearer ${tok}`).send(body),
    patch: (p: string, body: unknown = {}) => request(app).patch(p).set("Authorization", `Bearer ${tok}`).send(body),
    delete: (p: string) => request(app).delete(p).set("Authorization", `Bearer ${tok}`),
  };
}

const defaultCompanyFormGrants = {
  view: false,
  fill_in: false,
  witness: false,
  sign_representative: false,
  void: false,
  void_completed: false,
  override_checklist: false,
};

async function savePromotionDenialsViaAccessControl(
  roleId: string,
  denies: Array<{ resource: string; action: "view" | "create" | "edit" | "delete" }>,
) {
  const res = await asActor("admin").put(
    `/api/v2/admin/access-control/roles/${roleId}/combined-permissions`,
    {
      permissions: [
        { menuId: menuIds.promotions, canview: true, cancreate: true, canedit: true, candelete: true },
        { menuId: menuIds.promotionsAll, canview: true, cancreate: true, canedit: true, candelete: true },
      ],
      companyFormGrants: defaultCompanyFormGrants,
      trainingComplianceAllowed: false,
      promotionSectionDenials: denies,
    },
  );
  return res;
}

const tinyPngBase64 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

let reviewUuid: string;
let seededAttUuid: string;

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
    "adm_resource_action_grants",
    "adm_access_control_audit",
    "crew_members_v2",
    "crew_assignments",
    "adm_promotion_hierarchies_v2",
    "promo_criteria_master_v2",
    "promotion_reviews_v2",
    "promo_criteria_status_v2",
    "promo_ces_tests_v2",
    "promo_criteria_comments_v2",
    "promo_training_comments_v2",
    "promo_training_needs_v2",
    "promo_approvals_v2",
    "promo_suitability_v2",
    "promo_checklist_progress_v2",
    "promo_checklist_attachments_v2",
    "promo_execution_ledger_v2",
  ];
  for (const t of tables) {
    await control.query(`CREATE TABLE ${ident(schema)}.${ident(t)} (LIKE public.${ident(t)} INCLUDING ALL)`);
  }
  await bootstrapMissingTestTables(control, schema);

  pool = new Pool({
    connectionString: process.env.TEST_DATABASE_URL,
    options: `-c search_path=${schema}`,
  });

  // Seed menus (using exact production routes)
  await insert("adm_menumaster_ac", { muid: menuIds.admin, name: "Admin", route: "/admin", parent_menu: null, is_active: true, is_deleted: false });
  await insert("adm_menumaster_ac", { muid: menuIds.accessControl, name: "Access Control", route: "/admin/access-control", parent_menu: menuIds.admin, is_active: true, is_deleted: false });
  await insert("adm_menumaster_ac", { muid: menuIds.promotions, name: "Promotions", route: "/promotions", parent_menu: null, is_active: true, is_deleted: false });
  await insert("adm_menumaster_ac", { muid: menuIds.promotionsAll, name: "Promotions All", route: "/promotions/all", parent_menu: menuIds.promotions, is_active: true, is_deleted: false });
  await insert("adm_menumaster_ac", { muid: menuIds.pmCriteria, name: "PM Criteria Review", route: "/promotions/criteria-review", parent_menu: menuIds.promotions, is_active: true, is_deleted: false });
  await insert("adm_menumaster_ac", { muid: menuIds.pmApproval, name: "PM Approval", route: "/promotions/approval", parent_menu: menuIds.promotions, is_active: true, is_deleted: false });
  await insert("adm_menumaster_ac", { muid: menuIds.pmExecution, name: "PM Execution", route: "/promotions/execution", parent_menu: menuIds.promotions, is_active: true, is_deleted: false });

  // Seed roles
  await insert("adm_rolemaster_ac", { ruid: roleIds.admin, assigned_role: "Admin", roletype: "Office", is_active: true, is_deleted: false, parent_owned: true });
  await insert("adm_rolemaster_ac", { ruid: roleIds.officeTester, assigned_role: "Office Tester", roletype: "Office", is_active: true, is_deleted: false });
  await insert("adm_rolemaster_ac", { ruid: roleIds.officeViewOnly, assigned_role: "Technical Dept - View", roletype: "Office", is_active: true, is_deleted: false });
  await insert("adm_rolemaster_ac", { ruid: roleIds.shipMaster, assigned_role: "Master", roletype: "Ship", is_active: true, is_deleted: false });
  await insert("adm_rolemaster_ac", { ruid: roleIds.legacyDeniedRole, assigned_role: "Legacy Denied Role", roletype: "Office", is_active: true, is_deleted: false });

  // Seed Access Control state + grant Access Control management to Admin
  await insert("adm_access_control_state", { singleton: true, category_ready: false });
  await insert("adm_resource_action_grants", {
    role_id: roleIds.admin,
    resource: "access_control",
    action: "manage",
    allowed: true,
    updated_by_uuid: userUuids.admin,
  });

  const grantMenu = (role_id: string, menu_id: string, v: boolean, c: boolean, e: boolean, d: boolean) =>
    insert("adm_roleaccess_ac", { role_id, menu_id, canview: v, cancreate: c, canedit: e, candelete: d, is_deleted: false });

  // Admin: full access
  await grantMenu(roleIds.admin, menuIds.admin, true, true, true, true);
  await grantMenu(roleIds.admin, menuIds.accessControl, true, true, true, true);
  await grantMenu(roleIds.admin, menuIds.promotions, true, true, true, true);
  await grantMenu(roleIds.admin, menuIds.promotionsAll, true, true, true, true);

  // Office Tester: full Promotions + Promotions All (we toggle section/checklist denials on this role in tests)
  await grantMenu(roleIds.officeTester, menuIds.promotions, true, true, true, true);
  await grantMenu(roleIds.officeTester, menuIds.promotionsAll, true, true, true, true);

  // Technical Dept - View pattern: Promotions View = true, Promotions All = all false
  await grantMenu(roleIds.officeViewOnly, menuIds.promotions, true, false, false, false);
  await grantMenu(roleIds.officeViewOnly, menuIds.promotionsAll, false, false, false, false);

  // Ship Master: Promotions View = true, Promotions All = full
  await grantMenu(roleIds.shipMaster, menuIds.promotions, true, true, true, true);
  await grantMenu(roleIds.shipMaster, menuIds.promotionsAll, true, true, true, true);

  // Legacy Denied Role: Promotions View = true, legacy /promotions/approval & /promotions/execution = false
  await grantMenu(roleIds.legacyDeniedRole, menuIds.promotions, true, false, false, false);
  await grantMenu(roleIds.legacyDeniedRole, menuIds.promotionsAll, true, false, false, false);
  await grantMenu(roleIds.legacyDeniedRole, menuIds.pmCriteria, true, false, false, false);
  await grantMenu(roleIds.legacyDeniedRole, menuIds.pmApproval, false, false, false, false);
  await grantMenu(roleIds.legacyDeniedRole, menuIds.pmExecution, false, false, false, false);

  // Apply REAL migration 0297 against the isolated schema!
  const migrationSql = fs.readFileSync(
    path.resolve("migrations/0297_adm_promotion_section_overrides.sql"),
    "utf8",
  );
  await pool.query(migrationSql);

  // Seed vessel, crew, assignment, and users
  await insert("master_vessels", { id: 9201, vessel_uuid: vesselOwn, vessel: "MV STAGE2", is_active: true, is_deleted: false });
  await insert("crew_members_v2", {
    crew_uuid: crewOnboard,
    emp_no: empOnboard,
    first_name: "Onboard",
    family_name: "Seafarer",
    present_rank: "2nd Officer",
    status: "On Board",
    is_deleted: false,
  });
  await insert("crew_assignments", {
    assign_uuid: randomUUID(),
    crew_uuid: crewOnboard,
    vessel_uuid: vesselOwn,
    is_current: true,
    assignment_type: "OnBoard",
    sign_on_date: "2026-09-01",
    sign_off_date: null,
    is_deleted: false,
  });

  await insert("master_users", { id: userIds.admin, user_uuid: userUuids.admin, email: "admin@test.local", role: "Admin", user_type: "Office", fullname: "Admin User", display_name: "Admin User" });
  await insert("master_users", { id: userIds.officeTester, user_uuid: userUuids.officeTester, email: "tester@test.local", role: "Office Tester", user_type: "Office", fullname: "Office Tester", display_name: "Office Tester" });
  await insert("master_users", { id: userIds.officeOther, user_uuid: userUuids.officeOther, email: "other@test.local", role: "Office Tester", user_type: "Office", fullname: "Other Office User", display_name: "Other Office User" });
  await insert("master_users", { id: userIds.officeViewOnly, user_uuid: userUuids.officeViewOnly, email: "techview@test.local", role: "Technical Dept - View", user_type: "Office", fullname: "Tech Dept Viewer", display_name: "Tech Dept Viewer" });
  await insert("master_users", { id: userIds.shipMaster, user_uuid: userUuids.shipMaster, email: "master@ship.local", role: "Master", user_type: "Ship", fullname: "Captain Master", display_name: "Captain Master", vessel_ids: "9201" });
  await insert("master_users", { id: userIds.legacyDeniedUser, user_uuid: userUuids.legacyDeniedUser, email: "legacy@test.local", role: "Legacy Denied Role", user_type: "Office", fullname: "Legacy User", display_name: "Legacy User" });

  // Mount real Express app with both /api/v2/admin and /api/v2/promotions
  const { authMiddleware } = await import("@server/middleware/authMiddleware");
  const adminRouter = (await import("@server/v2/admin/routes")).default;
  const promotionsRouter = (await import("@server/v2/promotions/routes")).default;
  const { promoStage2TestContext } = (await import("@server/v2/db")) as any;
  const db = drizzle(pool);

  app = express();
  app.use(express.json({ limit: "10mb" }));
  app.use((_req, _res, next) => promoStage2TestContext.run(db, next));
  app.use(authMiddleware);
  app.use("/api/v2/admin", adminRouter);
  app.use("/api/v2/promotions", promotionsRouter);

  // Seed a rich promotion review via Admin so all sections & checklist areas have stored data
  const createRes = await asActor("admin").post("/api/v2/promotions/reviews", {
    crewMemberId: empOnboard,
    promotionToRank: "Chief Officer",
    selectedVesselTypeForA2_3b: "Tanker",
    criteriaVerifiedStatus: JSON.stringify({ "a2.1": "yes" }),
    criteriaMeetsStatus: JSON.stringify({ "a2.1": "yes" }),
    cesTestsData: JSON.stringify([{ id: "ces-1", testId: "ces-1", description: "CES Nav", date: "2026-10-01", minScore: "70", score: "85", result: "Pass" }]),
    criteriaComments: JSON.stringify({
      "a2.1": [{ id: "cc-1", user: "Admin", text: "A2 comment" }],
      a3: { "tn-1": [{ id: "tc-1", user: "Admin", text: "A3 comment" }] },
      a4: [{ id: "a4-1", user: "Admin", text: "A4 reviewer comment" }],
    }),
    trainingNeeds: JSON.stringify([{ id: "tn-1", training: "BRM", correspondingInDB: "BRM", category: "Mandatory", status: "Pending" }]),
    partANotes: "Part A notes",
    approvalData: JSON.stringify([{ id: "ap-1", date: "2026-10-02", approver: "DPA", status: "Pending", approval: "", comments: "Part B approver", isFromPartA: false }]),
    promotionConfirmed: "yes",
    promotionTiming: "onboard",
    partBNotes: "Part B notes",
    b2VesselTypes: ["Oil Tanker"],
    b2FleetGroups: ["Fleet A"],
    selectedPosition: "Chief Officer",
    vesselAssigned: "MV STAGE2",
    promotionDate: "2026-11-01",
    partCNotes: "Part C notes",
    checklistProgressData: JSON.stringify({
      sections: [
        {
          id: "sec-1",
          title: "Navigation",
          assessmentPoints: [
            {
              id: "pt-1",
              text: "Passage planning",
              completed: true,
              verifications: [{ id: "ver-initial", verifierName: "Admin User", rank: "Admin", date: "10 Oct 26" }],
              comments: [
                { id: "c-legacy", userName: "Old Seafarer", rank: "2nd Officer", text: "Pre-Stage-2 comment", date: "01 Oct 26" },
                { id: "c-admin", userName: "Admin User", rank: "Admin", text: "Admin comment", date: "10 Oct 26" },
              ],
              attachments: [
                { id: "att-init", fileName: "evidence.png", fileSize: 68, type: "image/png", data: tinyPngBase64 },
              ],
            },
          ],
        },
      ],
    }),
  });
  expect(createRes.status).toBe(201);
  reviewUuid = createRes.body.reviewUuid;

  // Manually strip authorUserUuid/authorLogin from c-legacy in DB to simulate a true pre-Stage-2 authorless comment
  const cpRows = (await pool.query(`SELECT id, comments_data FROM promo_checklist_progress_v2 WHERE review_uuid = $1`, [reviewUuid])).rows;
  const parsedComments = JSON.parse(cpRows[0].comments_data).map((c: any) =>
    c.id === "c-legacy" ? { id: c.id, userName: c.userName, rank: c.rank, text: c.text, date: c.date } : c,
  );
  await pool.query(`UPDATE promo_checklist_progress_v2 SET comments_data = $1 WHERE id = $2`, [
    JSON.stringify(parsedComments),
    cpRows[0].id,
  ]);

  const attRows = (await pool.query(`SELECT att_uuid FROM promo_checklist_attachments_v2 WHERE is_deleted = false LIMIT 1`)).rows;
  seededAttUuid = attRows[0].att_uuid;
});

afterAll(async () => {
  process.env.JWT_SECRET = prior.secret;
  process.env.AUTH_BYPASS = prior.bypass;
  await pool?.end();
  await control.query(`DROP SCHEMA IF EXISTS ${ident(schema)} CASCADE`);
  await control.end();
});

describe("Promotions Access Control — Stage 2", () => {
  it("migration 0297 copies legacy route View denials into adm_promotion_section_overrides", async () => {
    const res = await asActor("admin").get(`/api/v2/admin/access-control/roles/${roleIds.legacyDeniedRole}/promotion-sections`);
    expect(res.status).toBe(200);
    expect(res.body.denies).toEqual([
      { resource: "promotion.part_b", action: "view" },
      { resource: "promotion.part_c", action: "view" },
    ]);

    const getRes = await asActor("legacyDeniedUser").get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.sectionView).toEqual({
      A1: "Allowed",
      A2: "Allowed",
      A3: "Allowed",
      A4: "Allowed",
      B: "Restricted",
      C: "Restricted",
    });
    expect(getRes.body.partBNotes).toBeNull();
    expect(getRes.body.partCNotes).toBeNull();
  });

  it("Technical Dept - View pattern (Promotions View = true, Promotions All = false) keeps viewing all sections & checklist", async () => {
    const myPerms = await asActor("officeViewOnly").get("/api/v2/admin/access-control/my-permissions");
    expect(myPerms.status).toBe(200);
    expect(myPerms.body.promotionSections.A1.view).toBe(true);
    expect(myPerms.body.promotionSections.A2.view).toBe(true);
    expect(myPerms.body.promotionSections.A2.edit).toBe(false);
    expect(myPerms.body.promotionSections.B.view).toBe(true);
    expect(myPerms.body.promotionSections.C.view).toBe(true);
    expect(myPerms.body.promotionChecklist.checklist.view).toBe(true);

    const getRes = await asActor("officeViewOnly").get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.sectionView).toEqual({
      A1: "Allowed",
      A2: "Allowed",
      A3: "Allowed",
      A4: "Allowed",
      B: "Allowed",
      C: "Allowed",
    });
    expect(getRes.body.partBNotes).toBe("Part B notes");
  });

  it("Access Control Save rejects unsupported actions on A1, Part C, Checklist, and Part B — Verify", async () => {
    for (const bad of [
      { resource: "promotion.part_a1", action: "edit" as const },
      { resource: "promotion.part_c", action: "create" as const },
      { resource: "promotion.part_c", action: "delete" as const },
      { resource: "promotion.checklist", action: "edit" as const },
      { resource: "promotion.checklist_verify", action: "edit" as const },
    ]) {
      const res = await savePromotionDenialsViaAccessControl(roleIds.officeTester, [bad]);
      expect(res.status).toBe(400);
    }
  });

  it("enforces every Review section row & action (A1, A2, A3, A4, Part B, Part C) through Access Control Save", async () => {
    // 1. A1 View denial
    expect((await savePromotionDenialsViaAccessControl(roleIds.officeTester, [{ resource: "promotion.part_a1", action: "view" }])).status).toBe(200);
    const a1Get = await asActor("officeTester").get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(a1Get.body.sectionView.A1).toBe("Restricted");

    // 2. A2 View / Create / Edit / Delete denials
    expect((await savePromotionDenialsViaAccessControl(roleIds.officeTester, [
      { resource: "promotion.part_a2", action: "view" },
      { resource: "promotion.part_a2", action: "create" },
      { resource: "promotion.part_a2", action: "edit" },
      { resource: "promotion.part_a2", action: "delete" },
    ])).status).toBe(200);
    const a2Get = await asActor("officeTester").get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(a2Get.body.sectionView.A2).toBe("Restricted");
    expect(JSON.parse(a2Get.body.cesTestsData)).toEqual([]);
    expect((await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      selectedVesselTypeForA2_3b: "Bulk Carrier",
    })).status).toBe(403);
    expect((await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      cesTestsData: JSON.stringify([
        { id: "ces-1", testId: "ces-1", description: "CES Nav", date: "2026-10-01", minScore: "70", score: "85", result: "Pass" },
        { id: "ces-2", testId: "ces-2", description: "New CES", date: "2026-10-05", minScore: "70", score: "90", result: "Pass" },
      ]),
    })).status).toBe(403);

    // 3. A3 View / Create / Edit / Delete denials
    expect((await savePromotionDenialsViaAccessControl(roleIds.officeTester, [
      { resource: "promotion.part_a3", action: "view" },
      { resource: "promotion.part_a3", action: "create" },
      { resource: "promotion.part_a3", action: "edit" },
      { resource: "promotion.part_a3", action: "delete" },
    ])).status).toBe(200);
    const a3Get = await asActor("officeTester").get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(a3Get.body.sectionView.A3).toBe("Restricted");
    expect(JSON.parse(a3Get.body.trainingNeeds)).toEqual([]);
    expect((await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      trainingNeeds: JSON.stringify([{ id: "tn-new", training: "ECDIS", category: "Mandatory", status: "Pending" }]),
    })).status).toBe(403);

    // 4. A4 View / Create / Edit / Delete denials
    expect((await savePromotionDenialsViaAccessControl(roleIds.officeTester, [
      { resource: "promotion.part_a4", action: "view" },
      { resource: "promotion.part_a4", action: "create" },
      { resource: "promotion.part_a4", action: "edit" },
      { resource: "promotion.part_a4", action: "delete" },
    ])).status).toBe(200);
    const a4Get = await asActor("officeTester").get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(a4Get.body.sectionView.A4).toBe("Restricted");
    expect(a4Get.body.partANotes).toBeNull();
    expect((await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      partANotes: "Attempted A4 change",
    })).status).toBe(403);

    // 5. Part B View / Create / Edit / Delete denials
    expect((await savePromotionDenialsViaAccessControl(roleIds.officeTester, [
      { resource: "promotion.part_b", action: "view" },
      { resource: "promotion.part_b", action: "create" },
      { resource: "promotion.part_b", action: "edit" },
      { resource: "promotion.part_b", action: "delete" },
    ])).status).toBe(200);
    const bGet = await asActor("officeTester").get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(bGet.body.sectionView.B).toBe("Restricted");
    expect(bGet.body.partBNotes).toBeNull();
    expect((await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      partBNotes: "Attempted Part B change",
    })).status).toBe(403);

    // 6. Part C View / Edit denials
    expect((await savePromotionDenialsViaAccessControl(roleIds.officeTester, [
      { resource: "promotion.part_c", action: "view" },
      { resource: "promotion.part_c", action: "edit" },
    ])).status).toBe(200);
    const cGet = await asActor("officeTester").get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(cGet.body.sectionView.C).toBe("Restricted");
    expect(cGet.body.partCNotes).toBeNull();
    expect((await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      partCNotes: "Attempted Part C change",
    })).status).toBe(403);

    // Reset denials for next tests
    expect((await savePromotionDenialsViaAccessControl(roleIds.officeTester, [])).status).toBe(200);
  });

  it("enforces every Checklist row & action (Checklist View, Completed & attachments, Comments, Verify) + raw attachment gating", async () => {
    // 1. Checklist View denied -> hides checklist + blocks raw attachment + blocks PATCH
    expect((await savePromotionDenialsViaAccessControl(roleIds.officeTester, [
      { resource: "promotion.checklist", action: "view" },
    ])).status).toBe(200);
    const clDeniedGet = await asActor("officeTester").get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(clDeniedGet.body.checklistView.checklist).toBe("Restricted");
    expect(JSON.parse(clDeniedGet.body.checklistProgressData).restricted).toBe(true);
    expect((await asActor("officeTester").get(`/api/v2/promotions/attachments/${seededAttUuid}/raw`)).status).toBe(403);

    // 2. Completed & attachments: View denied -> raw attachment 403; Edit/Create/Delete denied -> 403
    expect((await savePromotionDenialsViaAccessControl(roleIds.officeTester, [
      { resource: "promotion.checklist_completed", action: "view" },
    ])).status).toBe(200);
    expect((await asActor("officeTester").get(`/api/v2/promotions/attachments/${seededAttUuid}/raw`)).status).toBe(403);

    expect((await savePromotionDenialsViaAccessControl(roleIds.officeTester, [
      { resource: "promotion.checklist_completed", action: "edit" },
      { resource: "promotion.checklist_completed", action: "create" },
      { resource: "promotion.checklist_completed", action: "delete" },
    ])).status).toBe(200);
    const beforeCl = JSON.parse((await asActor("officeTester").get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`)).body.checklistProgressData);
    // Try unticking completed -> 403
    const untickPayload = structuredClone(beforeCl);
    untickPayload.sections[0].assessmentPoints[0].completed = false;
    expect((await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(untickPayload),
    })).status).toBe(403);
    // Try uploading attachment -> 403
    const uploadPayload = structuredClone(beforeCl);
    uploadPayload.sections[0].assessmentPoints[0].attachments.push({
      id: "att-new",
      fileName: "new.png",
      fileSize: 68,
      type: "image/png",
      data: tinyPngBase64,
    });
    expect((await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(uploadPayload),
    })).status).toBe(403);
    // Try removing attachment -> 403
    const removeAttPayload = structuredClone(beforeCl);
    removeAttPayload.sections[0].assessmentPoints[0].attachments = [];
    expect((await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(removeAttPayload),
    })).status).toBe(403);

    // 3. Comments Create denied -> 403
    expect((await savePromotionDenialsViaAccessControl(roleIds.officeTester, [
      { resource: "promotion.checklist_comments", action: "create" },
    ])).status).toBe(200);
    const addCommentPayload = structuredClone(beforeCl);
    addCommentPayload.sections[0].assessmentPoints[0].comments.push({
      id: "c-denied",
      userName: "Office Tester",
      rank: "Staff",
      text: "Blocked comment",
      date: "12 Dec 26",
    });
    expect((await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(addCommentPayload),
    })).status).toBe(403);

    // 4. Verify Create & Delete denied -> 403, while A2.5 progress still returns when Verify View is denied
    expect((await savePromotionDenialsViaAccessControl(roleIds.officeTester, [
      { resource: "promotion.checklist_verify", action: "view" },
      { resource: "promotion.checklist_verify", action: "create" },
      { resource: "promotion.checklist_verify", action: "delete" },
    ])).status).toBe(200);
    const verifyViewDeniedGet = await asActor("officeTester").get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(verifyViewDeniedGet.body.checklistView.verify).toBe("Restricted");
    const parsedWithVerifyDenied = JSON.parse(verifyViewDeniedGet.body.checklistProgressData);
    // A2.5 progress follows Checklist View only -> percentage still present even when Verify View is denied!
    expect(parsedWithVerifyDenied.progress.percentage).toBe(100);
    expect(parsedWithVerifyDenied.sections[0].assessmentPoints[0].verifications).toEqual([]);

    // Reset denials
    expect((await savePromotionDenialsViaAccessControl(roleIds.officeTester, [])).status).toBe(200);
  });

  it("enforces own-author comment rule and refuses edit/delete on pre-Stage-2 authorless comments with 403", async () => {
    const getBefore = await asActor("officeTester").get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    const cl = JSON.parse(getBefore.body.checklistProgressData);

    // 1. Pre-Stage-2 comment (c-legacy, no authorUserUuid/authorLogin) -> edit returns 403 for everyone (even Admin!)
    const editLegacy = structuredClone(cl);
    editLegacy.sections[0].assessmentPoints[0].comments = editLegacy.sections[0].assessmentPoints[0].comments.map((c: any) =>
      c.id === "c-legacy" ? { ...c, text: "Tampered legacy" } : c,
    );
    expect((await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(editLegacy),
    })).status).toBe(403);
    expect((await asActor("admin").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(editLegacy),
    })).status).toBe(403);

    // 2. Delete pre-Stage-2 comment -> 403 for everyone!
    const deleteLegacy = structuredClone(cl);
    deleteLegacy.sections[0].assessmentPoints[0].comments = deleteLegacy.sections[0].assessmentPoints[0].comments.filter(
      (c: any) => c.id !== "c-legacy",
    );
    expect((await asActor("admin").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(deleteLegacy),
    })).status).toBe(403);

    // 3. officeTester adds own comment -> server stamps authorUserUuid & authorLogin
    const addOwn = structuredClone(cl);
    addOwn.sections[0].assessmentPoints[0].comments.push({
      id: "c-own-1",
      userName: "Office Tester",
      rank: "Staff",
      text: "My Stage 2 comment",
      date: "12 Dec 26",
      authorUserUuid: "forged-uuid-must-be-ignored",
    });
    const addRes = await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(addOwn),
    });
    expect(addRes.status).toBe(200);
    const afterAdd = JSON.parse(addRes.body.checklistProgressData);
    const savedOwn = afterAdd.sections[0].assessmentPoints[0].comments.find((c: any) => c.id === "c-own-1");
    expect(savedOwn.authorUserUuid).toBe(userUuids.officeTester);
    expect(savedOwn.authorLogin).toBe("tester@test.local");

    // 4. Another user (officeOther) tries to edit or delete c-own-1 -> 403!
    const otherEdit = structuredClone(afterAdd);
    otherEdit.sections[0].assessmentPoints[0].comments = otherEdit.sections[0].assessmentPoints[0].comments.map((c: any) =>
      c.id === "c-own-1" ? { ...c, text: "Hijacked by other" } : c,
    );
    expect((await asActor("officeOther").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(otherEdit),
    })).status).toBe(403);

    const otherDelete = structuredClone(afterAdd);
    otherDelete.sections[0].assessmentPoints[0].comments = otherDelete.sections[0].assessmentPoints[0].comments.filter(
      (c: any) => c.id !== "c-own-1",
    );
    expect((await asActor("officeOther").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(otherDelete),
    })).status).toBe(403);

    // 5. Original author (officeTester) CAN edit and then delete own comment -> 200!
    const selfEdit = structuredClone(afterAdd);
    selfEdit.sections[0].assessmentPoints[0].comments = selfEdit.sections[0].assessmentPoints[0].comments.map((c: any) =>
      c.id === "c-own-1" ? { ...c, text: "Edited by author" } : c,
    );
    const editRes = await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(selfEdit),
    });
    expect(editRes.status).toBe(200);
    const afterEdit = JSON.parse(editRes.body.checklistProgressData);
    expect(afterEdit.sections[0].assessmentPoints[0].comments.find((c: any) => c.id === "c-own-1").text).toBe("Edited by author");

    const selfDelete = structuredClone(afterEdit);
    selfDelete.sections[0].assessmentPoints[0].comments = selfDelete.sections[0].assessmentPoints[0].comments.filter(
      (c: any) => c.id !== "c-own-1",
    );
    expect((await asActor("officeTester").patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(selfDelete),
    })).status).toBe(200);
  });

  it("safe-merge: Master with Verify allowed and Completed & attachments + Comments denied saves a verification without altering seafarer ticks, attachments, or others' comments", async () => {
    // Configure Master role via Access Control Save: deny Completed & attachments (all) and Comments (all), keep Verify allowed
    const saveDeniesRes = await savePromotionDenialsViaAccessControl(roleIds.shipMaster, [
      { resource: "promotion.checklist_completed", action: "view" },
      { resource: "promotion.checklist_completed", action: "create" },
      { resource: "promotion.checklist_completed", action: "edit" },
      { resource: "promotion.checklist_completed", action: "delete" },
      { resource: "promotion.checklist_comments", action: "view" },
      { resource: "promotion.checklist_comments", action: "create" },
      { resource: "promotion.checklist_comments", action: "edit" },
      { resource: "promotion.checklist_comments", action: "delete" },
    ]);
    expect(saveDeniesRes.status).toBe(200);

    // Master loads the review (receives redacted completed=false, attachments=[], comments=[])
    const masterGet = await asActor("shipMaster", [vesselOwn]).get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(masterGet.status).toBe(200);
    expect(masterGet.body.checklistView).toEqual({
      checklist: "Allowed",
      completed: "Restricted",
      comments: "Restricted",
      verify: "Allowed",
    });
    const masterCl = JSON.parse(masterGet.body.checklistProgressData);
    expect(masterCl.sections[0].assessmentPoints[0].completed).toBe(false);
    expect(masterCl.sections[0].assessmentPoints[0].attachments).toEqual([]);
    expect(masterCl.sections[0].assessmentPoints[0].comments).toEqual([]);

    // Master adds a verification (+ paired empty verification placeholder) and saves back the redacted shape
    masterCl.sections[0].assessmentPoints[0].verifications.push({
      id: "ver-master-1",
      verifierName: "Captain Master",
      rank: "Master",
      date: "13 Dec 26",
    });
    masterCl.sections[0].assessmentPoints[0].comments.push({
      id: "vcomment-ver-master-1",
      userName: "Captain Master",
      rank: "Master",
      text: "",
      date: "13 Dec 26",
      verificationId: "ver-master-1",
    });

    const masterSave = await asActor("shipMaster", [vesselOwn]).patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(masterCl),
    });
    expect(masterSave.status).toBe(200);

    // Admin reads the full review and verifies SAFE MERGE:
    // - Master's verification WAS persisted
    // - Seafarer's completed=true tick WAS preserved
    // - Seafarer's attachment WAS preserved
    // - Existing comments (c-legacy, c-admin) WERE preserved untouched
    const adminCheck = await asActor("admin").get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(adminCheck.status).toBe(200);
    const fullCl = JSON.parse(adminCheck.body.checklistProgressData);
    const pt = fullCl.sections[0].assessmentPoints[0];
    expect(pt.completed).toBe(true);
    expect(pt.attachments.some((a: any) => a.attUuid === seededAttUuid)).toBe(true);
    expect(pt.verifications.some((v: any) => v.id === "ver-master-1")).toBe(true);
    expect(pt.comments.some((c: any) => c.id === "c-legacy" && c.text === "Pre-Stage-2 comment")).toBe(true);
    expect(pt.comments.some((c: any) => c.id === "c-admin" && c.text === "Admin comment")).toBe(true);
  });
});
