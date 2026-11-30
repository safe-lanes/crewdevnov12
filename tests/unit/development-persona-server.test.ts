// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";

const fixtures = vi.hoisted(() => ({
  rows: [] as unknown[][],
  vessels: vi.fn(async () => ["assigned-vessel-uuid"]),
  read: vi.fn(),
}));
vi.mock("../../server/v2/db", () => ({
  getDb: () => ({
    select: (fields?: Record<string, unknown>) => {
      const query = {
        from: () => query,
        where: () => query,
        limit: () => query,
        then: (resolve: (rows: unknown[]) => unknown) => {
          fixtures.read();
          const rows = fixtures.rows.shift() ?? [];
          return Promise.resolve(fields?.roleId ? rows.map((r: any) => ({
            roleId: r.ruid, roleName: r.assignedRole, roleType: r.roletype,
          })) : rows).then(resolve);
        },
      };
      return query;
    },
  }),
}));
vi.mock("../../server/v2/masters/repositories/mastersRepository", () => ({
  MastersRepository: class { findVesselUuidsByUserId = fixtures.vessels; },
}));
vi.mock("../../server/utils/tenantConnectionManager", () => ({
  tenantConnectionManager: { isMultiTenantEnabled: false },
}));
const person = {
  id: 91, userUuid: "verified-master-uuid", fullname: "Verified Person",
  firstname: "Verified", lastname: "Person", designation: "Crew Manager",
  role: "Crewing Manager", userType: "Office",
};
const role = { ruid: "verified-role-uuid", assignedRole: "Crewing Manager", roletype: "Office", isActive: true, isDeleted: false };
const signedKey = "synthetic-test-signing-key-not-a-real-credential";
function unsigned(payload: object) {
  return `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.devsig`;
}
function environment(mode = "development", flag = "true", secret = "") {
  vi.stubEnv("NODE_ENV", mode); vi.stubEnv("AUTH_BYPASS", flag); vi.stubEnv("JWT_SECRET", secret);
}
async function application() {
  const { authMiddleware } = await import("../../server/middleware/authMiddleware");
  const { developmentPersonas } = await import("../../server/development/personas");
  const app = express();
  app.use(authMiddleware);
  app.get("/api/dev/personas", developmentPersonas);
  app.get("/api/v2/protected-persona-probe", (req, res) => res.json(req.user));
  return app;
}
beforeEach(() => {
  vi.resetModules(); fixtures.rows = []; fixtures.read.mockClear(); fixtures.vessels.mockClear();
  environment();
});
afterEach(() => vi.unstubAllEnvs());

describe("Development personas use only the existing bypass decision", () => {
  it("lists authoritative UUID, name, designation and active role without contact data", async () => {
    fixtures.rows = [[person], [], [person], [role]];
    const res = await request(await application()).get("/api/dev/personas");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toEqual([{
      masterUserId: 91, userUuid: person.userUuid, name: person.fullname,
      firstname: person.firstname, lastname: person.lastname, designation: person.designation,
      role: role.assignedRole, roleId: role.ruid, userType: person.userType,
      myVessels: [],
    }]);
  });
  it("does not offer missing UUIDs or inactive/deleted/unresolved roles as verified people", async () => {
    fixtures.rows = [[person, { ...person, userUuid: null }, { ...person, role: "Missing" }],
      [], [person], [], [{ ...person, role: "Missing" }], []];
    const res = await request(await application()).get("/api/dev/personas");
    expect(res.body).toEqual([]);
  });
  it("lists only the selected Ship user's master-assigned vessels", async () => {
    fixtures.vessels.mockResolvedValueOnce(["assigned-vessel"]);
    fixtures.rows = [[{ ...person, userType: "Ship", vesselIds: "7" }], [
      { id: 7, vesselUuid: "assigned-vessel", vessel: "Assigned vessel", imoNumber: "123" },
      { id: 8, vesselUuid: "other-vessel", vessel: "Other vessel", imoNumber: "456" },
    ], [{ ...person, userType: "Ship" }], [role]];
    const res = await request(await application()).get("/api/dev/personas");
    expect(res.body[0].myVessels).toEqual([{ vesselId: "assigned-vessel", vessel: "Assigned vessel", imoNumber: "123" }]);
    expect(fixtures.vessels).toHaveBeenCalledWith(91);
  });
  it("resolves every switched request from master data, ignoring spoofed role, UUID and designation", async () => {
    fixtures.rows = [[person], [person], [role]];
    const res = await request(await application()).get("/api/v2/protected-persona-probe")
      .set("Authorization", `Bearer ${unsigned({ devPersona: true, id: 91, role: "Sail Admin", roleId: "fake", userUuid: "fake", designation: "fake", userType: "Ship" })}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: 91, userUuid: person.userUuid, name: person.fullname, designation: person.designation,
      role: role.assignedRole, roleId: role.ruid, userType: "Office",
    });
  });
  it("uses the selected vessel user's authoritative vessel scope", async () => {
    fixtures.rows = [[{ ...person, userType: "Ship" }], [{ ...person, userType: "Ship" }], [role]];
    const res = await request(await application()).get("/api/v2/protected-persona-probe")
      .set("Authorization", `Bearer ${unsigned({ devPersona: true, id: 91, vessels: ["forged-vessel"] })}`);
    expect(res.status).toBe(200);
    expect(fixtures.vessels).toHaveBeenCalledWith(91);
    expect(res.body.vessels).toEqual(["assigned-vessel-uuid"]);
  });
  it.each([0, -1, "91", 1.5, null])("rejects malformed selected ID %s without a database read", async id => {
    const res = await request(await application()).get("/api/v2/protected-persona-probe")
      .set("Authorization", `Bearer ${unsigned({ devPersona: true, id })}`);
    expect(res.status).toBe(401); expect(fixtures.read).not.toHaveBeenCalled();
  });
  it("rejects a selected user removed since the menu was opened", async () => {
    fixtures.rows = [[]];
    const res = await request(await application()).get("/api/v2/protected-persona-probe")
      .set("Authorization", `Bearer ${unsigned({ devPersona: true, id: 91 })}`);
    expect(res.status).toBe(401);
  });
  it.each(["production", "test", "staging", "development"])(
    "%s with real authentication rejects both switched and unsigned identities", async mode => {
      environment(mode, "false", signedKey);
      const app = await application();
      for (const token of [
        unsigned({ devPersona: true, id: 91 }),
        unsigned({ id: 91 }),
        jwt.sign({ devPersona: true, id: 91 }, signedKey),
      ]) {
        const res = await request(app).get("/api/v2/protected-persona-probe").set("Authorization", `Bearer ${token}`);
        expect(res.status).toBe(401);
      }
      expect((await request(app).get("/api/v2/protected-persona-probe")).status).toBe(401);
      expect(fixtures.read).not.toHaveBeenCalled();
  });
  it("production accepts a real signed identity but hides the development listing", async () => {
    environment("production", "false", signedKey);
    const app = await application(), token = jwt.sign({ id: 91, name: "Parent Signed User" }, signedKey);
    expect((await request(app).get("/api/v2/protected-persona-probe").set("Authorization", `Bearer ${token}`)).body.name).toBe("Parent Signed User");
    expect((await request(app).get("/api/dev/personas").set("Authorization", `Bearer ${token}`)).status).toBe(404);
    expect(fixtures.read).not.toHaveBeenCalled();
  });
  it("even development AUTH_BYPASS=true with a signing secret refuses switched identity", async () => {
    environment("development", "true", signedKey);
    const res = await request(await application()).get("/api/v2/protected-persona-probe")
      .set("Authorization", `Bearer ${unsigned({ devPersona: true, id: 91 })}`);
    expect(res.status).toBe(401); expect(fixtures.read).not.toHaveBeenCalled();
  });
});
