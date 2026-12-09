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

import { accessControlController } from "../../server/v2/admin/controllers/accessControlController";
import { requireTrustedAccessControlAdmin } from "../../server/middleware/requireTrustedAccessControlAdmin";
import crewRoutes from "../../server/v2/crew-pool/routes";

const schema = `test_part_a_${randomUUID().replaceAll("-", "")}`;
const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  options: `-c search_path=${schema}`,
  max: 4,
});

let server: ReturnType<express.Express["listen"]>;
let origin: string;

const call = (method: string, path: string, body?: unknown, user = 83002) =>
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
      ('pa-admin', 'Admin', 'Office', true),
      ('pa-reader', 'TEST ONLY Part A reader', 'Office', false),
      ('pa-promo-reader', 'TEST ONLY Promo Reader', 'Office', false),
      ('pa-mgmt-dash', 'TEST ONLY Mgmt Dashboard', 'Office', false),
      ('pa-none', 'TEST ONLY No Dash Grants', 'Office', false);

    INSERT INTO master_users(id, user_uuid, user_type, role, fullname, designation) VALUES
      (83001, 'pa-admin-user', 'Office', 'Admin', 'TEST ONLY A Admin', 'Admin'),
      (83002, 'pa-reader-user', 'Office', 'TEST ONLY Part A reader', 'TEST ONLY A Reader', 'Officer'),
      (83003, 'pa-promo-reader-user', 'Office', 'TEST ONLY Promo Reader', 'TEST ONLY Promo Reader', 'Officer'),
      (83004, 'pa-mgmt-dash-user', 'Office', 'TEST ONLY Mgmt Dashboard', 'TEST ONLY Mgmt Dash', 'Manager'),
      (83005, 'pa-none-user', 'Office', 'TEST ONLY No Dash Grants', 'TEST ONLY No Grants', 'Guest');

    INSERT INTO adm_menumaster_ac(muid, name, route) VALUES
      ('pa-cd', 'Crew Database', '/crew-pool/crew-database'),
      ('pa-cp-dash', 'CP Dashboard', '/crew-pool/dashboard'),
      ('pa-promo', 'Promotions', '/promotions'),
      ('pa-promo-all', 'Promotions All', '/promotions/all'),
      ('pa-dash', 'Dashboard', '/dashboard');

    INSERT INTO adm_roleaccess_ac(rauid, role_id, menu_id, canview, cancreate, canedit, candelete) VALUES
      ('pa-g-admin-cd', 'pa-admin', 'pa-cd', true, true, true, true),
      ('pa-g-admin-a', 'pa-admin', 'pa-cp-dash', true, true, true, true),
      ('pa-g-reader-cd', 'pa-reader', 'pa-cd', true, false, false, false),
      ('pa-g-reader-a', 'pa-reader', 'pa-cp-dash', true, false, false, false),
      ('pa-g-promo-cd', 'pa-promo-reader', 'pa-cd', true, false, false, false),
      ('pa-g-promo-p', 'pa-promo-reader', 'pa-promo', true, false, false, false),
      ('pa-g-mgmt-d', 'pa-mgmt-dash', 'pa-dash', true, false, false, false);

    INSERT INTO crew_members_v2(crew_uuid, emp_no, employee_id, first_name, family_name, status, present_rank) VALUES
      ('pa-crew-1', 'PA-EMP-1', 'PA-EMP-1', 'TEST ONLY', 'Seafarer', 'On Leave', 'Chief Officer');
  `);

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const id = Number(req.header("x-fixture-user") || 83002);
    (req as any).user = { id, userType: "Office" };
    next();
  });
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

describe("Crew Database Part A — Dashboard enforcement and sibling dashboard guards", () => {
  it("allows Part A Dashboard before denial, then removes CP Dashboard View via Access Control Save and returns 403 Restricted with no data", async () => {
    const before = await call("GET", "/api/v2/crew-pool/crew/pa-crew-1/dashboard", undefined, 83002);
    expect(before.status).toBe(200);
    expect(before.headers["x-crew-dashboard"]).toBe("Allowed");
    expect(before.body?.status?.status).toBe("On Leave");

    // Revoke CP Dashboard View through the real Access Control Save HTTP path (keep Crew Database View = true)
    const save = await call(
      "PUT",
      "/api/v2/admin/access-control/roles/pa-reader/combined-permissions",
      {
        permissions: [
          { menuId: "pa-cd", canview: true, cancreate: false, canedit: false, candelete: false },
          { menuId: "pa-cp-dash", canview: false, cancreate: false, canedit: false, candelete: false },
        ],
        companyFormGrants: emptyCompanyFormGrants(),
        trainingComplianceAllowed: false,
      },
      83001,
    );
    expect(save.status).toBe(200);

    const after = await call("GET", "/api/v2/crew-pool/crew/pa-crew-1/dashboard", undefined, 83002);
    expect(after.status).toBe(403);
    expect(after.headers["x-crew-dashboard"]).toBe("Restricted");
    expect(after.body).toEqual({ error: "Restricted" });
    expect(JSON.stringify(after.body)).not.toContain("On Leave");
    expect(JSON.stringify(after.body)).not.toContain("experience");
  });

  it("guards GET /api/v2/crew-pool/crew/by-emp-no/:empNo/dashboard by Promotions / Promotions All View without requiring CP Dashboard", async () => {
    // Role with Promotions View (and NO CP Dashboard View) succeeds
    const allowed = await call("GET", "/api/v2/crew-pool/crew/by-emp-no/PA-EMP-1/dashboard", undefined, 83003);
    expect(allowed.status).toBe(200);
    expect(allowed.body?.status?.status).toBe("On Leave");

    // Role with Crew Database View (after CP Dashboard revocation) but NO Promotions / Promotions All View is denied
    const deniedNoPromo = await call("GET", "/api/v2/crew-pool/crew/by-emp-no/PA-EMP-1/dashboard", undefined, 83002);
    expect(deniedNoPromo.status).toBe(403);

    // Role with no grants is denied
    const denied = await call("GET", "/api/v2/crew-pool/crew/by-emp-no/PA-EMP-1/dashboard", undefined, 83005);
    expect(denied.status).toBe(403);
  });

  it("guards POST /api/v2/crew-pool/dashboard/ranks-as-of by Dashboard View without requiring CP Dashboard", async () => {
    const payload = { date: "2026-12-01", empNos: ["PA-EMP-1"] };

    // Office role with Dashboard View and NO CP Dashboard View succeeds
    const allowed = await call("POST", "/api/v2/crew-pool/dashboard/ranks-as-of", payload, 83004);
    expect(allowed.status).toBe(200);
    expect(allowed.body).toHaveProperty("data");

    // Role without Dashboard View is denied
    const denied = await call("POST", "/api/v2/crew-pool/dashboard/ranks-as-of", payload, 83005);
    expect(denied.status).toBe(403);
  });

  it("measures Part A Dashboard request latency with Part A allowed vs denied", async () => {
    // Warm-up
    await call("GET", "/api/v2/crew-pool/crew/pa-crew-1/dashboard", undefined, 83001);
    await call("GET", "/api/v2/crew-pool/crew/pa-crew-1/dashboard", undefined, 83002);

    const t0 = performance.now();
    const resAllowed = await call("GET", "/api/v2/crew-pool/crew/pa-crew-1/dashboard", undefined, 83001);
    const allowedMs = Math.round((performance.now() - t0) * 100) / 100;
    expect(resAllowed.status).toBe(200);

    const t1 = performance.now();
    const resDenied = await call("GET", "/api/v2/crew-pool/crew/pa-crew-1/dashboard", undefined, 83002);
    const deniedMs = Math.round((performance.now() - t1) * 100) / 100;
    expect(resDenied.status).toBe(403);

    console.log("[Part A Dashboard timing]", { allowedMs, deniedMs });
    expect(allowedMs).toBeLessThan(1000);
    expect(deniedMs).toBeLessThan(1000);
  });
});
