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
      if (!db) throw new Error("Missing isolated promotions checklist concurrency test tenant");
      return db;
    },
    promoChecklistTestContext: context,
  };
});

const secret = "isolated-promotions-checklist-save-key";
const schema = `promo_cl_${randomUUID().replaceAll("-", "")}`;
const control = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
let pool: Pool;
let app: express.Express;
const prior = { secret: process.env.JWT_SECRET, bypass: process.env.AUTH_BYPASS };

const vesselUuid = randomUUID();
const crewUuid = randomUUID();
const empNo = "PROMO-CL-01";
const reviewUuid = randomUUID();
const lockedReviewUuid = randomUUID();

const menuPromotionsId = randomUUID();
const menuPromotionsAllId = randomUUID();

const roleMasterId = randomUUID();
const roleCrewingExecId = randomUUID();
const roleSuperintendentId = randomUUID();

const masterUserId = 940001;
const crewingExecUserId = 940002;
const superintendentUserId = 940003;

const masterUserUuid = randomUUID();
const crewingExecUserUuid = randomUUID();
const superintendentUserUuid = randomUUID();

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

function asActor(userId: number, userType: "Ship" | "Office", vessels?: string[]) {
  const tok = jwt.sign(
    { id: userId, userType, domain: "promo-cl", ...(vessels ? { vessels } : {}) },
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

  // Realistic operational roles
  await insert("adm_rolemaster_ac", { ruid: roleMasterId, assigned_role: "Vessel Master", roletype: "Ship", is_active: true, is_deleted: false });
  await insert("adm_rolemaster_ac", { ruid: roleCrewingExecId, assigned_role: "Crewing Executive", roletype: "Office", is_active: true, is_deleted: false });
  await insert("adm_rolemaster_ac", { ruid: roleSuperintendentId, assigned_role: "Marine Superintendent", roletype: "Office", is_active: true, is_deleted: false });

  for (const ruid of [roleMasterId, roleCrewingExecId, roleSuperintendentId]) {
    await insert("adm_roleaccess_ac", { role_id: ruid, menu_id: menuPromotionsId, canview: true, cancreate: true, canedit: true, candelete: true, is_deleted: false });
    await insert("adm_roleaccess_ac", { role_id: ruid, menu_id: menuPromotionsAllId, canview: true, cancreate: true, canedit: true, candelete: true, is_deleted: false });
  }

  // Vessel Master: A2 View-only, Completed View-only; Verify & Comments allowed
  for (const [resource, action] of [
    ["promotion.part_a2", "create"],
    ["promotion.part_a2", "edit"],
    ["promotion.part_a2", "delete"],
    ["promotion.checklist_completed", "create"],
    ["promotion.checklist_completed", "edit"],
    ["promotion.checklist_completed", "delete"],
  ]) {
    await pool.query(
      `INSERT INTO adm_promotion_section_overrides(role_id, resource_key, action, decision, updated_by_uuid)
       VALUES ($1, $2, $3, 'deny', $4)`,
      [roleMasterId, resource, action, superintendentUserUuid],
    );
  }

  // Crewing Executive: A2 Edit allowed; Verify Create & Delete denied
  for (const action of ["create", "delete"]) {
    await pool.query(
      `INSERT INTO adm_promotion_section_overrides(role_id, resource_key, action, decision, updated_by_uuid)
       VALUES ($1, 'promotion.checklist_verify', $2, 'deny', $3)`,
      [roleCrewingExecId, action, superintendentUserUuid],
    );
  }

  await insert("master_vessels", { id: 9401, vessel_uuid: vesselUuid, vessel: "MV Checklist Test", is_active: true, is_deleted: false });
  await insert("master_users", {
    id: masterUserId,
    user_uuid: masterUserUuid,
    fullname: "Capt. Vikram Master",
    display_name: "Capt. Vikram Master",
    email: "master@vessel04.local",
    user_type: "Ship",
    role: "Vessel Master",
    designation: "MASTER",
    vessel_ids: "9401",
  });
  await insert("master_users", {
    id: crewingExecUserId,
    user_uuid: crewingExecUserUuid,
    fullname: "Priya Crewing Executive",
    display_name: "Priya Crewing Executive",
    email: "crewing.exec@office.local",
    user_type: "Office",
    role: "Crewing Executive",
    designation: "Crew Manager",
  });
  await insert("master_users", {
    id: superintendentUserId,
    user_uuid: superintendentUserUuid,
    fullname: "Capt. Rohan Superintendent",
    display_name: "Capt. Rohan Superintendent",
    email: "superintendent@office.local",
    user_type: "Office",
    role: "Marine Superintendent",
    designation: "Marine Superintendent",
  });

  await insert("crew_members_v2", {
    crew_uuid: crewUuid,
    emp_no: empNo,
    first_name: "Chief",
    family_name: "Officer",
    present_rank: "Chief Officer",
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

  // Review 1: Open draft review with April-style legacy authorless empty verification placeholder comments (no verificationId)
  await insert("promotion_reviews_v2", {
    review_uuid: reviewUuid,
    crew_member_id: empNo,
    promotion_to_rank: "Master",
    status: "draft",
    is_lock_form: false,
    is_deleted: false,
  });
  await insert("promo_checklist_progress_v2", {
    cp_uuid: randomUUID(),
    review_uuid: reviewUuid,
    section_id: "B1",
    assessment_point_id: "B1.1",
    section_title: "Leadership & Crew Management",
    assessment_point_text: "Ability to supervise and manage deck crew effectively",
    completed: true,
    verifications_data: JSON.stringify([
      { id: "verify-1775814964602", verifierName: "Legacy Verifier", rank: "Office User", date: "10 Apr 26" },
    ]),
    comments_data: JSON.stringify([
      { id: "vcomment-1775814964602", userName: "Legacy Verifier", rank: "Office User", text: "", date: "10 Apr 26" },
    ]),
    sort_order: 0,
    is_deleted: false,
  });
  await insert("promo_checklist_progress_v2", {
    cp_uuid: randomUUID(),
    review_uuid: reviewUuid,
    section_id: "B1",
    assessment_point_id: "B1.2",
    section_title: "Leadership & Crew Management",
    assessment_point_text: "Demonstrates safe bridge watchkeeping supervision",
    completed: false,
    verifications_data: JSON.stringify([]),
    comments_data: JSON.stringify([]),
    sort_order: 1,
    is_deleted: false,
  });

  // Review 2: Locked submitted review (is_lock_form = true)
  await insert("promotion_reviews_v2", {
    review_uuid: lockedReviewUuid,
    crew_member_id: empNo,
    promotion_to_rank: "Chief Officer",
    status: "submitted",
    is_lock_form: true,
    form_version_id: 1,
    form_version_uuid: randomUUID(),
    is_deleted: false,
  });
  await insert("promo_checklist_progress_v2", {
    cp_uuid: randomUUID(),
    review_uuid: lockedReviewUuid,
    section_id: "B1",
    assessment_point_id: "B1.1",
    section_title: "Leadership & Crew Management",
    assessment_point_text: "Ability to supervise and manage deck crew effectively",
    completed: true,
    verifications_data: JSON.stringify([]),
    comments_data: JSON.stringify([]),
    sort_order: 0,
    is_deleted: false,
  });

  const db = drizzle(pool);
  const { promoChecklistTestContext } = (await import("@server/v2/db")) as any;
  const { authMiddleware } = await import("@server/middleware/authMiddleware");
  const promotionsRoutes = (await import("@server/v2/promotions/routes")).default;

  app = express();
  app.use(express.json());
  app.use((_req, _res, next) => promoChecklistTestContext.run(db, next));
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

describe("Promotions checklist save safety, concurrency, and lock enforcement", () => {
  it("allows Master with A2/Completed View-only to verify and comment on a review with legacy authorless placeholder comments", async () => {
    const master = asActor(masterUserId, "Ship", [vesselUuid]);
    const loaded = await master.get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(loaded.status).toBe(200);
    expect(typeof loaded.body.checklistVersion).toBe("string");

    const parsed = JSON.parse(loaded.body.checklistProgressData);
    const point = parsed.sections[0].assessmentPoints[0];

    // Even if a legacy placeholder comment gains a verificationId link, server must not treat it as an illegal edit
    point.comments[0] = { ...point.comments[0], verificationId: "verify-1775814964602" };
    point.verifications.push({
      id: "verify-master-1",
      verifierName: "Capt. Vikram Master",
      rank: "MASTER",
      date: "14 Dec 26",
    });
    point.comments.push({
      id: "vcomment-verify-master-1",
      userName: "Capt. Vikram Master",
      rank: "MASTER",
      text: "",
      date: "14 Dec 26",
      verificationId: "verify-master-1",
    });
    point.comments.push({
      id: "comment-master-1",
      userName: "Capt. Vikram Master",
      rank: "MASTER",
      text: "Master onboard assessment confirmed.",
      date: "14 Dec 26",
      authorUserUuid: masterUserUuid,
    });

    const saveRes = await master.patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(parsed),
      expectedChecklistVersion: loaded.body.checklistVersion,
    });
    expect(saveRes.status).toBe(200);
    expect(saveRes.body.checklistVersion).not.toBe(loaded.body.checklistVersion);

    const savedChecklist = JSON.parse(saveRes.body.checklistProgressData);
    const savedPoint = savedChecklist.sections[0].assessmentPoints[0];
    expect(savedPoint.verifications.map((v: any) => v.id)).toEqual([
      "verify-1775814964602",
      "verify-master-1",
    ]);
    expect(savedPoint.comments.some((c: any) => c.id === "vcomment-1775814964602")).toBe(true);
    expect(savedPoint.comments.some((c: any) => c.id === "comment-master-1" && c.text === "Master onboard assessment confirmed.")).toBe(true);
  });

  it("refuses a stale checklist save with 409 Conflict and preserves the newer saved verification and comment", async () => {
    const master = asActor(masterUserId, "Ship", [vesselUuid]);
    const supt = asActor(superintendentUserId, "Office");

    // Both users load the same checklistVersion
    const [masterLoad, suptLoad] = await Promise.all([
      master.get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`),
      supt.get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`),
    ]);
    expect(masterLoad.status).toBe(200);
    expect(suptLoad.status).toBe(200);
    expect(masterLoad.body.checklistVersion).toBe(suptLoad.body.checklistVersion);

    // Master saves a new verification + comment on B1.2 first (Master already verified B1.1 in the previous test)
    const masterPayload = JSON.parse(masterLoad.body.checklistProgressData);
    masterPayload.sections[0].assessmentPoints[1].verifications.push({
      id: "verify-master-2",
      verifierName: "Capt. Vikram Master",
      rank: "MASTER",
      date: "14 Dec 26",
    });
    masterPayload.sections[0].assessmentPoints[1].comments.push({
      id: "comment-master-2",
      userName: "Capt. Vikram Master",
      rank: "MASTER",
      text: "Second onboard verification comment.",
      date: "14 Dec 26",
      authorUserUuid: masterUserUuid,
    });
    const firstSave = await master.patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(masterPayload),
      expectedChecklistVersion: masterLoad.body.checklistVersion,
    });
    expect(firstSave.status).toBe(200);

    // Superintendent (who has Verify Delete + Completed Edit) saves from stale snapshot -> must be refused with 409
    const stalePayload = JSON.parse(suptLoad.body.checklistProgressData);
    stalePayload.sections[0].assessmentPoints[1].comments.push({
      id: "comment-supt-stale",
      userName: "Capt. Rohan Superintendent",
      rank: "Marine Superintendent",
      text: "Stale office comment",
      date: "14 Dec 26",
      authorUserUuid: superintendentUserUuid,
    });
    const staleSave = await supt.patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      checklistProgressData: JSON.stringify(stalePayload),
      expectedChecklistVersion: suptLoad.body.checklistVersion,
    });
    expect(staleSave.status).toBe(409);
    expect(staleSave.body.message).toBe("This checklist was changed by someone else — please reload.");

    // Verify Master's verification & comment remain untouched in DB
    const verifyLoad = await master.get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    const latestPoint = JSON.parse(verifyLoad.body.checklistProgressData).sections[0].assessmentPoints[1];
    expect(latestPoint.verifications.some((v: any) => v.id === "verify-master-2")).toBe(true);
    expect(latestPoint.comments.some((c: any) => c.id === "comment-master-2")).toBe(true);
    expect(latestPoint.comments.some((c: any) => c.id === "comment-supt-stale")).toBe(false);
  });

  it("preserves Master's checklist data when Crewing Executive edits A2, without causing a false checklistVersion conflict", async () => {
    const master = asActor(masterUserId, "Ship", [vesselUuid]);
    const crewingExec = asActor(crewingExecUserId, "Office");

    const beforeA2 = await master.get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(beforeA2.status).toBe(200);
    const versionBeforeA2 = beforeA2.body.checklistVersion;

    // Crewing Executive edits A2 and saves (review form never sends checklistProgressData)
    const a2Save = await crewingExec.patch(`/api/v2/promotions/reviews/${reviewUuid}`, {
      criteriaVerifiedStatus: JSON.stringify({ "a2.1": "yes" }),
      criteriaMeetsStatus: JSON.stringify({ "a2.1": "yes" }),
    });
    expect(a2Save.status).toBe(200);
    expect(a2Save.body.checklistVersion).toBe(versionBeforeA2);

    // Master re-reads and sees all previous verifications/comments + Crewing Executive's A2 edit
    const afterA2 = await master.get(`/api/v2/promotions/reviews/by-uuid/${reviewUuid}`);
    expect(afterA2.status).toBe(200);
    expect(JSON.parse(afterA2.body.criteriaVerifiedStatus)).toMatchObject({ "a2.1": "yes" });
    const pts = JSON.parse(afterA2.body.checklistProgressData).sections[0].assessmentPoints;
    expect(pts[0].verifications.some((v: any) => v.id === "verify-master-1")).toBe(true);
    expect(pts[1].verifications.some((v: any) => v.id === "verify-master-2")).toBe(true);
    expect(pts[0].comments.some((c: any) => c.id === "comment-master-1")).toBe(true);
    expect(pts[1].comments.some((c: any) => c.id === "comment-master-2")).toBe(true);
  });

  it("refuses checklist edits with 403 when the review is locked (isLockForm=true on submitted/approved/completed)", async () => {
    const master = asActor(masterUserId, "Ship", [vesselUuid]);
    const supt = asActor(superintendentUserId, "Office");

    for (const status of ["submitted", "approved", "completed"] as const) {
      await pool.query(
        "UPDATE promotion_reviews_v2 SET status = $1, is_lock_form = true WHERE review_uuid = $2",
        [status, lockedReviewUuid],
      );

      const loaded = await master.get(`/api/v2/promotions/reviews/by-uuid/${lockedReviewUuid}`);
      expect(loaded.status).toBe(200);

      const payload = JSON.parse(loaded.body.checklistProgressData);
      payload.sections[0].assessmentPoints[0].verifications.push({
        id: `verify-locked-${status}`,
        verifierName: "Capt. Vikram Master",
        rank: "MASTER",
        date: "14 Dec 26",
      });

      const masterAttempt = await master.patch(`/api/v2/promotions/reviews/${lockedReviewUuid}`, {
        checklistProgressData: JSON.stringify(payload),
        expectedChecklistVersion: loaded.body.checklistVersion,
      });
      expect(masterAttempt.status).toBe(403);
      expect(masterAttempt.body.message).toBe(
        "This promotion review is locked and its checklist cannot be edited.",
      );

      const suptAttempt = await supt.patch(`/api/v2/promotions/reviews/${lockedReviewUuid}`, {
        checklistProgressData: JSON.stringify(payload),
        expectedChecklistVersion: loaded.body.checklistVersion,
      });
      expect(suptAttempt.status).toBe(403);
      expect(suptAttempt.body.message).toBe(
        "This promotion review is locked and its checklist cannot be edited.",
      );
    }

    // Stored checklist row remains completely untouched
    const row = (
      await pool.query(
        "SELECT verifications_data FROM promo_checklist_progress_v2 WHERE review_uuid = $1",
        [lockedReviewUuid],
      )
    ).rows[0];
    expect(JSON.parse(row.verifications_data)).toEqual([]);
  });
});
