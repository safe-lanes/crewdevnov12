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
      if (!db) throw new Error("Missing isolated promotions lookups test tenant");
      return db;
    },
    promoLookupsTestContext: context,
  };
});

const secret = "isolated-promotions-lookups-key";
const schema = `promo_lkp_${randomUUID().replaceAll("-", "")}`;
const control = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
let pool: Pool;
let app: express.Express;
const prior = { secret: process.env.JWT_SECRET, bypass: process.env.AUTH_BYPASS };

const vessel04 = randomUUID();
const vesselOther = randomUUID();
const crewOnboardV04 = randomUUID();
const crewOnboardOther = randomUUID();
const crewOnLeave = randomUUID();

const empV04 = "PROMO-LKP-V04-01";
const empOther = "PROMO-LKP-OTH-02";
const empLeave = "PROMO-LKP-LV-03";

const roleIds = {
  shipPromoOnly: randomUUID(),
  officePromoOnly: randomUUID(),
  noPromoRole: randomUUID(),
};

const menuIds = {
  promotions: randomUUID(),
  promotionsAll: randomUUID(),
  crewDatabase: randomUUID(),
  forms: randomUUID(),
};

const userIds = {
  shipPromoOnly: 930001,
  officePromoOnly: 930002,
  noPromoUser: 930003,
} as const;

const userUuids: Record<keyof typeof userIds, string> = {
  shipPromoOnly: randomUUID(),
  officePromoOnly: randomUUID(),
  noPromoUser: randomUUID(),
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
              ? "2026-01-01"
              : "test";
    }
  }
  const keys = Object.keys(data);
  await pool.query(
    `INSERT INTO ${ident(table)}(${keys.map(ident).join(",")}) VALUES(${keys.map((_, i) => `$${i + 1}`).join(",")})`,
    Object.values(data),
  );
}

function tokenFor(who: keyof typeof userIds, userType: "Office" | "Ship" = "Office", vessels: string[] = []) {
  return jwt.sign({ id: userIds[who], userType, domain: "promo-lkp", vessels }, secret, { expiresIn: "1h" });
}

describe("Promotions-owned lookup endpoints (per-screen rule & minimal fields)", () => {
  beforeAll(async () => {
    process.env.JWT_SECRET = secret;
    process.env.AUTH_BYPASS = "false";
    await control.query(`CREATE SCHEMA ${ident(schema)}`);
    pool = new Pool({
      connectionString: process.env.TEST_DATABASE_URL,
      options: `-c search_path=${schema}`,
    });

    const tables = [
      "adm_rolemaster_ac",
      "adm_menumaster_ac",
      "adm_roleaccess_ac",
      "master_users",
      "master_vessels",
      "master_nationalities",
      "master_vessel_types",
      "crew_members_v2",
      "crew_assignments",
      "crew_sea_service",
      "crew_licenses",
      "crew_documents",
      "crew_visas",
      "crew_training_courses",
      "crew_pre_joining_medicals",
      "crew_personal_details",
      "vessel_planning_v2",
      "adm_forms_v2",
      "adm_rank_groups_v2",
      "adm_form_versions_v2",
      "adm_promotion_hierarchies_v2",
      "adm_company_trainings_v2",
      "adm_vessel_revisions_v2",
      "adm_vessel_revision_ranks_v2",
      "adm_available_ranks_v2",
      "adm_company_ranks_v2",
      "promotion_reviews_v2",
      "promo_checklist_progress_v2",
      "promo_checklist_attachments_v2",
    ];
    for (const table of tables) {
      const exists = await control.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1`,
        [table],
      );
      if (exists.rows.length > 0) {
        await pool.query(`CREATE TABLE ${ident(table)} (LIKE public.${ident(table)} INCLUDING DEFAULTS)`);
      }
    }
    await bootstrapMissingTestTables(pool, schema);

    const migSql = fs.readFileSync(
      path.resolve("migrations/0297_adm_promotion_section_overrides.sql"),
      "utf8",
    );
    await pool.query(migSql);

    // Roles
    await insert("adm_rolemaster_ac", {
      ruid: roleIds.shipPromoOnly,
      assigned_role: "Vessel Promo Only",
      roletype: "Ship",
      is_active: true,
      is_deleted: false,
    });
    await insert("adm_rolemaster_ac", {
      ruid: roleIds.officePromoOnly,
      assigned_role: "Office Promo Only",
      roletype: "Office",
      is_active: true,
      is_deleted: false,
    });
    await insert("adm_rolemaster_ac", {
      ruid: roleIds.noPromoRole,
      assigned_role: "No Promo Role",
      roletype: "Office",
      is_active: true,
      is_deleted: false,
    });

    // Menus
    await insert("adm_menumaster_ac", {
      muid: menuIds.promotions,
      name: "Promotions",
      route: "/promotions",
      is_active: true,
      is_deleted: false,
    });
    await insert("adm_menumaster_ac", {
      muid: menuIds.promotionsAll,
      name: "Promotions All",
      route: "/promotions/all",
      parent_menu: menuIds.promotions,
      is_active: true,
      is_deleted: false,
    });
    await insert("adm_menumaster_ac", {
      muid: menuIds.crewDatabase,
      name: "Crew Database",
      route: "/crew-pool",
      is_active: true,
      is_deleted: false,
    });
    await insert("adm_menumaster_ac", {
      muid: menuIds.forms,
      name: "Forms",
      route: "/admin/forms",
      is_active: true,
      is_deleted: false,
    });

    // Grants: shipPromoOnly & officePromoOnly get ONLY Promotions View + Promotions All View/Edit (NO Crew Database, NO Forms!)
    for (const roleId of [roleIds.shipPromoOnly, roleIds.officePromoOnly]) {
      await insert("adm_roleaccess_ac", {
        role_id: roleId,
        menu_id: menuIds.promotions,
        canview: true,
        cancreate: false,
        canedit: false,
        candelete: false,
        is_deleted: false,
      });
      await insert("adm_roleaccess_ac", {
        role_id: roleId,
        menu_id: menuIds.promotionsAll,
        canview: true,
        cancreate: false,
        canedit: true,
        candelete: false,
        is_deleted: false,
      });
    }

    // Vessels
    await insert("master_vessels", {
      id: 9301,
      vessel_uuid: vessel04,
      vessel: "vessel 04",
      is_active: true,
      is_deleted: false,
    });
    await insert("master_vessels", {
      id: 9302,
      vessel_uuid: vesselOther,
      vessel: "vessel 99",
      is_active: true,
      is_deleted: false,
    });

    // Users
    await insert("master_users", {
      id: userIds.shipPromoOnly,
      user_uuid: userUuids.shipPromoOnly,
      email: "vessel1@test.local",
      role: "Vessel Promo Only",
      user_type: "Ship",
      fullname: "Vessel User 1",
      display_name: "Vessel User 1",
      vessel_ids: "9301",
    });
    await insert("master_users", {
      id: userIds.officePromoOnly,
      user_uuid: userUuids.officePromoOnly,
      email: "officepromo@test.local",
      role: "Office Promo Only",
      user_type: "Office",
      fullname: "Office Promo User",
      display_name: "Office Promo User",
    });
    await insert("master_users", {
      id: userIds.noPromoUser,
      user_uuid: userUuids.noPromoUser,
      email: "nopromo@test.local",
      role: "No Promo Role",
      user_type: "Office",
      fullname: "No Promo User",
      display_name: "No Promo User",
    });

    // Crew: 1 onboard vessel 04, 1 onboard vessel 99, 1 on leave
    await insert("crew_members_v2", {
      crew_uuid: crewOnboardV04,
      emp_no: empV04,
      employee_id: empV04,
      first_name: "Asha",
      family_name: "Nair",
      dob: "1990-05-15",
      present_rank: "Chief Officer",
      status: "On Board",
      is_active: true,
      is_deleted: false,
    });
    await insert("crew_assignments", {
      assign_uuid: randomUUID(),
      crew_uuid: crewOnboardV04,
      vessel_uuid: vessel04,
      assignment_type: "OnBoard",
      is_current: true,
      sign_on_date: "2026-01-10",
      sign_off_date: null,
      is_deleted: false,
    });

    await insert("crew_members_v2", {
      crew_uuid: crewOnboardOther,
      emp_no: empOther,
      employee_id: empOther,
      first_name: "Vikram",
      family_name: "Rao",
      dob: "1988-02-20",
      present_rank: "2nd Officer",
      status: "On Board",
      is_active: true,
      is_deleted: false,
    });
    await insert("crew_assignments", {
      assign_uuid: randomUUID(),
      crew_uuid: crewOnboardOther,
      vessel_uuid: vesselOther,
      assignment_type: "OnBoard",
      is_current: true,
      sign_on_date: "2026-01-15",
      sign_off_date: null,
      is_deleted: false,
    });

    await insert("crew_members_v2", {
      crew_uuid: crewOnLeave,
      emp_no: empLeave,
      employee_id: empLeave,
      first_name: "Priya",
      family_name: "Menon",
      dob: "1992-09-01",
      present_rank: "3rd Officer",
      status: "On Leave",
      is_active: true,
      is_deleted: false,
    });

    // Promotion Review Form + active rank group
    const formUuid = randomUUID();
    await insert("adm_forms_v2", {
      id: 701,
      form_uuid: formUuid,
      name: "Promotion Review Form",
      version_no: "1",
      is_deleted: false,
    });
    await insert("adm_rank_groups_v2", {
      id: 801,
      rg_uuid: randomUUID(),
      form_id: 701,
      name: "Senior Deck",
      ranks: JSON.stringify(["Master", "Chief Officer"]),
      configuration: JSON.stringify({
        promotionA2: {
          ageMin: 25,
          ageMax: 55,
          minChecklistVerifications: 2,
          minChecklistCompletionPercent: 80,
        },
      }),
      archived_at: null,
      is_deleted: false,
    });

    // Hierarchy & training
    await insert("adm_promotion_hierarchies_v2", {
      id: 901,
      ph_uuid: randomUUID(),
      group_name: "Deck",
      rank_path: JSON.stringify(["3rd Officer", "2nd Officer", "Chief Officer", "Master"]),
      is_active: true,
      is_deleted: false,
    });
    await insert("adm_company_trainings_v2", {
      id: 951,
      ct_uuid: randomUUID(),
      training_label: "Bridge Team Management",
      is_deleted: false,
    });

    const { promoLookupsTestContext } = (await import("@server/v2/db")) as any;
    const { authMiddleware } = await import("@server/middleware/authMiddleware");
    const promotionsRoutes = (await import("@server/v2/promotions/routes")).default;
    const crewPoolRoutes = (await import("@server/v2/crew-pool/routes")).default;
    const adminRoutes = (await import("@server/v2/admin/routes")).default;
    const db = drizzle(pool);

    app = express();
    app.use(express.json());
    app.use((_req, _res, next) => promoLookupsTestContext.run(db, next));
    app.use(authMiddleware);
    app.use("/api/v2/promotions", promotionsRoutes);
    app.use("/api/v2/crew-pool", crewPoolRoutes);
    app.use("/api/v2/admin", adminRoutes);
  });

  afterAll(async () => {
    process.env.JWT_SECRET = prior.secret;
    process.env.AUTH_BYPASS = prior.bypass;
    if (pool) await pool.end();
    await control.query(`DROP SCHEMA IF EXISTS ${ident(schema)} CASCADE`);
    await control.end();
  });

  it("vessel user with Promotions View only sees only vessel 04 onboard crew, with server-calculated age and no dob, and zero 403s on Promotions endpoints", async () => {
    const tok = tokenFor("shipPromoOnly", "Ship", [vessel04]);

    const candRes = await request(app)
      .get("/api/v2/promotions/candidates")
      .set("Authorization", `Bearer ${tok}`);
    expect(candRes.status).toBe(200);
    expect(Array.isArray(candRes.body)).toBe(true);
    expect(candRes.body.map((c: any) => c.empNo)).toEqual([empV04]);

    const row = candRes.body[0];
    expect(typeof row.age).toBe("number");
    expect(row.age).toBeGreaterThanOrEqual(30);
    expect("dob" in row).toBe(false);
    expect("dateOfBirth" in row).toBe(false);
    expect(Object.keys(row).sort()).toEqual([
      "age",
      "crewUuid",
      "empNo",
      "employeeId",
      "familyName",
      "firstName",
      "middleName",
      "nationalityName",
      "presentRank",
      "seaServiceVesselTypes",
      "status",
      "vesselName",
      "vesselUuid",
    ]);

    const cfgRes = await request(app)
      .get("/api/v2/promotions/rank-group-config")
      .set("Authorization", `Bearer ${tok}`);
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.configuredRanks).toEqual(expect.arrayContaining(["Master", "Chief Officer"]));
    expect(cfgRes.body.ageRequirementsByRank["Master"]).toEqual({ ageMin: 25, ageMax: 55 });
    expect(cfgRes.body.checklistConfigByRank["Master"]).toEqual({
      minChecklistVerifications: 2,
      minChecklistCompletionPercent: 80,
    });

    const hierRes = await request(app)
      .get("/api/v2/promotions/hierarchies")
      .set("Authorization", `Bearer ${tok}`);
    expect(hierRes.status).toBe(200);

    const trainRes = await request(app)
      .get("/api/v2/promotions/company-trainings")
      .set("Authorization", `Bearer ${tok}`);
    expect(trainRes.status).toBe(200);
    expect(trainRes.body).toEqual([{ id: 951, trainingLabel: "Bridge Team Management" }]);

    const ownRanksRes = await request(app)
      .get(`/api/v2/promotions/vessel-ranks/${vessel04}`)
      .set("Authorization", `Bearer ${tok}`);
    expect(ownRanksRes.status).toBe(200);

    const otherRanksRes = await request(app)
      .get(`/api/v2/promotions/vessel-ranks/${vesselOther}`)
      .set("Authorization", `Bearer ${tok}`);
    expect(otherRanksRes.status).toBe(403);
  });

  it("vessel user can open candidate context for own onboard crew (dob gated on A1 View) and is 403 for other-vessel crew", async () => {
    const tok = tokenFor("shipPromoOnly", "Ship", [vessel04]);

    // With A1 View allowed (default): dob is returned
    const ctxOwn = await request(app)
      .get(`/api/v2/promotions/candidates/${empV04}/context`)
      .set("Authorization", `Bearer ${tok}`);
    expect(ctxOwn.status).toBe(200);
    expect(ctxOwn.body.empNo).toBe(empV04);
    expect(ctxOwn.body.dob).toBe("1990-05-15");
    expect(typeof ctxOwn.body.age).toBe("number");

    // Deny A1 View -> dob must be omitted, age still returned
    await pool.query(
      `INSERT INTO adm_promotion_section_overrides(role_id, resource_key, action, updated_by_uuid)
       VALUES($1, 'promotion.part_a1', 'view', $2)`,
      [roleIds.shipPromoOnly, userUuids.officePromoOnly],
    );
    try {
      const ctxNoA1 = await request(app)
        .get(`/api/v2/promotions/candidates/${empV04}/context`)
        .set("Authorization", `Bearer ${tok}`);
      expect(ctxNoA1.status).toBe(200);
      expect("dob" in ctxNoA1.body).toBe(false);
      expect(typeof ctxNoA1.body.age).toBe("number");
    } finally {
      await pool.query(
        `DELETE FROM adm_promotion_section_overrides WHERE role_id=$1 AND resource_key='promotion.part_a1'`,
        [roleIds.shipPromoOnly],
      );
    }

    // Other-vessel crew -> 403
    const ctxOther = await request(app)
      .get(`/api/v2/promotions/candidates/${empOther}/context`)
      .set("Authorization", `Bearer ${tok}`);
    expect(ctxOther.status).toBe(403);
  });

  it("does NOT open Crew Database or Admin Forms endpoints to a Promotions-only role", async () => {
    const tok = tokenFor("shipPromoOnly", "Ship", [vessel04]);
    const enriched = await request(app)
      .get("/api/v2/crew-pool/crew/enriched")
      .set("Authorization", `Bearer ${tok}`);
    expect(enriched.status).toBe(403);

    const forms = await request(app)
      .get("/api/v2/admin/forms")
      .set("Authorization", `Bearer ${tok}`);
    expect(forms.status).toBe(403);

    const rankGroups = await request(app)
      .get("/api/v2/admin/rank-groups")
      .set("Authorization", `Bearer ${tok}`);
    expect(rankGroups.status).toBe(403);
  });

  it("office user with Promotions View only sees the entire fleet with minimal fields and no dob", async () => {
    const tok = tokenFor("officePromoOnly", "Office");
    const candRes = await request(app)
      .get("/api/v2/promotions/candidates")
      .set("Authorization", `Bearer ${tok}`);
    expect(candRes.status).toBe(200);
    expect(candRes.body.map((c: any) => c.empNo).sort()).toEqual([empLeave, empOther, empV04].sort());
    for (const row of candRes.body) {
      expect("dob" in row).toBe(false);
      expect("dateOfBirth" in row).toBe(false);
      expect(typeof row.age).toBe("number");
    }
  });

  it("role without Promotions View receives 403 on all Promotions lookup endpoints", async () => {
    const tok = tokenFor("noPromoUser", "Office");
    for (const url of [
      "/api/v2/promotions/candidates",
      `/api/v2/promotions/candidates/${empV04}/context`,
      "/api/v2/promotions/rank-group-config",
      "/api/v2/promotions/hierarchies",
      "/api/v2/promotions/company-trainings",
      `/api/v2/promotions/vessel-ranks/${vessel04}`,
    ]) {
      const res = await request(app).get(url).set("Authorization", `Bearer ${tok}`);
      expect(res.status, `Expected 403 on ${url}`).toBe(403);
    }
  });
});
