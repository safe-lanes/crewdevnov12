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
      if (!db) throw new Error("Missing isolated promotions completion hook test tenant");
      return db;
    },
    promoCompletionTestContext: context,
  };
});

const secret = "isolated-promotions-completion-hook-key";
const schema = `promo_ch_${randomUUID().replaceAll("-", "")}`;
const control = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
let pool: Pool;
let app: express.Express;
const prior = { secret: process.env.JWT_SECRET, bypass: process.env.AUTH_BYPASS };

const vesselUuid = randomUUID();
const crewLegacyUuid = randomUUID();
const crewLiveUuid = randomUUID();
const empLegacy = "PROMO-CH-LEG-01";
const empLive = "PROMO-CH-LIVE-01";

const roleOfficeId = randomUUID();
const menuPromotionsId = randomUUID();
const menuPromotionsAllId = randomUUID();
const officeUserId = 930001;
const officeUserUuid = randomUUID();

const legacyReviewUuid = randomUUID();
const liveReviewUuid = randomUUID();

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

function asOffice() {
  const tok = jwt.sign(
    { id: officeUserId, userType: "Office", domain: "promo-ch" },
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
    "crew_sea_service",
    "vessel_planning",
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

  await insert("adm_menumaster_ac", { muid: menuPromotionsId, name: "Promotions", route: "/promotions", parent_menu: null, is_active: true, is_deleted: false });
  await insert("adm_menumaster_ac", { muid: menuPromotionsAllId, name: "Promotions All", route: "/promotions/all", parent_menu: menuPromotionsId, is_active: true, is_deleted: false });
  await insert("adm_rolemaster_ac", { ruid: roleOfficeId, assigned_role: "Crewing Executive", roletype: "Office", is_active: true, is_deleted: false });
  await insert("adm_access_control_state", { singleton: true, category_ready: false });
  await insert("adm_roleaccess_ac", { role_id: roleOfficeId, menu_id: menuPromotionsId, canview: true, cancreate: true, canedit: true, candelete: true, is_deleted: false });
  await insert("adm_roleaccess_ac", { role_id: roleOfficeId, menu_id: menuPromotionsAllId, canview: true, cancreate: true, canedit: true, candelete: true, is_deleted: false });
  const migrationSql = fs.readFileSync(
    path.resolve("migrations/0297_adm_promotion_section_overrides.sql"),
    "utf8",
  );
  await pool.query(migrationSql);
  await insert("master_users", {
    id: officeUserId,
    user_uuid: officeUserUuid,
    fullname: "Crewing Executive Tester",
    display_name: "Crewing Executive Tester",
    email: "crewing.exec@test.local",
    user_type: "Office",
    role: "Crewing Executive",
    designation: "Crew Manager",
  });
  await insert("master_vessels", { vessel_uuid: vesselUuid, vessel: "MV Completion Test", is_active: true, is_deleted: false });

  // Hierarchy: 2nd Officer -> Chief Officer -> Master
  await insert("adm_promotion_hierarchies_v2", {
    ph_uuid: randomUUID(),
    group_name: "Deck Officers",
    rank_path: JSON.stringify(["2nd Officer", "Chief Officer", "Master"]),
    is_deleted: false,
  });

  // Crew 1: Legacy completed review with NO ledger row (still at 2nd Officer in crew_members_v2)
  await insert("crew_members_v2", {
    crew_uuid: crewLegacyUuid,
    emp_no: empLegacy,
    first_name: "Legacy",
    family_name: "Seafarer",
    present_rank: "2nd Officer",
    status: "On Board",
    is_deleted: false,
  });
  await insert("crew_assignments", {
    assign_uuid: randomUUID(),
    crew_uuid: crewLegacyUuid,
    vessel_uuid: vesselUuid,
    is_current: true,
    assignment_type: "OnBoard",
    sign_on_date: "2026-03-01",
    sign_off_date: null,
    is_deleted: false,
  });
  await insert("crew_sea_service", {
    sea_uuid: randomUUID(),
    crew_uuid: crewLegacyUuid,
    service_type: "company",
    vessel_name: "MV Completion Test",
    vessel_uuid: vesselUuid,
    rank: "2nd Officer",
    from_date: "2026-03-01",
    to_date: null,
    is_deleted: false,
  });
  await insert("promotion_reviews_v2", {
    review_uuid: legacyReviewUuid,
    crew_member_id: empLegacy,
    promotion_to_rank: "Chief Officer",
    promotion_confirmed: "yes",
    vessel_assigned: vesselUuid,
    promotion_date: "2026-04-10",
    promotion_timing: "on-board",
    status: "completed",
    is_lock_form: false,
    form_version_id: 1,
    form_version_uuid: randomUUID(),
    is_deleted: false,
  });
  await insert("promo_checklist_progress_v2", {
    cp_uuid: randomUUID(),
    review_uuid: legacyReviewUuid,
    section_id: "B1",
    assessment_point_id: "B1.1",
    section_title: "Leadership",
    assessment_point_text: "Demonstrates leadership",
    completed: true,
    verifications_data: JSON.stringify([]),
    comments_data: JSON.stringify([]),
    sort_order: 0,
    is_deleted: false,
  });

  // Crew 2: Approved review ready for genuine Part C completion (prior-joining or on-board)
  await insert("crew_members_v2", {
    crew_uuid: crewLiveUuid,
    emp_no: empLive,
    first_name: "Live",
    family_name: "Promotee",
    present_rank: "2nd Officer",
    status: "On Leave",
    is_deleted: false,
  });
  await insert("crew_sea_service", {
    sea_uuid: randomUUID(),
    crew_uuid: crewLiveUuid,
    service_type: "company",
    vessel_name: "MV Completion Test",
    vessel_uuid: vesselUuid,
    rank: "2nd Officer",
    from_date: "2026-03-01",
    to_date: null,
    is_deleted: false,
  });
  await insert("promotion_reviews_v2", {
    review_uuid: liveReviewUuid,
    crew_member_id: empLive,
    promotion_to_rank: "Chief Officer",
    promotion_confirmed: "yes",
    vessel_assigned: vesselUuid,
    promotion_date: "2026-04-15",
    promotion_timing: "prior-joining",
    status: "approved",
    is_lock_form: false,
    form_version_id: 1,
    form_version_uuid: randomUUID(),
    is_deleted: false,
  });

  const db = drizzle(pool);
  const { promoCompletionTestContext } = (await import("@server/v2/db")) as any;
  const { authMiddleware } = await import("@server/middleware/authMiddleware");
  const promotionsRoutes = (await import("@server/v2/promotions/routes")).default;

  app = express();
  app.use(express.json());
  app.use((_req, _res, next) => promoCompletionTestContext.run(db, next));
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

describe("Promotions completion hook transition guard", () => {
  it("never executes promotion propagation when editing A2, A3, A4, or checklist on an already-completed legacy review without a ledger row", async () => {
    const office = asOffice();

    // 1. Edit A2
    const resA2 = await office.patch(`/api/v2/promotions/reviews/${legacyReviewUuid}`, {
      criteriaVerifiedStatus: JSON.stringify({ "a2.1": "yes" }),
      criteriaMeetsStatus: JSON.stringify({ "a2.1": "yes" }),
    });
    expect(resA2.status).toBe(200);

    // 2. Edit A3
    const resA3 = await office.patch(`/api/v2/promotions/reviews/${legacyReviewUuid}`, {
      trainingNeeds: JSON.stringify([{ id: "t-1", training: "Bridge Resource Management", status: "Pending" }]),
    });
    expect(resA3.status).toBe(200);

    // 3. Edit A4
    const resA4 = await office.patch(`/api/v2/promotions/reviews/${legacyReviewUuid}`, {
      partANotes: "Post-completion A4 audit note",
    });
    expect(resA4.status).toBe(200);

    // 4. Edit Checklist
    const resChecklist = await office.patch(`/api/v2/promotions/reviews/${legacyReviewUuid}`, {
      checklistProgressData: JSON.stringify({
        sections: [
          {
            id: "B1",
            title: "Leadership",
            assessmentPoints: [
              {
                id: "B1.1",
                text: "Demonstrates leadership",
                completed: true,
                verifications: [
                  { id: "verify-1", verifierName: "Crewing Executive Tester", rank: "Crew Manager", date: "14 Dec 26" },
                ],
                comments: [
                  { id: "comment-1", userName: "Crewing Executive Tester", rank: "Crew Manager", text: "Verified", date: "14 Dec 26" },
                ],
                attachments: [],
              },
            ],
          },
        ],
      }),
    });
    expect(resChecklist.status).toBe(200);

    // Trigger review list sync (GET /reviews runs syncPromotionReviews)
    const listRes = await office.get("/api/v2/promotions/reviews");
    expect(listRes.status).toBe(200);

    // Verify present_rank, sea service, ledger, and review count are completely untouched
    const crewRow = (await pool.query("SELECT present_rank FROM crew_members_v2 WHERE crew_uuid = $1", [crewLegacyUuid])).rows[0];
    expect(crewRow.present_rank).toBe("2nd Officer");

    const ledgerRows = (await pool.query("SELECT * FROM promo_execution_ledger_v2 WHERE review_uuid = $1", [legacyReviewUuid])).rows;
    expect(ledgerRows).toHaveLength(0);

    const seaRows = (await pool.query("SELECT rank, from_date, to_date FROM crew_sea_service WHERE crew_uuid = $1 ORDER BY id", [crewLegacyUuid])).rows;
    expect(seaRows).toEqual([{ rank: "2nd Officer", from_date: "2026-03-01", to_date: null }]);

    const legacyCrewReviews = (await pool.query(
      "SELECT promotion_to_rank, status FROM promotion_reviews_v2 WHERE crew_member_id = $1 AND NOT is_deleted ORDER BY id",
      [empLegacy],
    )).rows;
    expect(legacyCrewReviews).toEqual([{ promotion_to_rank: "Chief Officer", status: "completed" }]);
  });

  it("still executes once on a genuine Part C transition to completed, and does not re-execute on later edits", async () => {
    const office = asOffice();

    const completeRes = await office.patch(`/api/v2/promotions/reviews/${liveReviewUuid}`, {
      status: "completed",
      promotionDate: "2026-04-15",
      partCNotes: "Part C execution completed",
    });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.status).toBe("completed");

    const crewRow = (await pool.query("SELECT present_rank FROM crew_members_v2 WHERE crew_uuid = $1", [crewLiveUuid])).rows[0];
    expect(crewRow.present_rank).toBe("Chief Officer");

    const ledgerRows = (await pool.query("SELECT from_rank, to_rank, effective_date FROM promo_execution_ledger_v2 WHERE review_uuid = $1", [liveReviewUuid])).rows;
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]).toMatchObject({
      from_rank: "2nd Officer",
      to_rank: "Chief Officer",
      effective_date: "2026-04-15",
    });

    const seaRows = (await pool.query("SELECT rank, from_date, to_date FROM crew_sea_service WHERE crew_uuid = $1 ORDER BY from_date", [crewLiveUuid])).rows;
    expect(seaRows).toEqual([
      { rank: "2nd Officer", from_date: "2026-03-01", to_date: "2026-04-14" },
      { rank: "Chief Officer", from_date: "2026-04-15", to_date: null },
    ]);

    // Later A2 edit on the now-completed review succeeds without creating duplicate ledger/sea-service rows
    const postEditRes = await office.patch(`/api/v2/promotions/reviews/${liveReviewUuid}`, {
      partANotes: "Follow-up note after completion",
    });
    expect(postEditRes.status).toBe(200);

    const ledgerRowsAfter = (await pool.query("SELECT * FROM promo_execution_ledger_v2 WHERE review_uuid = $1", [liveReviewUuid])).rows;
    expect(ledgerRowsAfter).toHaveLength(1);

    const seaRowsAfter = (await pool.query("SELECT rank, from_date, to_date FROM crew_sea_service WHERE crew_uuid = $1 ORDER BY from_date", [crewLiveUuid])).rows;
    expect(seaRowsAfter).toHaveLength(2);
  });
});
