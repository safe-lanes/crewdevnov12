import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import express from "express";
import { request as httpRequest } from "node:http";
import { bootstrapMissingTestTables } from "../helpers/private-schema";
import { emptyCompanyFormGrants } from "../../shared/v2/admin/companyFormPermissions";
import { BRIEFING_RESOURCE } from "../../shared/crew-briefing-permissions";

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock("@server/v2/db", () => ({ getDb: () => holder.db }));

import { accessControlController } from "../../server/v2/admin/controllers/accessControlController";
import { requireTrustedAccessControlAdmin } from "../../server/middleware/requireTrustedAccessControlAdmin";
import { seaServiceReadScope } from "../../server/v2/crew-pool/seaServiceReadScope";
import { trainingCertReadScope } from "../../server/v2/crew-pool/trainingCertReadScope";
import { briefingReadScope } from "../../server/v2/crew-pool/briefingReadScope";
import crewRoutes from "../../server/v2/crew-pool/routes";

const schema = `test_screen_enf_${randomUUID().replaceAll("-", "")}`;
const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  options: `-c search_path=${schema}`,
  max: 4,
});

let server: ReturnType<express.Express["listen"]>;
let origin: string;

const call = (method: string, path: string, body?: unknown, user = 84002) =>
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

beforeAll(async () => {
  if (process.env.TEST_DATABASE_VERIFIED !== "true") {
    throw new Error("Verified isolated database required.");
  }
  await admin.query(`CREATE SCHEMA ${schema}`);
  await bootstrapMissingTestTables(admin, schema);
  holder.db = drizzle(pool);

  await pool.query(await readFile("migrations/0236_access_control_management.sql", "utf8"));
  await pool.query(await readFile("migrations/0289_crew_medical_overrides.sql", "utf8"));
  await pool.query(await readFile("migrations/0292_crew_briefing_overrides.sql", "utf8"));
  await pool.query(`
    DELETE FROM master_users;
    INSERT INTO adm_rolemaster_ac(ruid, assigned_role, roletype, parent_owned) VALUES
      ('se-admin', 'Admin', 'Office', true),
      ('se-part-e', 'TEST ONLY Part E Reader', 'Office', false),
      ('se-part-d', 'TEST ONLY Part D Reader', 'Office', false),
      ('se-appraisals', 'TEST ONLY Appraisals Reader', 'Office', false),
      ('se-part-g', 'TEST ONLY Part G Reader', 'Office', false),
      ('se-promo-only', 'TEST ONLY Promo Only Reader', 'Office', false);

    INSERT INTO master_users(id, user_uuid, user_type, role, fullname, designation) VALUES
      (84001, 'se-admin-user', 'Office', 'Admin', 'TEST ONLY Admin', 'Admin'),
      (84002, 'se-part-e-user', 'Office', 'TEST ONLY Part E Reader', 'TEST ONLY E Reader', 'Officer'),
      (84003, 'se-part-d-user', 'Office', 'TEST ONLY Part D Reader', 'TEST ONLY D Reader', 'Officer'),
      (84004, 'se-appraisals-user', 'Office', 'TEST ONLY Appraisals Reader', 'TEST ONLY Appraisals', 'Officer'),
      (84005, 'se-part-g-user', 'Office', 'TEST ONLY Part G Reader', 'TEST ONLY G Reader', 'Officer'),
      (84006, 'se-promo-only-user', 'Office', 'TEST ONLY Promo Only Reader', 'TEST ONLY Promo Only', 'Officer');

    INSERT INTO adm_menumaster_ac(muid, name, route) VALUES
      ('se-cd', 'Crew Database', '/crew-pool/crew-database'),
      ('se-e', 'CP Sea Service', '/crew-pool/sea-service'),
      ('se-d', 'CP Training Certificates', '/crew-pool/training-certificates'),
      ('se-g', 'CP Brief Debrief', '/crew-pool/briefing'),
      ('se-appr', 'Appraisals', '/crewing/appraisals'),
      ('se-promo', 'Promotions', '/promotions');

    INSERT INTO adm_roleaccess_ac(rauid, role_id, menu_id, canview, cancreate, canedit, candelete) VALUES
      ('se-g-admin-cd', 'se-admin', 'se-cd', true, true, true, true),
      ('se-g-e-cd', 'se-part-e', 'se-cd', true, false, false, false),
      ('se-g-e-e', 'se-part-e', 'se-e', true, false, false, false),
      ('se-g-d-cd', 'se-part-d', 'se-cd', true, false, false, false),
      ('se-g-d-d', 'se-part-d', 'se-d', true, false, false, false),
      ('se-g-appr-cd', 'se-appraisals', 'se-cd', true, false, false, false),
      ('se-g-appr-a', 'se-appraisals', 'se-appr', true, false, false, false),
      ('se-g-g-cd', 'se-part-g', 'se-cd', true, false, false, false),
      ('se-g-g-g', 'se-part-g', 'se-g', true, false, false, false),
      ('se-g-promo-p', 'se-promo-only', 'se-promo', true, false, false, false);

    INSERT INTO crew_members_v2(crew_uuid, emp_no, employee_id, first_name, family_name, status, present_rank) VALUES
      ('se-crew-1', 'SE-EMP-1', 'SE-EMP-1', 'TEST ONLY', 'Seafarer', 'On Leave', 'Chief Officer');

    INSERT INTO crew_sea_service(sea_uuid, crew_uuid, service_type, vessel_name, rank) VALUES
      ('se-ss-1', 'se-crew-1', 'company', 'MV TEST SEA', 'Chief Officer');

    INSERT INTO crew_education(edu_uuid, crew_uuid, qualifications, institution) VALUES
      ('se-edu-1', 'se-crew-1', 'B.Sc Nautical Science', 'TEST Maritime Academy');

    INSERT INTO crew_licenses(lic_uuid, crew_uuid, certificate_document, certificate_no) VALUES
      ('se-lic-1', 'se-crew-1', 'Master CoC', 'COC-TEST-001');

    INSERT INTO crew_training_courses(train_uuid, crew_uuid, training_course, certificate_no) VALUES
      ('se-trn-1', 'se-crew-1', 'ECDIS Generic', 'TRN-TEST-001');

    INSERT INTO crew_assignments(assign_uuid, crew_uuid, vessel_uuid, assignment_type, sign_on_date, is_current) VALUES
      ('se-asgn-1', 'se-crew-1', 'se-vessel-1', 'OnBoard', '2026-01-15', true);
  `);

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const id = Number(req.header("x-fixture-user") || 84002);
    (req as any).user = { id, userType: "Office" };
    next();
  });
  app.use(seaServiceReadScope);
  app.use(trainingCertReadScope);
  app.use(briefingReadScope);
  app.put(
    "/api/v2/admin/access-control/roles/:ruid/combined-permissions",
    requireTrustedAccessControlAdmin(),
    accessControlController.saveCombinedPermissions,
  );
  app.use("/api/v2/crew-pool", crewRoutes);

  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address() as any;
      origin = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await pool.end();
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.end();
});

describe("Screen-level enforcement for Part E, Part D, Part G history, and Promotions", () => {
  it("Part E (CP Sea Service): allows data before denial, then revokes via Access Control Save and returns Restricted", async () => {
    const beforeList = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/sea-service", undefined, 84002);
    expect(beforeList.status).toBe(200);
    expect(beforeList.headers["x-crew-sea-service"]).toBe("Allowed");
    expect(JSON.stringify(beforeList.body)).toContain("MV TEST SEA");

    const beforeProfile = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/profile", undefined, 84002);
    expect(beforeProfile.status).toBe(200);
    expect(beforeProfile.body.seaServiceAccess).toBe("Allowed");
    expect(Array.isArray(beforeProfile.body.seaService)).toBe(true);

    // Part E1 caller can also read /assignments for isVesselSynced detection
    const beforeAssign = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/assignments", undefined, 84002);
    expect(beforeAssign.status).toBe(200);

    // Revoke CP Sea Service View through real Access Control Save path
    const save = await call(
      "PUT",
      "/api/v2/admin/access-control/roles/se-part-e/combined-permissions",
      {
        permissions: [
          { menuId: "se-cd", canview: true, cancreate: false, canedit: false, candelete: false },
          { menuId: "se-e", canview: false, cancreate: false, canedit: false, candelete: false },
        ],
        companyFormGrants: emptyCompanyFormGrants(),
        trainingComplianceAllowed: false,
      },
      84001,
    );
    expect(save.status).toBe(200);

    const afterList = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/sea-service", undefined, 84002);
    expect(afterList.status).toBe(403);
    expect(afterList.headers["x-crew-sea-service"]).toBe("Restricted");
    expect(afterList.body).toEqual({ error: "Restricted" });

    const afterByType = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/sea-service/by-type", undefined, 84002);
    expect(afterByType.status).toBe(403);
    expect(afterByType.body).toEqual({ error: "Restricted" });

    const afterExp = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/sea-service/experience", undefined, 84002);
    expect(afterExp.status).toBe(403);
    expect(afterExp.body).toEqual({ error: "Restricted" });

    const afterProfile = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/profile", undefined, 84002);
    expect(afterProfile.status).toBe(200);
    expect(afterProfile.body.seaServiceAccess).toBe("Restricted");
    expect(afterProfile.body.seaService).toBe("Restricted");
    expect(JSON.stringify(afterProfile.body)).not.toContain("MV TEST SEA");
  });

  it("Part D (CP Training Certificates): revokes via Access Control Save while preserving Appraisals caller on /training", async () => {
    const beforeEdu = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/education", undefined, 84003);
    expect(beforeEdu.status).toBe(200);
    expect(JSON.stringify(beforeEdu.body)).toContain("B.Sc Nautical Science");

    const beforeLic = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/licenses", undefined, 84003);
    expect(beforeLic.status).toBe(200);
    expect(JSON.stringify(beforeLic.body)).toContain("Master CoC");

    const beforeTrn = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/training", undefined, 84003);
    expect(beforeTrn.status).toBe(200);
    expect(JSON.stringify(beforeTrn.body)).toContain("ECDIS Generic");

    // Revoke CP Training Certificates View through real Access Control Save path
    const save = await call(
      "PUT",
      "/api/v2/admin/access-control/roles/se-part-d/combined-permissions",
      {
        permissions: [
          { menuId: "se-cd", canview: true, cancreate: false, canedit: false, candelete: false },
          { menuId: "se-d", canview: false, cancreate: false, canedit: false, candelete: false },
        ],
        companyFormGrants: emptyCompanyFormGrants(),
        trainingComplianceAllowed: false,
      },
      84001,
    );
    expect(save.status).toBe(200);

    for (const ep of [
      "/api/v2/crew-pool/crew/se-crew-1/education",
      "/api/v2/crew-pool/crew/se-crew-1/licenses",
      "/api/v2/crew-pool/crew/se-crew-1/licenses/expiring",
      "/api/v2/crew-pool/crew/se-crew-1/training",
      "/api/v2/crew-pool/crew/se-crew-1/training/expiring",
    ]) {
      const res = await call("GET", ep, undefined, 84003);
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: "Restricted" });
    }

    const afterProfile = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/profile", undefined, 84003);
    expect(afterProfile.status).toBe(200);
    expect(afterProfile.body.trainingCertAccess).toBe("Restricted");
    expect(afterProfile.body.education).toBe("Restricted");
    expect(afterProfile.body.licenses).toBe("Restricted");
    expect(afterProfile.body.trainingCourses).toBe("Restricted");
    expect(JSON.stringify(afterProfile.body)).not.toContain("ECDIS Generic");
    expect(JSON.stringify(afterProfile.body)).not.toContain("Master CoC");

    // Appraisals screen caller keeps /training (Part B1 auto-fetch), still denied on /education and /licenses
    const apprTraining = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/training", undefined, 84004);
    expect(apprTraining.status).toBe(200);
    expect(JSON.stringify(apprTraining.body)).toContain("ECDIS Generic");

    const apprEdu = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/education", undefined, 84004);
    expect(apprEdu.status).toBe(403);
  });

  it("Part G history (/assignments): allows with Part G View, then revokes via Access Control Save and returns 403 Restricted", async () => {
    const before = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/assignments", undefined, 84005);
    expect(before.status).toBe(200);
    expect(JSON.stringify(before.body)).toContain("se-asgn-1");

    // Revoke Part G View through real Access Control Save path (briefingSectionDenials)
    const save = await call(
      "PUT",
      "/api/v2/admin/access-control/roles/se-part-g/combined-permissions",
      {
        permissions: [
          { menuId: "se-cd", canview: true, cancreate: false, canedit: false, candelete: false },
        ],
        companyFormGrants: emptyCompanyFormGrants(),
        trainingComplianceAllowed: false,
        briefingSectionDenials: [{ resource: BRIEFING_RESOURCE, action: "view" }],
      },
      84001,
    );
    expect(save.status).toBe(200);

    const after = await call("GET", "/api/v2/crew-pool/crew/se-crew-1/assignments", undefined, 84005);
    expect(after.status).toBe(403);
    expect(after.body).toEqual({ error: "Restricted" });
    expect(JSON.stringify(after.body)).not.toContain("se-asgn-1");
  });

  it("Promotions (/by-emp-no/:empNo/dashboard): works with Promotions View without Crew Database View, then revokes via Access Control Save", async () => {
    // Role has Promotions View ONLY (no Crew Database View) -> succeeds after attachmentAccess decoupling
    const before = await call("GET", "/api/v2/crew-pool/crew/by-emp-no/SE-EMP-1/dashboard", undefined, 84006);
    expect(before.status).toBe(200);
    expect(before.body?.status?.status).toBe("On Board");

    // Revoke Promotions View through real Access Control Save path
    const save = await call(
      "PUT",
      "/api/v2/admin/access-control/roles/se-promo-only/combined-permissions",
      {
        permissions: [
          { menuId: "se-promo", canview: false, cancreate: false, canedit: false, candelete: false },
        ],
        companyFormGrants: emptyCompanyFormGrants(),
        trainingComplianceAllowed: false,
      },
      84001,
    );
    expect(save.status).toBe(200);

    const after = await call("GET", "/api/v2/crew-pool/crew/by-emp-no/SE-EMP-1/dashboard", undefined, 84006);
    expect(after.status).toBe(403);
    expect(JSON.stringify(after.body)).not.toContain("On Leave");
  });
});
