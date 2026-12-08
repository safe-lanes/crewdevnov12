import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import express from "express";
import { request as httpRequest } from "node:http";
import { bootstrapMissingTestTables } from "../helpers/private-schema";
import { emptyCompanyFormGrants } from "../../shared/v2/admin/companyFormPermissions";

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock("@server/v2/db", () => ({ getDb: () => holder.db }));

import { travelIdReadScope, withTravelIdReadState } from "../../server/v2/crew-pool/travelIdReadScope";
import { crewMembersService } from "../../server/v2/crew-pool/services/crewMembersService";
import { accessControlController } from "../../server/v2/admin/controllers/accessControlController";
import { requireTrustedAccessControlAdmin } from "../../server/middleware/requireTrustedAccessControlAdmin";
import crewRoutes from "../../server/v2/crew-pool/routes";
import alertsRoutes from "../../server/v2/alerts/routes";
import vesselRoutes from "../../server/v2/vessel/routes";
import { DatabaseStorage } from "../../server/database";

const schema = `test_travel_id_${randomUUID().replaceAll("-", "")}`;
const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  options: `-c search_path=${schema}`,
  max: 4,
});

let server: ReturnType<express.Express["listen"]>;
let origin: string;

const call = (method: string, path: string, body?: unknown, user = 82002) =>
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
  await pool.query(`
    DELETE FROM master_users;
    INSERT INTO adm_rolemaster_ac(ruid, assigned_role, roletype, parent_owned) VALUES
      ('tc-admin', 'Admin', 'Office', true),
      ('tc-reader', 'TEST ONLY Travel ID reader', 'Office', false),
      ('tc-vessel-list', 'TEST ONLY Crew List viewer', 'Office', false),
      ('tc-no-vessel', 'TEST ONLY No vessel viewer', 'Office', false);

    INSERT INTO master_users(id, user_uuid, user_type, role, fullname, designation) VALUES
      (82001, 'tc-admin-user', 'Office', 'Admin', 'TEST ONLY C Admin', 'Admin'),
      (82002, 'tc-reader-user', 'Office', 'TEST ONLY Travel ID reader', 'TEST ONLY C Reader', 'Officer'),
      (82003, 'tc-vessel-list-user', 'Office', 'TEST ONLY Crew List viewer', 'TEST ONLY Crew List', 'Officer'),
      (82004, 'tc-no-vessel-user', 'Office', 'TEST ONLY No vessel viewer', 'TEST ONLY No Vessel', 'Officer');

    INSERT INTO adm_menumaster_ac(muid, name, route) VALUES
      ('tc-cd', 'Crew Database', '/crew-pool/crew-database'),
      ('tc-part-c', 'CP Travel ID Documents', '/crew-pool/travel-id-documents'),
      ('tc-crew-list', 'Crew List', '/vessel/crew-list'),
      ('tc-planning', 'Planning', '/vessel/planning');

    INSERT INTO adm_roleaccess_ac(rauid, role_id, menu_id, canview, cancreate, canedit, candelete) VALUES
      ('tc-g-admin-cd', 'tc-admin', 'tc-cd', true, true, true, true),
      ('tc-g-admin-c', 'tc-admin', 'tc-part-c', true, true, true, true),
      ('tc-g-reader-cd', 'tc-reader', 'tc-cd', true, false, false, false),
      ('tc-g-reader-c', 'tc-reader', 'tc-part-c', true, false, false, false),
      ('tc-g-vlist-cl', 'tc-vessel-list', 'tc-crew-list', true, false, false, false),
      ('tc-g-vlist-cd', 'tc-vessel-list', 'tc-cd', true, false, false, false),
      ('tc-g-vlist-c', 'tc-vessel-list', 'tc-part-c', false, false, false, false);

    INSERT INTO crew_members_v2(crew_uuid, emp_no, employee_id, first_name, family_name, status) VALUES
      ('tc-crew-1', 'TC-EMP-1', 'TC-EMP-1', 'TEST ONLY', 'Seafarer', 'On Board');

    INSERT INTO crew_documents(doc_uuid, crew_uuid, document_name, number, issued, expiry, issuing_authority) VALUES
      ('tc-doc-1', 'tc-crew-1', 'Passport', 'SECRET-PASS-999', '2024-01-01', '2026-12-20', 'Maritime Authority');

    INSERT INTO crew_documents_attachments(att_uuid, doc_uuid, file_name, file_type, file_data) VALUES
      ('tc-doc-att-1', 'tc-doc-1', 'passport.txt', 'text/plain', 'data:text/plain;base64,U0VDUkVU');

    INSERT INTO crew_visas(visa_uuid, crew_uuid, country, serial_no, issued, expiry, visa_type) VALUES
      ('tc-visa-1', 'tc-crew-1', 'USA', 'SECRET-VISA-888', '2024-01-01', '2026-12-20', 'C1/D');

    INSERT INTO crew_visas_attachments(att_uuid, visa_uuid, file_name, file_type, file_data) VALUES
      ('tc-visa-att-1', 'tc-visa-1', 'visa.txt', 'text/plain', 'data:text/plain;base64,VklTQQ==');

    INSERT INTO crew_members(id, first_name, nationality, present_rank, documents, visas) VALUES
      ('tc-legacy-1', 'TEST ONLY', 'Indian', 'Master', '[{"document":"Passport","number":"LEGACY-PASS"}]', '[{"visaType":"C1/D"}]');

    INSERT INTO master_vessels(vessel_uuid, vessel, vessel_type, is_active, is_deleted) VALUES
      ('tc-vessel-1', 'MV TEST C', 'Oil Tanker', true, false);

    INSERT INTO vessel_planning_v2(plan_uuid, vessel_uuid, rank_id, rank, crew_uuid, crew_status, is_deleted) VALUES
      ('tc-plan-1', 'tc-vessel-1', 'Master', 'Master', 'tc-crew-1', 'primary', false);

    INSERT INTO alert_policies_v2(apuuid, alert_type, enabled, priority, recipients, thresholds, is_deleted) VALUES
      ('tc-pol-doc', 'document_expiration', true, 'high', '{"roles":["admin","office"]}', '{"daysBefore":30}', false),
      ('tc-pol-visa', 'visa_expiration', true, 'high', '{"roles":["admin","office"]}', '{"daysBefore":30}', false),
      ('tc-pol-relief', 'relief_due', true, 'medium', '{"roles":["admin","office"]}', '{"daysBefore":14}', false);

    INSERT INTO alert_events_v2(aeuuid, policy_uuid, alert_type, priority, object_type, object_id, dedupe_key, state, payload, is_deleted) VALUES
      ('tc-ev-doc', 'tc-pol-doc', 'document_expiration', 'high', 'crew_member', 'tc-crew-1', 'tc-dedupe-doc', 'expiring', '{"documentName":"Passport","expiryDate":"2026-12-20","link":"/crew-pool?crew=tc-crew-1&section=C&doc=tc-doc-1"}', false),
      ('tc-ev-visa', 'tc-pol-visa', 'visa_expiration', 'high', 'crew_member', 'tc-crew-1', 'tc-dedupe-visa', 'expiring', '{"visaType":"C1/D","expiryDate":"2026-12-20","link":"/crew-pool?crew=tc-crew-1&section=C&visa=tc-visa-1"}', false),
      ('tc-ev-relief', 'tc-pol-relief', 'relief_due', 'medium', 'vessel_planning', '1', 'tc-dedupe-relief', 'due', '{"alertMessage":"Relief due"}', false);
  `);

  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.user = { id: Number(req.headers["x-fixture-user"]), userType: "Office" };
    next();
  });
  app.use(travelIdReadScope);
  app.put(
    "/api/v2/admin/access-control/roles/:ruid/combined-permissions",
    requireTrustedAccessControlAdmin(),
    accessControlController.saveCombinedPermissions,
  );
  app.use("/api/v2/crew-pool", crewRoutes);
  app.use("/api/v2/alerts", alertsRoutes);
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
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await pool.end();
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.end();
});

describe("Crew Database Part C — Travel & ID documents enforcement", () => {
  it("allows Part C reads before denial, then enforces a real HTTP Access Control denial across all Part C endpoints, attachments, alerts, and legacy storage", async () => {
    // 1. Before denial: locally created role holds both Crew Database View and CP Travel ID Documents View
    const docsBefore = await call("GET", "/api/v2/crew-pool/crew/tc-crew-1/documents", undefined, 82002);
    expect(docsBefore.status).toBe(200);
    expect(docsBefore.body).toHaveLength(1);
    expect(docsBefore.body[0].number).toBe("SECRET-PASS-999");

    const profileBefore = await call("GET", "/api/v2/crew-pool/crew/tc-crew-1/profile", undefined, 82002);
    expect(profileBefore.status).toBe(200);
    expect(profileBefore.body.travelIdAccess).toBe("Allowed");
    expect(profileBefore.body.documents).toHaveLength(1);
    expect(profileBefore.body.visas).toHaveLength(1);

    const docAttBefore = await call("GET", "/api/v2/crew-pool/documents/attachments/tc-doc-att-1/raw", undefined, 82002);
    expect(docAttBefore.status).toBe(200);

    // 2. Save real Part C denial for locally created role through Access Control's own HTTP path
    const saveRes = await call(
      "PUT",
      "/api/v2/admin/access-control/roles/tc-reader/combined-permissions",
      {
        permissions: [
          { menuId: "tc-cd", canview: true, cancreate: false, canedit: false, candelete: false },
          { menuId: "tc-part-c", canview: false, cancreate: false, canedit: false, candelete: false },
        ],
        companyFormGrants: emptyCompanyFormGrants(),
        trainingComplianceAllowed: false,
      },
      82001,
    );
    expect(saveRes.status).toBe(200);

    // 3. After denial: every Part C read endpoint is blocked or returns Restricted
    const docsAfter = await call("GET", "/api/v2/crew-pool/crew/tc-crew-1/documents", undefined, 82002);
    expect(docsAfter.status).toBe(403);
    expect(docsAfter.body.error).toBe("Restricted");

    const visasAfter = await call("GET", "/api/v2/crew-pool/crew/tc-crew-1/visas", undefined, 82002);
    expect(visasAfter.status).toBe(403);
    expect(visasAfter.body.error).toBe("Restricted");

    const expiringAfter = await call("GET", "/api/v2/crew-pool/crew/tc-crew-1/visas/expiring", undefined, 82002);
    expect(expiringAfter.status).toBe(403);
    expect(expiringAfter.body.error).toBe("Restricted");

    const profileAfter = await call("GET", "/api/v2/crew-pool/crew/tc-crew-1/profile", undefined, 82002);
    expect(profileAfter.status).toBe(200);
    expect(profileAfter.headers["x-crew-travel-id"]).toBe("Restricted");
    expect(profileAfter.body.travelIdAccess).toBe("Restricted");
    expect(profileAfter.body.documents).toBe("Restricted");
    expect(profileAfter.body.visas).toBe("Restricted");
    expect(JSON.stringify(profileAfter.body)).not.toContain("SECRET-PASS-999");
    expect(JSON.stringify(profileAfter.body)).not.toContain("SECRET-VISA-888");

    const docAttAfter = await call("GET", "/api/v2/crew-pool/documents/attachments/tc-doc-att-1/raw", undefined, 82002);
    expect(docAttAfter.status).toBe(403);

    const visaAttAfter = await call("GET", "/api/v2/crew-pool/visas/attachments/tc-visa-att-1/raw", undefined, 82002);
    expect(visaAttAfter.status).toBe(403);

    // 4. Alerts: spoofed ?roleName=admin is ignored; Part C alerts are hidden; relief_due remains visible
    const alertsDenied = await call(
      "GET",
      "/api/v2/alerts/events/for-current-user?roleName=admin",
      undefined,
      82002,
    );
    expect(alertsDenied.status).toBe(200);
    const alertTypes = (alertsDenied.body as any[]).map((e) => e.alertType);
    expect(alertTypes).not.toContain("document_expiration");
    expect(alertTypes).not.toContain("visa_expiration");
    expect(alertTypes).toContain("relief_due");

    const ackDenied = await call("POST", "/api/v2/alerts/events/tc-ev-doc/acknowledge", {}, 82002);
    expect(ackDenied.status).toBe(403);
    expect(ackDenied.body.error).toBe("Restricted");

    const scanDenied = await call("POST", "/api/v2/alerts/scan", {}, 82002);
    expect(scanDenied.status).toBe(200);
    expect(scanDenied.body.visaAlerts).toBe("Restricted");
    expect(scanDenied.body.docAlerts).toBe("Restricted");

    // Admin with Part C View still receives Part C alerts
    const alertsAdmin = await call("GET", "/api/v2/alerts/events/for-current-user", undefined, 82001);
    expect(alertsAdmin.status).toBe(200);
    const adminTypes = (alertsAdmin.body as any[]).map((e) => e.alertType);
    expect(adminTypes).toContain("document_expiration");
    expect(adminTypes).toContain("visa_expiration");

    // 5. Legacy DatabaseStorage masks documents & visas as 'Restricted' in PostgreSQL SELECT
    const storage = new DatabaseStorage();
    (storage as any).db = holder.db;
    const legacyDenied = await withTravelIdReadState(
      { allowed: false, ship: false, roleId: "tc-reader", roleName: "TEST ONLY Travel ID reader", roleType: "Office", masterUserId: 82002 },
      () => storage.getCrewMembers(),
    );
    expect(legacyDenied).toHaveLength(1);
    expect(legacyDenied[0].documents).toBe("Restricted");
    expect(legacyDenied[0].visas).toBe("Restricted");
  });

  it("guards GET /api/v2/vessel/:vesselUuid/planning by Vessel Crew List/Planning View without narrowing by Part C", async () => {
    // User 82003 has Crew List View but NO CP Travel ID Documents View → must still receive Part C expiry counts
    const allowedRes = await call("GET", "/api/v2/vessel/tc-vessel-1/planning", undefined, 82003);
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.body).toHaveLength(1);
    expect(allowedRes.body[0].docExpiryDetails.some((d: any) => d.category === "Travel Docs")).toBe(true);
    expect(allowedRes.body[0].docExpiryDetails.some((d: any) => d.category === "Visas")).toBe(true);

    // User 82004 has neither Crew List View nor Planning View → must be blocked (403)
    const deniedRes = await call("GET", "/api/v2/vessel/tc-vessel-1/planning", undefined, 82004);
    expect(deniedRes.status).toBe(403);
  });

  it("measures DB-side query times for crew list and full profile with Part C allowed vs denied", async () => {
    const allowedState = { allowed: true, ship: false, roleId: "tc-admin", roleName: "Admin", roleType: "Office", masterUserId: 82001 };
    const deniedState = { allowed: false, ship: false, roleId: "tc-reader", roleName: "TEST ONLY Travel ID reader", roleType: "Office", masterUserId: 82002 };

    const t1 = performance.now();
    await withTravelIdReadState(allowedState, () => crewMembersService.getAllWithDetails({}));
    const listAllowedMs = +(performance.now() - t1).toFixed(2);

    const t2 = performance.now();
    await withTravelIdReadState(deniedState, () => crewMembersService.getAllWithDetails({}));
    const listDeniedMs = +(performance.now() - t2).toFixed(2);

    const t3 = performance.now();
    const profAllowed = await withTravelIdReadState(allowedState, () => crewMembersService.getFullProfile("tc-crew-1"));
    const profileAllowedMs = +(performance.now() - t3).toFixed(2);

    const t4 = performance.now();
    const profDenied = await withTravelIdReadState(deniedState, () => crewMembersService.getFullProfile("tc-crew-1"));
    const profileDeniedMs = +(performance.now() - t4).toFixed(2);

    console.log("[Part C DB timing]", { listAllowedMs, listDeniedMs, profileAllowedMs, profileDeniedMs });
    expect(profAllowed?.travelIdAccess).toBe("Allowed");
    expect(profDenied?.travelIdAccess).toBe("Restricted");
    expect(profDenied?.documents).toBe("Restricted");
    expect(profDenied?.visas).toBe("Restricted");
  });
});
