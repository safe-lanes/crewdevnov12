// @vitest-environment node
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
      if (!db) throw new Error("Missing isolated promotions A2 derived-field test tenant");
      return db;
    },
    promoA2DerivedTestContext: context,
  };
});

const secret = "isolated-promotions-a2-derived-key";
const schema = `promo_a2d_${randomUUID().replaceAll("-", "")}`;
const control = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
let pool: Pool;
let app: express.Express;
const prior = { secret: process.env.JWT_SECRET, bypass: process.env.AUTH_BYPASS };

const vesselUuid = randomUUID();
const crewUuid = randomUUID();
const empNo = "PROMO-A2D-01";
const reviewUuid = randomUUID();

const menuPromotionsId = randomUUID();
const menuPromotionsAllId = randomUUID();
const roleMasterId = randomUUID();
const masterUserId = 945001;
const masterUserUuid = randomUUID();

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
              ? "2026-04-10"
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

function asMaster() {
  const tok = jwt.sign(
    { id: masterUserId, userType: "Ship", domain: "promo-a2d", vessels: [vesselUuid] },
    secret,
    { expiresIn: "1h" },
  );
  return {
    get: (p: string) => request(app).get(p).set("Authorization", `Bearer ${tok}`),
    patch: (p: string, body: unknown = {}) => request(app).patch(p).set("Authorization", `Bearer ${tok}`).send(body),
  };
}

beforeAll(async () => {
  if (process.env.TEST_DATABASE_VERIFIED !== "true") {
    throw new Error("Isolated TEST_DATABASE_URL is required.");
  }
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

  const migrationSql = fs.readFileSync(
    path.resolve("migrations/0297_adm_promotion_section_overrides.sql"),
    "utf8",
  );
  await pool.query(migrationSql);

  await insert("adm_menumaster_ac", { muid: menuPromotionsId, name: "Promotions", route: "/promotions", parent_menu: null, is_active: true, is_deleted: false });
  await insert("adm_menumaster_ac", { muid: menuPromotionsAllId, name: "Promotions All", route: "/promotions/all", parent_menu: menuPromotionsId, is_active: true, is_deleted: false });
  await insert("adm_access_control_state", { singleton: true, category_ready: false });

  // Ship Vessel Master: A2 View-only; A3 & A4 editable
  await insert("adm_rolemaster_ac", { ruid: roleMasterId, assigned_role: "Vessel Admin", roletype: "Ship", is_active: true, is_deleted: false });
  await insert("adm_roleaccess_ac", { role_id: roleMasterId, menu_id: menuPromotionsId, canview: true, cancreate: true, canedit: true, candelete: true, is_deleted: false });
  await insert("adm_roleaccess_ac", { role_id: roleMasterId, menu_id: menuPromotionsAllId, canview: true, cancreate: true, canedit: true, candelete: true, is_deleted: false });
  for (const action of ["create", "edit", "delete"]) {
    await pool.query(
      `INSERT INTO adm_promotion_section_overrides(role_id, resource_key, action, decision, updated_by_uuid)
       VALUES ($1, 'promotion.part_a2', $2, 'deny', $3)`,
      [roleMasterId, action, masterUserUuid],
    );
  }

  await insert("master_vessels", { id: 9451, vessel_uuid: vesselUuid, vessel: "vessel 04", is_active: true, is_deleted: false });
  await insert("master_users", {
    id: masterUserId,
    user_uuid: masterUserUuid,
    fullname: "Vessel User 1",
    display_name: "Vessel User 1",
    email: "master@vessel04.local",
    user_type: "Ship",
    role: "Vessel Admin",
    designation: "MASTER",
    vessel_ids: "9451",
  });

  await insert("crew_members_v2", {
    crew_uuid: crewUuid,
    emp_no: empNo,
    first_name: "SANJAY",
    family_name: "KUMAR",
    present_rank: "3rd Engineer",
    status: "On Board",
    is_deleted: false,
  });
  await insert("crew_assignments", {
    assign_uuid: randomUUID(),
    crew_uuid: crewUuid,
    vessel_uuid: vesselUuid,
    is_current: true,
    assignment_type: "OnBoard",
    sign_on_date: "2026-03-01",
    sign_off_date: null,
    is_deleted: false,
  });

  await insert("promotion_reviews_v2", {
    review_uuid: reviewUuid,
    crew_member_id: empNo,
    promotion_to_rank: "2nd Engineer",
    status: "draft",
    selected_vessel_type_for_a2_3b: null,
    is_lock_form: false,
    is_deleted: false,
  });

  // Mirror Sanjay Kumar's Review 72 stored A2 criteria rows (including a2.5 verified_status = NULL and shifted meets_status)
  for (const row of [
    { criteria_code: "a2.1", verified_status: "yes", meets_status: "pending" },
    { criteria_code: "a2.2", verified_status: "yes", meets_status: "yes" },
    { criteria_code: "a2.3", verified_status: "", meets_status: "yes" },
    { criteria_code: "a2.3b", verified_status: "yes", meets_status: "pending" },
    { criteria_code: "a2.5", verified_status: null, meets_status: "pending" },
    { criteria_code: "a2.6", verified_status: "", meets_status: "pending" },
    { criteria_code: "a2.6a", verified_status: "yes", meets_status: "pending" },
  ]) {
    await insert("promo_criteria_status_v2", {
      cs_uuid: randomUUID(),
      review_uuid: reviewUuid,
      criteria_code: row.criteria_code,
      verified_status: row.verified_status,
      meets_status: row.meets_status,
      is_deleted: false,
    });
  }
  await insert("promo_ces_tests_v2", {
    ct_uuid: randomUUID(),
    review_uuid: reviewUuid,
    test_id: "1",
    description: "English",
    min_score: "75",
    date: null,
    score: null,
    result: null,
    is_deleted: false,
  });

  const db = drizzle(pool);
  const { promoA2DerivedTestContext } = (await import("@server/v2/db")) as any;
  const { authMiddleware } = await import("@server/middleware/authMiddleware");
  const promotionsRoutes = (await import("@server/v2/promotions/routes")).default;

  app = express();
  app.use(express.json());
  app.use((_req, _res, next) => promoA2DerivedTestContext.run(db, next));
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

describe("Promotions A2 View-only saves with shifted calculated A2 values", () => {
  it("allows an A2 View-only role to save A3 and A4 changes even when browser-calculated A2 values shifted and a2.5 is empty string", async () => {
    const master = asMaster();
    const before = await master.get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(before.status).toBe(200);
    const storedVerified = JSON.parse(before.body.criteriaVerifiedStatus);
    expect(storedVerified["a2.5"]).toBeUndefined(); // NULL in DB is omitted

    // Simulate browser sending shifted criteriaMeetsStatus + a2.5: "" while editing A3 and A4
    const res = await master.patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      criteriaVerifiedStatus: JSON.stringify({ ...storedVerified, "a2.5": "" }),
      criteriaMeetsStatus: JSON.stringify({
        "a2.1": "yes",
        "a2.2": "no",
        "a2.3": "pending", // shifted from stored "yes"
        "a2.3b": "pending",
        "a2.5": "pending",
        "a2.6": "yes", // shifted from stored "pending"
        "a2.6a": "pending",
      }),
      trainingNeeds: JSON.stringify([
        {
          id: "tn-a3-1",
          training: "Engine Room Resource Management",
          correspondingInDB: "ERM",
          category: "Mandatory",
          status: "Pending",
        },
      ]),
      criteriaComments: JSON.stringify({
        a4: [{ id: "a4-master-1", user: "Vessel User 1", text: "Recommended after ERM completion." }],
      }),
    });

    expect(res.status).toBe(200);
    const savedTn = JSON.parse(res.body.trainingNeeds);
    expect(savedTn).toHaveLength(1);
    expect(savedTn[0].training).toBe("Engine Room Resource Management");

    const savedComments = JSON.parse(res.body.criteriaComments);
    expect(savedComments.a4).toHaveLength(1);
    expect(savedComments.a4[0].text).toBe("Recommended after ERM completion.");

    // Stored criteriaMeetsStatus must remain untouched because Master lacks A2 Edit
    const savedMeets = JSON.parse(res.body.criteriaMeetsStatus);
    expect(savedMeets["a2.3"]).toBe("yes");
    expect(savedMeets["a2.6"]).toBe("pending");
  });

  it("still refuses genuine A2 edits by the same A2 View-only role with 403", async () => {
    const master = asMaster();
    const before = await master.get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    const storedVerified = JSON.parse(before.body.criteriaVerifiedStatus);

    // 1. Changing an existing verified status
    const resVerifiedEdit = await master.patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      criteriaVerifiedStatus: JSON.stringify({ ...storedVerified, "a2.1": "no" }),
    });
    expect(resVerifiedEdit.status).toBe(403);
    expect(resVerifiedEdit.body.message).toBe("You do not have permission to edit A2 Minimum Promotion Criteria.");

    // 2. Setting a previously empty/null verified status to "yes"
    const resVerifiedSet = await master.patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      criteriaVerifiedStatus: JSON.stringify({ ...storedVerified, "a2.5": "yes" }),
    });
    expect(resVerifiedSet.status).toBe(403);
    expect(resVerifiedSet.body.message).toBe("You do not have permission to edit A2 Minimum Promotion Criteria.");

    // 3. Changing selectedVesselTypeForA2_3b
    const resVesselType = await master.patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      selectedVesselTypeForA2_3b: "Oil Tanker",
    });
    expect(resVesselType.status).toBe(403);
    expect(resVesselType.body.message).toBe("You do not have permission to edit A2 Minimum Promotion Criteria.");

    // 4. Editing a CES test score
    const resCes = await master.patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      cesTestsData: JSON.stringify([
        { id: "1", testId: "1", description: "English", date: "2026-12-01", minScore: "75", score: "88", result: "Pass" },
      ]),
    });
    expect(resCes.status).toBe(403);
    expect(resCes.body.message).toBe("You do not have permission to edit entries in A2 Minimum Promotion Criteria.");
  });
});
