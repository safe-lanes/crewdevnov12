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
import {
  BETWEEN_CONTRACTS_ASSIGNMENT_KEY,
  calculateChecklistProgressFromJson,
} from "@shared/v2/promotions/verificationUtils";

vi.mock("@server/v2/db", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  const context = new AsyncLocalStorage();
  return {
    getDb: () => {
      const db = context.getStore();
      if (!db) throw new Error("Missing isolated promotions Stage 3 test tenant");
      return db;
    },
    promoStage3TestContext: context,
  };
});

const secret = "isolated-promotions-stage3-key";
const schema = `promo_s3_${randomUUID().replaceAll("-", "")}`;
const control = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
let pool: Pool;
let app: express.Express;
const prior = { secret: process.env.JWT_SECRET, bypass: process.env.AUTH_BYPASS };

const vesselUuid = randomUUID();
const seafarerCrewUuid = randomUUID();
const seafarerEmpNo = "PROMO-S3-01";
const seafarerAssign1Uuid = randomUUID();
const seafarerAssign2Uuid = randomUUID();

const masterCrew1Uuid = randomUUID();
const masterAssign1Uuid = randomUUID();
const masterCrew2Uuid = randomUUID();
const masterAssign2Uuid = randomUUID();
const ceCrewUuid = randomUUID();
const ceAssignUuid = randomUUID();

const reviewUuid = randomUUID();
const formVersionUuid = randomUUID();
const menuPromotionsId = randomUUID();
const menuPromotionsAllId = randomUUID();
const roleShipId = randomUUID();
const roleOfficeId = randomUUID();

const masterLoginId = 946001;
const masterLoginUuid = randomUUID();
const ceLoginId = 946002;
const ceLoginUuid = randomUUID();
const officeLoginId = 946003;
const officeLoginUuid = randomUUID();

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

function asUser(id: number, userType: "Ship" | "Office", vessels?: string[]) {
  const tok = jwt.sign(
    { id, userType, domain: "promo-s3", ...(vessels ? { vessels } : {}) },
    secret,
    { expiresIn: "1h" },
  );
  return {
    get: (p: string) => request(app).get(p).set("Authorization", `Bearer ${tok}`),
    patch: (p: string, body: unknown = {}) =>
      request(app).patch(p).set("Authorization", `Bearer ${tok}`).send(body),
  };
}

function buildChecklistPayload(sections: any[]) {
  return {
    checklistProgressData: JSON.stringify({ sections }),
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
    "adm_company_ranks_v2",
    "adm_rolemaster_ac",
    "adm_menumaster_ac",
    "adm_roleaccess_ac",
    "adm_resource_action_grants",
    "adm_access_control_audit",
    "adm_forms_v2",
    "adm_rank_groups_v2",
    "adm_form_versions_v2",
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

  // Configure Promotion Review Form rank group with custom thresholds (2 verifications, 75% completion)
  await insert("adm_forms_v2", {
    id: 501,
    form_uuid: randomUUID(),
    name: "Promotion Review Form",
    category: "promotion",
    rank_group: "Junior Engineers",
    version_no: "1",
    version_date: "2026-01-01",
    is_deleted: false,
  });
  const a2Cfg = JSON.stringify({
    minChecklistVerifications: 2,
    minChecklistCompletionPercent: 75,
  });
  await insert("adm_rank_groups_v2", {
    id: 601,
    rg_uuid: randomUUID(),
    form_id: 501,
    name: "Junior Engineers",
    ranks: JSON.stringify(["2nd Engineer"]),
    configuration: a2Cfg,
    is_deleted: false,
  });
  await insert("adm_form_versions_v2", {
    id: 701,
    fv_uuid: formVersionUuid,
    form_id: 501,
    rank_group_id: 601,
    version_no: "1",
    version_date: "2026-01-01",
    status: "released",
    configuration: a2Cfg,
    released_at: new Date(),
    is_deleted: false,
  });

  // Ranks master
  await insert("adm_company_ranks_v2", {
    cr_uuid: randomUUID(),
    rank_id: "MST",
    rank: "Master",
    is_role_row: false,
    is_deleted: false,
  });
  await insert("adm_company_ranks_v2", {
    cr_uuid: randomUUID(),
    rank_id: "CE",
    rank: "Chief Engineer",
    is_role_row: false,
    is_deleted: false,
  });

  // Menus & Roles
  await insert("adm_menumaster_ac", { muid: menuPromotionsId, name: "Promotions", route: "/promotions", parent_menu: null, is_active: true, is_deleted: false });
  await insert("adm_menumaster_ac", { muid: menuPromotionsAllId, name: "Promotions All", route: "/promotions/all", parent_menu: menuPromotionsId, is_active: true, is_deleted: false });
  await insert("adm_access_control_state", { singleton: true, category_ready: false });

  await insert("adm_rolemaster_ac", { ruid: roleShipId, assigned_role: "Vessel Admin", roletype: "Ship", is_active: true, is_deleted: false });
  await insert("adm_roleaccess_ac", { role_id: roleShipId, menu_id: menuPromotionsId, canview: true, cancreate: true, canedit: true, candelete: true, is_deleted: false });
  await insert("adm_roleaccess_ac", { role_id: roleShipId, menu_id: menuPromotionsAllId, canview: true, cancreate: true, canedit: true, candelete: true, is_deleted: false });

  await insert("adm_rolemaster_ac", { ruid: roleOfficeId, assigned_role: "Technical Superintendent", roletype: "Office", is_active: true, is_deleted: false });
  await insert("adm_roleaccess_ac", { role_id: roleOfficeId, menu_id: menuPromotionsId, canview: true, cancreate: true, canedit: true, candelete: true, is_deleted: false });
  await insert("adm_roleaccess_ac", { role_id: roleOfficeId, menu_id: menuPromotionsAllId, canview: true, cancreate: true, canedit: true, candelete: true, is_deleted: false });

  // Vessel & Logins
  await insert("master_vessels", { id: 9461, vessel_uuid: vesselUuid, vessel: "MT Horizon 4", is_active: true, is_deleted: false });
  await insert("master_users", {
    id: masterLoginId,
    user_uuid: masterLoginUuid,
    fullname: "Vessel Master Login",
    display_name: "Vessel Master Login",
    email: "master@horizon4.local",
    user_type: "Ship",
    role: "Vessel Admin",
    designation: "MASTER",
    vessel_ids: "9461",
  });
  await insert("master_users", {
    id: ceLoginId,
    user_uuid: ceLoginUuid,
    fullname: "Vessel CE Login",
    display_name: "Vessel CE Login",
    email: "ce@horizon4.local",
    user_type: "Ship",
    role: "Vessel Admin",
    designation: "Chief Engineer",
    vessel_ids: "9461",
  });
  await insert("master_users", {
    id: officeLoginId,
    user_uuid: officeLoginUuid,
    fullname: "Priya Menon",
    display_name: "Priya Menon",
    email: "priya.menon@office.local",
    user_type: "Office",
    role: "Technical Superintendent",
    designation: "Technical Superintendent",
    vessel_ids: null,
  });

  // Seafarer + Onboard Master #1 + Onboard Chief Engineer
  await insert("crew_members_v2", {
    crew_uuid: seafarerCrewUuid,
    emp_no: seafarerEmpNo,
    first_name: "SANJAY",
    family_name: "KUMAR",
    present_rank: "3rd Engineer",
    status: "On Board",
    is_deleted: false,
  });
  await insert("crew_assignments", {
    assign_uuid: seafarerAssign1Uuid,
    crew_uuid: seafarerCrewUuid,
    vessel_uuid: vesselUuid,
    is_current: true,
    assignment_type: "OnBoard",
    sign_on_date: "2026-03-01",
    sign_off_date: null,
    is_deleted: false,
  });

  await insert("crew_members_v2", {
    crew_uuid: masterCrew1Uuid,
    emp_no: "MST-001",
    first_name: "Rajesh",
    family_name: "Sharma",
    present_rank: "Master",
    status: "On Board",
    is_deleted: false,
  });
  await insert("crew_assignments", {
    assign_uuid: masterAssign1Uuid,
    crew_uuid: masterCrew1Uuid,
    vessel_uuid: vesselUuid,
    is_current: true,
    assignment_type: "OnBoard",
    sign_on_date: "2026-02-01",
    sign_off_date: null,
    is_deleted: false,
  });

  await insert("crew_members_v2", {
    crew_uuid: masterCrew2Uuid,
    emp_no: "MST-002",
    first_name: "Vikram",
    family_name: "Nair",
    present_rank: "Master",
    status: "On Leave",
    is_deleted: false,
  });

  await insert("crew_members_v2", {
    crew_uuid: ceCrewUuid,
    emp_no: "CE-001",
    first_name: "Arjun",
    family_name: "Patel",
    present_rank: "Chief Engineer",
    status: "On Board",
    is_deleted: false,
  });
  await insert("crew_assignments", {
    assign_uuid: ceAssignUuid,
    crew_uuid: ceCrewUuid,
    vessel_uuid: vesselUuid,
    is_current: true,
    assignment_type: "OnBoard",
    sign_on_date: "2026-02-15",
    sign_off_date: null,
    is_deleted: false,
  });

  // Promotion review with 2 checklist points (pt-1 has 1 legacy verification)
  await insert("promotion_reviews_v2", {
    review_uuid: reviewUuid,
    crew_member_id: seafarerEmpNo,
    promotion_to_rank: "2nd Engineer",
    status: "draft",
    is_lock_form: false,
    form_version_id: 701,
    form_version_uuid: formVersionUuid,
    is_deleted: false,
  });
  await insert("promo_checklist_progress_v2", {
    cp_uuid: randomUUID(),
    review_uuid: reviewUuid,
    section_id: "sec-1",
    assessment_point_id: "pt-1",
    completed: true,
    section_title: "Engine Room",
    assessment_point_text: "Main engine overhaul",
    verifications_data: JSON.stringify([
      { id: "legacy-1", verifierName: "Old Master", rank: "Master", date: "05-May-2026" },
    ]),
    comments_data: JSON.stringify([
      { id: "vcomment-legacy-1", userName: "Old Master", rank: "Master", text: "", date: "05-May-2026", verificationId: "legacy-1" },
    ]),
    sort_order: 0,
    is_deleted: false,
  });
  await insert("promo_checklist_progress_v2", {
    cp_uuid: randomUUID(),
    review_uuid: reviewUuid,
    section_id: "sec-1",
    assessment_point_id: "pt-2",
    completed: true,
    section_title: "Engine Room",
    assessment_point_text: "Auxiliary boiler inspection",
    verifications_data: null,
    comments_data: null,
    sort_order: 1,
    is_deleted: false,
  });

  const db = drizzle(pool);
  const { promoStage3TestContext } = (await import("@server/v2/db")) as any;
  const { authMiddleware } = await import("@server/middleware/authMiddleware");
  const promotionsRoutes = (await import("@server/v2/promotions/routes")).default;

  app = express();
  app.use(express.json());
  app.use((_req, _res, next) => promoStage3TestContext.run(db, next));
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

describe("Promotions Stage 3 login-tied checklist verifications (integration)", () => {
  it("resolves verifier-context from onboard records for Ship and from login for Office, stamps provenance, and refuses duplicates + typed-name bypass", async () => {
    const master = asUser(masterLoginId, "Ship", [vesselUuid]);
    const office = asUser(officeLoginId, "Office");

    // 1. Ship verifier-context auto-matches the single onboard Master and lists onboardHolders
    const shipCtxRes = await master.get(`/api/v2/promotions/verifier-context/${reviewUuid}`);
    expect(shipCtxRes.status).toBe(200);
    expect(shipCtxRes.body.userType).toBe("Ship");
    expect(shipCtxRes.body.onboardMatchStatus).toBe("matched");
    expect(shipCtxRes.body.onboardVerifierName).toBe("Rajesh Sharma");
    expect(shipCtxRes.body.verifierAssignmentUuid).toBe(masterAssign1Uuid);
    expect(shipCtxRes.body.onboardHolders).toEqual([
      {
        assignUuid: masterAssign1Uuid,
        crewUuid: masterCrew1Uuid,
        fullName: "Rajesh Sharma",
      },
    ]);
    expect(shipCtxRes.body.vesselName).toBe("MT Horizon 4");
    expect(shipCtxRes.body.seafarerAssignmentUuid).toBe(seafarerAssign1Uuid);

    // 2. Office verifier-context uses login name
    const officeCtxRes = await office.get(`/api/v2/promotions/verifier-context/${reviewUuid}`);
    expect(officeCtxRes.status).toBe(200);
    expect(officeCtxRes.body.userType).toBe("Office");
    expect(officeCtxRes.body.officeName).toBe("Priya Menon");
    expect(officeCtxRes.body.onboardHolders).toEqual([]);

    // 3. Master verifies pt-2 with spoofed body fields + different typed name; server uses authoritative onboard holder name and ignores spoofed fields
    const before = await master.get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    const parsedBefore = JSON.parse(before.body.checklistProgressData);
    parsedBefore.sections[0].assessmentPoints[1].verifications.push({
      id: "v-m1-pt2",
      verifierName: "R. Sharma",
      rank: "SPOOFED",
      date: "01-Jan-1999",
      verifierUserUuid: "spoofed-uuid",
      seafarerAssignmentUuid: "spoofed-assign",
      verifierAssignmentUuid: masterAssign1Uuid,
    });

    const save1 = await master.patch(
      `/api/v2/promotions/reviews/${reviewUuid}`,
      buildChecklistPayload(parsedBefore.sections),
    );
    expect(save1.status).toBe(200);
    const parsed1 = JSON.parse(save1.body.checklistProgressData);
    const savedV1 = parsed1.sections[0].assessmentPoints[1].verifications[0];
    expect(savedV1.verifierUserUuid).toBe(masterLoginUuid);
    expect(savedV1.verifierDesignation).toBe("MASTER");
    expect(savedV1.vesselUuid).toBe(vesselUuid);
    expect(savedV1.vesselName).toBe("MT Horizon 4");
    expect(savedV1.seafarerAssignmentUuid).toBe(seafarerAssign1Uuid);
    expect(savedV1.verifierAssignmentUuid).toBe(masterAssign1Uuid);
    expect(savedV1.verifierName).toBe("Rajesh Sharma");
    expect(savedV1.onboardVerifierName).toBe("Rajesh Sharma");
    expect(savedV1.typedVerifierName).toBeNull();
    expect(savedV1.nameDiffersFromOnboard).toBe(false);
    expect(savedV1.onboardMatchStatus).toBe("matched");

    // 4. Same Master login + same selected holder verifying pt-2 again is refused with 409 plain message
    parsed1.sections[0].assessmentPoints[1].verifications.push({
      id: "v-m1-pt2-dup",
      verifierName: "Completely Different Name",
      rank: "MASTER",
      date: "14-Dec-2026",
      verifierAssignmentUuid: masterAssign1Uuid,
    });
    const dupRes = await master.patch(
      `/api/v2/promotions/reviews/${reviewUuid}`,
      buildChecklistPayload(parsed1.sections),
    );
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.message).toBe(
      "You have already verified this assessment point for the seafarer's current assignment.",
    );
  });

  it("handles two onboard holders during handover overlap separately, falls back to strict no_match when zero holders onboard, and accepts Chief Engineer and later contract", async () => {
    const master = asUser(masterLoginId, "Ship", [vesselUuid]);
    const ce = asUser(ceLoginId, "Ship", [vesselUuid]);

    // 1. Handover overlap: sign on Master #2 while Master #1 is still onboard -> 2 Masters in onboardHolders
    await insert("crew_assignments", {
      assign_uuid: masterAssign2Uuid,
      crew_uuid: masterCrew2Uuid,
      vessel_uuid: vesselUuid,
      is_current: true,
      assignment_type: "OnBoard",
      sign_on_date: "2026-06-01",
      sign_off_date: null,
      is_deleted: false,
    });

    const overlapCtx = await master.get(`/api/v2/promotions/verifier-context/${reviewUuid}`);
    expect(overlapCtx.status).toBe(200);
    expect(overlapCtx.body.onboardMatchStatus).toBe("matched");
    expect(overlapCtx.body.verifierAssignmentUuid).toBeNull();
    expect(overlapCtx.body.onboardHolders).toEqual([
      { assignUuid: masterAssign1Uuid, crewUuid: masterCrew1Uuid, fullName: "Rajesh Sharma" },
      { assignUuid: masterAssign2Uuid, crewUuid: masterCrew2Uuid, fullName: "Vikram Nair" },
    ]);

    // Verifying during overlap without selecting a holder is refused with 400
    const currentRes = await master.get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    const parsedNoSelect = JSON.parse(currentRes.body.checklistProgressData);
    parsedNoSelect.sections[0].assessmentPoints[1].verifications.push({
      id: "v-m-no-select",
      verifierName: "Capt. Overlap",
      rank: "MASTER",
      date: "14-Dec-2026",
    });
    const noSelectRes = await master.patch(
      `/api/v2/promotions/reviews/${reviewUuid}`,
      buildChecklistPayload(parsedNoSelect.sections),
    );
    expect(noSelectRes.status).toBe(400);

    // Selecting Master #1 again during overlap is refused with 409 (duplicate for same login + same holder)
    const parsedDupM1 = JSON.parse(currentRes.body.checklistProgressData);
    parsedDupM1.sections[0].assessmentPoints[1].verifications.push({
      id: "v-m1-overlap-dup",
      verifierName: "Rajesh Sharma",
      rank: "MASTER",
      date: "14-Dec-2026",
      verifierAssignmentUuid: masterAssign1Uuid,
    });
    const dupM1Overlap = await master.patch(
      `/api/v2/promotions/reviews/${reviewUuid}`,
      buildChecklistPayload(parsedDupM1.sections),
    );
    expect(dupM1Overlap.status).toBe(409);

    // Selecting Master #2 during handover overlap IS accepted with Master #2's assignment and counted separately!
    const parsedForM2Overlap = JSON.parse(currentRes.body.checklistProgressData);
    parsedForM2Overlap.sections[0].assessmentPoints[1].verifications.push({
      id: "v-m2-pt2",
      verifierName: "Vikram Nair",
      rank: "MASTER",
      date: "14-Dec-2026",
      verifierAssignmentUuid: masterAssign2Uuid,
    });
    const m2Save = await master.patch(
      `/api/v2/promotions/reviews/${reviewUuid}`,
      buildChecklistPayload(parsedForM2Overlap.sections),
    );
    expect(m2Save.status).toBe(200);
    const parsedAfterM2 = JSON.parse(m2Save.body.checklistProgressData);
    expect(parsedAfterM2.sections[0].assessmentPoints[1].verifications).toHaveLength(2);
    const savedV2 = parsedAfterM2.sections[0].assessmentPoints[1].verifications[1];
    expect(savedV2.verifierAssignmentUuid).toBe(masterAssign2Uuid);
    expect(savedV2.verifierTenureKey).toBe(masterAssign2Uuid);
    expect(savedV2.verifierName).toBe("Vikram Nair");
    expect(savedV2.onboardMatchStatus).toBe("matched");

    // 2. Complete handover: Master #1 signs off, leaving ONLY Master #2 onboard -> matched to masterAssign2Uuid
    await pool.query(
      `UPDATE crew_assignments SET is_current = false, sign_off_date = '2026-06-02' WHERE assign_uuid = $1`,
      [masterAssign1Uuid],
    );
    const handoverCtx = await master.get(`/api/v2/promotions/verifier-context/${reviewUuid}`);
    expect(handoverCtx.status).toBe(200);
    expect(handoverCtx.body.onboardMatchStatus).toBe("matched");
    expect(handoverCtx.body.verifierAssignmentUuid).toBe(masterAssign2Uuid);
    expect(handoverCtx.body.onboardVerifierName).toBe("Vikram Nair");

    // Master #2 cannot cancel Master #1's verification (different tenure)
    const parsedForCancel = JSON.parse(m2Save.body.checklistProgressData);
    parsedForCancel.sections[0].assessmentPoints[1].verifications =
      parsedForCancel.sections[0].assessmentPoints[1].verifications.filter((v: any) => v.id !== "v-m1-pt2");
    const badCancel = await master.patch(
      `/api/v2/promotions/reviews/${reviewUuid}`,
      buildChecklistPayload(parsedForCancel.sections),
    );
    expect(badCancel.status).toBe(403);
    expect(badCancel.body.message).toBe("You can only cancel your own verifications from your current tenure.");

    // Master #2 CAN cancel his own verification (same login + same tenure)
    const cancelOwnSections = JSON.parse(m2Save.body.checklistProgressData).sections;
    cancelOwnSections[0].assessmentPoints[1].verifications =
      cancelOwnSections[0].assessmentPoints[1].verifications.filter((v: any) => v.id !== "v-m2-pt2");
    const ownCancelRes = await master.patch(
      `/api/v2/promotions/reviews/${reviewUuid}`,
      buildChecklistPayload(cancelOwnSections),
    );
    expect(ownCancelRes.status).toBe(200);
    expect(JSON.parse(ownCancelRes.body.checklistProgressData).sections[0].assessmentPoints[1].verifications).toHaveLength(1);

    // 3. Zero onboard holders fallback: temporarily sign off Master #2 so 0 Masters are onboard -> free text recorded as no_match, strict no-match duplicate rule blocks same login on pt-2
    await pool.query(
      `UPDATE crew_assignments SET is_current = false, sign_off_date = '2026-06-03' WHERE assign_uuid = $1`,
      [masterAssign2Uuid],
    );
    const noHolderCtx = await master.get(`/api/v2/promotions/verifier-context/${reviewUuid}`);
    expect(noHolderCtx.status).toBe(200);
    expect(noHolderCtx.body.onboardMatchStatus).toBe("no_match");
    expect(noHolderCtx.body.onboardHolders).toEqual([]);

    const noHolderDupSections = JSON.parse(ownCancelRes.body.checklistProgressData).sections;
    noHolderDupSections[0].assessmentPoints[1].verifications.push({
      id: "v-m-no-match-dup",
      verifierName: "Relief Master",
      rank: "MASTER",
      date: "14-Dec-2026",
    });
    const noHolderDupRes = await master.patch(
      `/api/v2/promotions/reviews/${reviewUuid}`,
      buildChecklistPayload(noHolderDupSections),
    );
    expect(noHolderDupRes.status).toBe(409);

    // Restore Master #2 onboard for subsequent checks
    await pool.query(
      `UPDATE crew_assignments SET is_current = true, sign_off_date = NULL WHERE assign_uuid = $1`,
      [masterAssign2Uuid],
    );

    // Legacy verification on pt-1 CANNOT be cancelled
    const cancelLegacySections = JSON.parse(ownCancelRes.body.checklistProgressData).sections;
    cancelLegacySections[0].assessmentPoints[0].verifications = [];
    const legacyCancelRes = await master.patch(
      `/api/v2/promotions/reviews/${reviewUuid}`,
      buildChecklistPayload(cancelLegacySections),
    );
    expect(legacyCancelRes.status).toBe(403);
    expect(legacyCancelRes.body.message).toBe(
      "Legacy verifications recorded before login tracking cannot be cancelled.",
    );

    // 3. Chief Engineer verifying pt-2 IS accepted
    const ceSections = JSON.parse(ownCancelRes.body.checklistProgressData).sections;
    ceSections[0].assessmentPoints[1].verifications.push({
      id: "v-ce-pt2",
      verifierName: "Arjun Patel",
      rank: "Chief Engineer",
      date: "14-Dec-2026",
    });
    const ceSave = await ce.patch(
      `/api/v2/promotions/reviews/${reviewUuid}`,
      buildChecklistPayload(ceSections),
    );
    expect(ceSave.status).toBe(200);

    // Check server & browser progress parity against rank-group config (minChecklistVerifications=2, minChecklistCompletionPercent=75):
    // pt-1 has 1 legacy verification; pt-2 has 2 distinct tracked verifications (Master #1 + CE) => 3/4 = 75% => meetsThreshold = true!
    const serverProgress = JSON.parse(ceSave.body.checklistProgressData).progress;
    const browserProgress = calculateChecklistProgressFromJson(ceSave.body.checklistProgressData, 2, 75);
    expect(serverProgress.completedVerifications).toBe(3);
    expect(serverProgress.totalRequired).toBe(4);
    expect(serverProgress.percentage).toBe(75);
    expect(serverProgress.thresholdPercent).toBe(75);
    expect(serverProgress.requiredPerPoint).toBe(2);
    expect(serverProgress.meetsThreshold).toBe(true);
    expect(browserProgress).toEqual({
      completedVerifications: serverProgress.completedVerifications,
      totalRequired: serverProgress.totalRequired,
      percentage: serverProgress.percentage,
      thresholdPercent: serverProgress.thresholdPercent,
      meetsThreshold: serverProgress.meetsThreshold,
    });
  });

  it("records between_contracts when seafarer has no active onboard assignment, blocks duplicate until new sign-on, then accepts fresh verification", async () => {
    const office = asUser(officeLoginId, "Office");
    const master = asUser(masterLoginId, "Ship", [vesselUuid]);

    // Seafarer signs off -> between contracts
    await pool.query(
      `UPDATE crew_assignments SET is_current = false, sign_off_date = '2026-07-01' WHERE assign_uuid = $1`,
      [seafarerAssign1Uuid],
    );

    const ctxBetween = await office.get(`/api/v2/promotions/verifier-context/${reviewUuid}`);
    expect(ctxBetween.status).toBe(200);
    expect(ctxBetween.body.seafarerAssignmentUuid).toBe(BETWEEN_CONTRACTS_ASSIGNMENT_KEY);

    // Office verifies pt-1 while seafarer is between contracts -> accepted with between_contracts
    const cur1 = await office.get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    const sec1 = JSON.parse(cur1.body.checklistProgressData).sections;
    sec1[0].assessmentPoints[0].verifications.push({
      id: "v-off-between-1",
      verifierName: "Ignored Client Name",
      rank: "Ignored",
      date: "14-Dec-2026",
    });
    const offSave1 = await office.patch(`/api/v2/promotions/reviews/${reviewUuid}`, buildChecklistPayload(sec1));
    expect(offSave1.status).toBe(200);
    const savedOff1 = JSON.parse(offSave1.body.checklistProgressData).sections[0].assessmentPoints[0].verifications.find(
      (v: any) => v.id === "v-off-between-1",
    );
    expect(savedOff1.verifierName).toBe("Priya Menon"); // Server stamped from login
    expect(savedOff1.seafarerAssignmentUuid).toBe(BETWEEN_CONTRACTS_ASSIGNMENT_KEY);

    // Same Office login verifying pt-1 again while still between contracts -> refused 409
    const sec2 = JSON.parse(offSave1.body.checklistProgressData).sections;
    sec2[0].assessmentPoints[0].verifications.push({
      id: "v-off-between-dup",
      verifierName: "Priya Menon",
      rank: "Technical Superintendent",
      date: "14-Dec-2026",
    });
    const offDup = await office.patch(`/api/v2/promotions/reviews/${reviewUuid}`, buildChecklistPayload(sec2));
    expect(offDup.status).toBe(409);

    // Seafarer signs on to a new contract -> fresh verification by Office AND by Master are both accepted!
    await insert("crew_assignments", {
      assign_uuid: seafarerAssign2Uuid,
      crew_uuid: seafarerCrewUuid,
      vessel_uuid: vesselUuid,
      is_current: true,
      assignment_type: "OnBoard",
      sign_on_date: "2026-08-01",
      sign_off_date: null,
      is_deleted: false,
    });

    const sec3 = JSON.parse(offSave1.body.checklistProgressData).sections;
    sec3[0].assessmentPoints[0].verifications.push({
      id: "v-off-contract2",
      verifierName: "Priya Menon",
      rank: "Technical Superintendent",
      date: "14-Dec-2026",
    });
    const offNewContract = await office.patch(`/api/v2/promotions/reviews/${reviewUuid}`, buildChecklistPayload(sec3));
    expect(offNewContract.status).toBe(200);
    const savedOff2 = JSON.parse(offNewContract.body.checklistProgressData).sections[0].assessmentPoints[0].verifications.find(
      (v: any) => v.id === "v-off-contract2",
    );
    expect(savedOff2.seafarerAssignmentUuid).toBe(seafarerAssign2Uuid);

    // Master #2 also verifies pt-2 on the later contract -> accepted
    const sec4 = JSON.parse(offNewContract.body.checklistProgressData).sections;
    sec4[0].assessmentPoints[1].verifications.push({
      id: "v-m2-contract2",
      verifierName: "Vikram Nair",
      rank: "MASTER",
      date: "14-Dec-2026",
    });
    const masterNewContract = await master.patch(`/api/v2/promotions/reviews/${reviewUuid}`, buildChecklistPayload(sec4));
    expect(masterNewContract.status).toBe(200);
  });
});
