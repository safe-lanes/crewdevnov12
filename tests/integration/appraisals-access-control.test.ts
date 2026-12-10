// @vitest-environment node
import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import express from "express";
import { request as httpRequest } from "node:http";
import { bootstrapMissingTestTables } from "../helpers/private-schema";
import { emptyCompanyFormGrants } from "../../shared/v2/admin/companyFormPermissions";
import { buildAppraisalPDFBytes } from "../../client/src/lib/generateAppraisalPDF";

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock("@server/v2/db", () => ({ getDb: () => holder.db }));

import { accessControlController } from "../../server/v2/admin/controllers/accessControlController";
import { requireTrustedAccessControlAdmin } from "../../server/middleware/requireTrustedAccessControlAdmin";
import appraisalsRoutes from "../../server/v2/appraisals/routes";

const schema = `test_appr_ac_${randomUUID().replaceAll("-", "")}`;
const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  options: `-c search_path=${schema}`,
  max: 4,
});

let server: ReturnType<express.Express["listen"]>;
let origin: string;
let seededAppraisalId: number;
const seededAppraisalUuid = "appr-ac-test-uuid-1";
const seededCrewUuid = "appr-ac-crew-uuid-1";

const call = (method: string, path: string, body?: unknown, user = 89002) =>
  new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: any }>(
    (resolve, reject) => {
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
              resolve({
                status: res.statusCode!,
                headers: res.headers,
                body: text ? JSON.parse(text) : null,
              });
            } catch {
              resolve({ status: res.statusCode!, headers: res.headers, body: text });
            }
          });
        },
      );
      req.on("error", reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    },
  );

async function saveCombined(
  roleId: string,
  permissions: Array<{ menuId: string; canview: boolean; cancreate: boolean; canedit: boolean; candelete: boolean }>,
  appraisalSectionDenials: Array<{ resource: string; action: "view" | "create" | "edit" | "delete" }>,
) {
  const res = await call(
    "PUT",
    `/api/v2/admin/access-control/roles/${roleId}/combined-permissions`,
    {
      permissions,
      companyFormGrants: emptyCompanyFormGrants(),
      trainingComplianceAllowed: false,
      appraisalSectionDenials,
    },
    89001,
  );
  expect(res.status).toBe(200);
  return res.body;
}

beforeAll(async () => {
  if (process.env.TEST_DATABASE_VERIFIED !== "true") {
    throw new Error("Verified isolated database required.");
  }
  await admin.query(`CREATE SCHEMA ${schema}`);
  await bootstrapMissingTestTables(admin, schema);
  holder.db = drizzle(pool);

  await pool.query(await readFile("migrations/0236_access_control_management.sql", "utf8"));
  await pool.query(`
    DELETE FROM master_users;
    INSERT INTO adm_rolemaster_ac(ruid, assigned_role, roletype, parent_owned) VALUES
      ('ap-admin', 'Admin', 'Office', true),
      ('ap-office', 'TEST ONLY Appraisal Office', 'Office', false),
      ('ap-ship', 'TEST ONLY Appraisal Ship', 'Ship', false),
      ('ap-promo', 'TEST ONLY Appraisal Promo Only', 'Office', false),
      ('ap-none', 'TEST ONLY Appraisal None', 'Office', false),
      ('ap-legacy-denied', 'TEST ONLY Appraisal Legacy AP View Denied', 'Office', false);

    INSERT INTO master_users(id, user_uuid, user_type, role, fullname, designation) VALUES
      (89001, 'ap-admin-u', 'Office', 'Admin', 'TEST ONLY Admin', 'Admin'),
      (89002, 'ap-office-u', 'Office', 'TEST ONLY Appraisal Office', 'TEST ONLY Office', 'Manager'),
      (89003, 'ap-ship-u', 'Ship', 'TEST ONLY Appraisal Ship', 'TEST ONLY Master', 'Master'),
      (89004, 'ap-promo-u', 'Office', 'TEST ONLY Appraisal Promo Only', 'TEST ONLY Promo', 'Officer'),
      (89005, 'ap-none-u', 'Office', 'TEST ONLY Appraisal None', 'TEST ONLY None', 'Guest'),
      (89006, 'ap-legacy-u', 'Office', 'TEST ONLY Appraisal Legacy AP View Denied', 'TEST ONLY Legacy', 'Officer');

    INSERT INTO adm_menumaster_ac(muid, name, route) VALUES
      ('m-crewing', 'Crewing', '/'),
      ('m-appr-all', 'Appraisals All', '/appraisals/all'),
      ('m-ap-c', 'AP Competence', '/appraisals/competence'),
      ('m-promo', 'Promotions', '/promotions'),
      ('m-promo-all', 'Promotions All', '/promotions/all');

    INSERT INTO adm_roleaccess_ac(rauid, role_id, menu_id, canview, cancreate, canedit, candelete) VALUES
      ('g-off-cr', 'ap-office', 'm-crewing', true, true, true, true),
      ('g-off-all', 'ap-office', 'm-appr-all', true, true, true, true),
      ('g-ship-cr', 'ap-ship', 'm-crewing', true, true, true, true),
      ('g-ship-all', 'ap-ship', 'm-appr-all', true, true, true, true),
      ('g-promo-p', 'ap-promo', 'm-promo', true, false, false, false),
      ('g-leg-cr', 'ap-legacy-denied', 'm-crewing', true, false, false, false),
      ('g-leg-all', 'ap-legacy-denied', 'm-appr-all', true, false, false, false),
      ('g-leg-apc', 'ap-legacy-denied', 'm-ap-c', false, false, false, false);
  `);

  // Run migration 0294 AFTER seeding the legacy AP Competence View=false row
  await pool.query(await readFile("migrations/0294_adm_appraisal_section_overrides.sql", "utf8"));

  // Seed one appraisal with Competence (Part C) and Office Review (Part G) rows
  const ins = await pool.query(`
    INSERT INTO appraisal_results_v2(
      appraisal_uuid, crew_member_id, appraisal_type, appraisal_date,
      seafarers_name, seafarers_rank, vessel, status, submitted_by,
      stage1_status, stage2_status, competence_rating, overall_rating
    ) VALUES (
      $1, $2, 'Mid Term', '2026-12-01',
      'TEST ONLY Seafarer', 'Chief Officer', 'MV Test Vessel', 'draft', 'TEST ONLY Admin',
      'completed', 'completed', '4.2', '4.2'
    ) RETURNING id
  `, [seededAppraisalUuid, seededCrewUuid]);
  seededAppraisalId = ins.rows[0].id;

  // Seed a submitted appraisal with a form version pin for promotion-recommendations count
  await pool.query(`
    INSERT INTO appraisal_results_v2(
      appraisal_uuid, crew_member_id, appraisal_type, appraisal_date,
      seafarers_name, seafarers_rank, vessel, status, submitted_by,
      form_version_id, form_version_uuid
    ) VALUES (
      'appr-ac-promo-uuid-2', $1, 'Mid Term', '2026-12-01',
      'TEST ONLY Seafarer', 'Chief Officer', 'MV Test Vessel', 'pending_review', 'TEST ONLY Admin',
      1, 'fv-ac-test-1'
    )
  `, [seededCrewUuid]);

  await pool.query(`
    INSERT INTO appr_competence_assessments_v2(competence_uuid, appraisal_uuid, assessment_criteria, weight, effectiveness, comment)
    VALUES ('comp-1', $1, 'CONFIDENTIAL_COMPETENCE_CRITERION', 50, '4-exceeds-expectations', 'Strong navigation')
  `, [seededAppraisalUuid]);

  await pool.query(`
    INSERT INTO appr_office_reviews_v2(office_review_uuid, appraisal_uuid, name, position, feedback, is_assigned)
    VALUES ('rev-1', $1, 'Superintendent A', 'Marine Superintendent', 'CONFIDENTIAL_OFFICE_FEEDBACK', true)
  `, [seededAppraisalUuid]);

  await pool.query(`
    INSERT INTO appr_recommendations_v2(recommendation_uuid, appraisal_uuid, question, answer, comment)
    VALUES ('rec-1', 'appr-ac-promo-uuid-2', 'Recommended for Promotion?', 'Yes', 'Ready')
  `);

  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    const id = Number(req.headers["x-fixture-user"]);
    req.user = { id, userType: id === 89003 ? "Ship" : "Office" };
    next();
  });
  app.get(
    "/api/v2/admin/access-control/roles/:ruid/appraisal-sections",
    requireTrustedAccessControlAdmin(),
    accessControlController.getAppraisalSections,
  );
  app.put(
    "/api/v2/admin/access-control/roles/:ruid/combined-permissions",
    requireTrustedAccessControlAdmin(),
    accessControlController.saveCombinedPermissions,
  );
  app.use("/api/v2/appraisals", appraisalsRoutes);

  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address() as any;
      origin = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await pool.end();
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.end();
});

describe("Appraisals Access Control (Layer a) via Access Control Save", () => {
  it("copies only existing stored AP section View denials on migration 0294 without altering adm_roleaccess_ac", async () => {
    const overrides = await pool.query(
      `SELECT role_id, resource_key, action, decision FROM adm_appraisal_section_overrides ORDER BY role_id, resource_key`,
    );
    expect(overrides.rows).toEqual([
      { role_id: "ap-legacy-denied", resource_key: "appraisal.part_c", action: "view", decision: "deny" },
    ]);

    const legacyGrant = await pool.query(
      `SELECT canview, cancreate, canedit, candelete FROM adm_roleaccess_ac WHERE rauid = 'g-leg-apc'`,
    );
    expect(legacyGrant.rows[0]).toEqual({
      canview: false,
      cancreate: false,
      canedit: false,
      candelete: false,
    });
  });

  it("enforces section View denial saved through Access Control across API reads and PDF output", async () => {
    // Deny Part C (Competence) View for ap-office via combined Access Control Save
    await saveCombined(
      "ap-office",
      [
        { menuId: "m-crewing", canview: true, cancreate: true, canedit: true, candelete: true },
        { menuId: "m-appr-all", canview: true, cancreate: true, canedit: true, candelete: true },
      ],
      [{ resource: "appraisal.part_c", action: "view" }],
    );

    const readRes = await call("GET", `/api/v2/appraisals/${seededAppraisalId}`, undefined, 89002);
    expect(readRes.status).toBe(200);
    expect(readRes.body.sectionAccess.C).toBe("Restricted");
    expect(readRes.body.sectionAccess.G).toBe("Allowed");
    expect(readRes.body.competenceRating).toBeNull();
    const parsedData = JSON.parse(readRes.body.appraisalData);
    expect(parsedData.competenceAssessments).toBe("Restricted");
    expect(JSON.stringify(readRes.body)).not.toContain("CONFIDENTIAL_COMPETENCE_CRITERION");

    // Verify PDF output prints "Restricted" and omits the competence criterion when Part C is restricted
    const pdfBytes = await buildAppraisalPDFBytes({
      headerFormName: "Crew Appraisal",
      docContext: "TEST ONLY Seafarer",
      appraisalNo: `#${seededAppraisalId}`,
      basicFields: [{ label: "Seafarer's Name", value: "TEST ONLY Seafarer" }],
      statusFields: [{ label: "Current Status", value: "Pending_review" }],
      showB: false,
      showB1: false,
      showB2: false,
      showC: true,
      showD: false,
      showE: false,
      showF: false,
      showG: false,
      restrictedSections: { C: true },
      trainings: { headers: [], widths: [], rows: [] },
      targets: { headers: [], widths: [], rows: [] },
      competence: {
        headers: ["Assessment Criteria"],
        widths: [1],
        rows: [["CONFIDENTIAL_COMPETENCE_CRITERION"]],
      },
      behavioural: { headers: [], widths: [], rows: [] },
      trainingNeeds: { headers: [], widths: [], rows: [] },
      recommendations: { headers: [], widths: [], rows: [] },
      appraiserComments: { headers: [], widths: [], rows: [] },
      seafarerComments: { headers: [], widths: [], rows: [] },
      officeReviews: { headers: [], widths: [], rows: [] },
      trainingFollowups: { headers: [], widths: [], rows: [] },
    });
    const pdfText = Buffer.from(pdfBytes).toString("latin1");
    expect(pdfText.length).toBeGreaterThan(200);
    expect(pdfText).not.toContain("CONFIDENTIAL_COMPETENCE_CRITERION");

    // Restore ap-office to no denials
    await saveCombined(
      "ap-office",
      [
        { menuId: "m-crewing", canview: true, cancreate: true, canedit: true, candelete: true },
        { menuId: "m-appr-all", canview: true, cancreate: true, canedit: true, candelete: true },
      ],
      [],
    );
  });

  it("enforces section Edit denial and preserves other sections' data on partial save without wiping", async () => {
    // Deny Part G Edit for ap-office via combined Access Control Save
    await saveCombined(
      "ap-office",
      [
        { menuId: "m-crewing", canview: true, cancreate: true, canedit: true, candelete: true },
        { menuId: "m-appr-all", canview: true, cancreate: true, canedit: true, candelete: true },
      ],
      [{ resource: "appraisal.part_g", action: "edit" }],
    );

    // Partial save editing Part C while omitting Part G must succeed AND preserve Part G rows
    const partialOk = await call(
      "PUT",
      `/api/v2/appraisals/${seededAppraisalId}`,
      {
        appraisalData: {
          competenceAssessments: [
            {
              assessmentCriteria: "CONFIDENTIAL_COMPETENCE_CRITERION",
              weight: 50,
              effectiveness: "5-outstanding",
              comment: "Updated safely",
            },
          ],
        },
      },
      89002,
    );
    expect(partialOk.status).toBe(200);
    const afterPartial = JSON.parse(partialOk.body.appraisalData);
    expect(afterPartial.competenceAssessments[0].comment).toBe("Updated safely");
    expect(afterPartial.officeReviews).toHaveLength(1);
    expect(afterPartial.officeReviews[0].feedback).toBe("CONFIDENTIAL_OFFICE_FEEDBACK");

    // Attempting to edit Part G must be rejected with 403 and leave Part G untouched
    const editPartG = await call(
      "PUT",
      `/api/v2/appraisals/${seededAppraisalId}`,
      {
        appraisalData: {
          officeReviews: [
            {
              name: "Superintendent A",
              position: "Marine Superintendent",
              feedback: "UNAUTHORIZED_EDIT",
              isAssigned: true,
            },
          ],
        },
      },
      89002,
    );
    expect(editPartG.status).toBe(403);

    const verifyG = await pool.query(
      `SELECT feedback FROM appr_office_reviews_v2 WHERE appraisal_uuid = $1 AND COALESCE(is_deleted, false) = false`,
      [seededAppraisalUuid],
    );
    expect(verifyG.rows[0].feedback).toBe("CONFIDENTIAL_OFFICE_FEEDBACK");
  });

  it("blocks Ship logins from editing Part G or submitting Stage 3 on the server", async () => {
    const shipPutG = await call(
      "PUT",
      `/api/v2/appraisals/${seededAppraisalId}`,
      {
        appraisalData: {
          officeReviews: [
            {
              name: "Master Ship",
              position: "Master",
              feedback: "SHIP_SHOULD_NOT_WRITE_PART_G",
              isAssigned: false,
            },
          ],
        },
      },
      89003,
    );
    expect(shipPutG.status).toBe(403);

    const shipStage3 = await call(
      "POST",
      `/api/v2/appraisals/${seededAppraisalId}/submit-stage3`,
      {
        data: {
          officeReviews: [
            {
              name: "Master Ship",
              position: "Master",
              feedback: "SHIP_STAGE3_BLOCKED",
            },
          ],
          trainingFollowups: [],
        },
      },
      89003,
    );
    expect(shipStage3.status).toBe(403);
  });

  it("enforces Appraisal Delete and Promotions per-screen access on promotion-recommendations", async () => {
    // Unauthorised role (ap-none) is blocked from reading appraisals & promotion recommendations
    const noneList = await call("GET", "/api/v2/appraisals", undefined, 89005);
    expect(noneList.status).toBe(403);
    const nonePromo = await call(
      "GET",
      `/api/v2/appraisals/crew/${seededCrewUuid}/promotion-recommendations`,
      undefined,
      89005,
    );
    expect(nonePromo.status).toBe(403);

    // Promotions-only role (ap-promo) CAN read promotion-recommendations without Appraisals rights
    const promoOk = await call(
      "GET",
      `/api/v2/appraisals/crew/${seededCrewUuid}/promotion-recommendations`,
      undefined,
      89004,
    );
    expect(promoOk.status).toBe(200);
    expect(promoOk.body.count).toBe(1);

    // Revoke Appraisals All Delete for ap-office via combined Save → DELETE must return 403
    await saveCombined(
      "ap-office",
      [
        { menuId: "m-crewing", canview: true, cancreate: true, canedit: true, candelete: true },
        { menuId: "m-appr-all", canview: true, cancreate: true, canedit: true, candelete: false },
      ],
      [],
    );
    const delDenied = await call("DELETE", `/api/v2/appraisals/${seededAppraisalId}`, undefined, 89002);
    expect(delDenied.status).toBe(403);

    // Grant Appraisals All Delete back via combined Save → DELETE succeeds
    await saveCombined(
      "ap-office",
      [
        { menuId: "m-crewing", canview: true, cancreate: true, canedit: true, candelete: true },
        { menuId: "m-appr-all", canview: true, cancreate: true, canedit: true, candelete: true },
      ],
      [],
    );
    const delOk = await call("DELETE", `/api/v2/appraisals/${seededAppraisalId}`, undefined, 89002);
    expect(delOk.status).toBe(200);
    expect(delOk.body.success).toBe(true);
  });
});
