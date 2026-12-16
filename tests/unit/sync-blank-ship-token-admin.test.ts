import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request } from "express";

const { getDbMock, instanceIdMock, settingsMock, realUsersMock } = vi.hoisted(() => ({
  getDbMock: vi.fn(),
  instanceIdMock: vi.fn(),
  settingsMock: vi.fn(),
  realUsersMock: vi.fn(),
}));

vi.mock("@server/v2/db", () => ({ getDb: getDbMock }));
vi.mock("@server/v2/sync/syncRole", () => ({
  getEffectiveInstanceId: instanceIdMock,
  isShipInstance: (id: string) => id.toUpperCase().startsWith("SHIP-"),
}));
vi.mock("@server/v2/sync/syncRepository", () => ({ getSyncSettings: settingsMock }));
vi.mock("@server/v2/sync/shipBootstrap", () => ({ countRealUsers: realUsersMock }));

import { resolveRequestRole } from "@server/v2/auth/roleResolutionService";
import {
  BLANK_SHIP_ADMIN_ROLES,
  isBlankShipAdminRole,
  resolveBlankShipAdmin,
} from "@server/v2/sync/blankShipAdmin";

type Rows = Array<Record<string, unknown>>;

function queryFor(rows: Rows) {
  const query: any = {
    from: vi.fn(),
    where: vi.fn(),
    limit: vi.fn(),
    then: (resolve: (v: Rows) => unknown, reject?: (r: unknown) => unknown) =>
      Promise.resolve(rows).then(resolve, reject),
  };
  query.from.mockReturnValue(query);
  query.where.mockReturnValue(query);
  query.limit.mockResolvedValue(rows);
  return query;
}

// Each select() call answers with the next result set, in order.
function configureDb(...results: Rows[]) {
  const select = vi.fn();
  for (const rows of results) select.mockReturnValueOnce(queryFor(rows));
  getDbMock.mockReturnValue({ select });
  return select;
}

const VESSEL_ADMIN_ROLE = [{ roleId: "vessel-admin-ruid", roleName: "Vessel Admin", roleType: "Ship" }];

function req(user: Record<string, unknown>): Request {
  return { user, query: {} } as unknown as Request;
}

const sailAdminToken = { id: 9, userType: "Office", role: "Sail Admin", roleId: 4 };

beforeEach(() => {
  vi.clearAllMocks();
  instanceIdMock.mockResolvedValue("SHIP-GASMIA");
  settingsMock.mockResolvedValue({ apiKey: "" });
  realUsersMock.mockResolvedValue(0);
});

describe("blank-ship sign-in from the token role", () => {
  it("lets a Sail Admin token in as Vessel Admin on a blank ship", async () => {
    configureDb([], VESSEL_ADMIN_ROLE);
    await expect(resolveRequestRole(req(sailAdminToken))).resolves.toEqual({
      ok: true,
      role: {
        roleId: "vessel-admin-ruid",
        roleName: "Vessel Admin",
        masterUserId: 9,
        masterUserType: "Office",
        roleType: "Ship",
      },
    });
  });

  it("lets a Vessel Admin token in (case and spaces ignored)", async () => {
    configureDb([], VESSEL_ADMIN_ROLE);
    await expect(
      resolveRequestRole(req({ id: 12, userType: "Ship", role: "  vessel ADMIN " })),
    ).resolves.toMatchObject({ ok: true, role: { roleName: "Vessel Admin", masterUserId: 12 } });
  });

  it("refuses once the ship has an API key", async () => {
    settingsMock.mockResolvedValue({ apiKey: "ship-key" });
    configureDb([], VESSEL_ADMIN_ROLE);
    await expect(resolveRequestRole(req(sailAdminToken))).resolves.toEqual({
      ok: false,
      reason: "user_not_found",
    });
  });

  it("refuses once the ship has real users", async () => {
    realUsersMock.mockResolvedValue(3);
    configureDb([], VESSEL_ADMIN_ROLE);
    await expect(resolveRequestRole(req(sailAdminToken))).resolves.toEqual({
      ok: false,
      reason: "user_not_found",
    });
  });

  it("refuses on the office (instance id is not SHIP-)", async () => {
    instanceIdMock.mockResolvedValue("OFFICE-HQ");
    configureDb([], VESSEL_ADMIN_ROLE);
    await expect(resolveRequestRole(req(sailAdminToken))).resolves.toEqual({
      ok: false,
      reason: "user_not_found",
    });
  });

  it("refuses when the instance id is not configured", async () => {
    instanceIdMock.mockRejectedValue(new Error("not configured"));
    configureDb([], VESSEL_ADMIN_ROLE);
    await expect(resolveRequestRole(req(sailAdminToken))).resolves.toEqual({
      ok: false,
      reason: "user_not_found",
    });
  });

  it.each([undefined, "", "Crew Manager", "Vessel User", "Sail Administrator"])(
    "refuses a token whose role is %j, without touching the ship checks",
    async (role) => {
      configureDb([]);
      await expect(
        resolveRequestRole(req({ id: 9, userType: "Office", role })),
      ).resolves.toEqual({ ok: false, reason: "user_not_found" });
      expect(instanceIdMock).not.toHaveBeenCalled();
    },
  );

  it("fails closed when the Vessel Admin role is missing", async () => {
    configureDb([], []);
    await expect(resolveRequestRole(req(sailAdminToken))).resolves.toEqual({
      ok: false,
      reason: "user_not_found",
    });
  });

  it("fails closed when the Vessel Admin role is ambiguous", async () => {
    configureDb([], [...VESSEL_ADMIN_ROLE, { roleId: "dup", roleName: "Vessel Admin", roleType: "Ship" }]);
    await expect(resolveRequestRole(req(sailAdminToken))).resolves.toEqual({
      ok: false,
      reason: "user_not_found",
    });
  });

  it("fails closed when a ship check throws", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    settingsMock.mockRejectedValue(new Error("db down"));
    configureDb([], VESSEL_ADMIN_ROLE);
    await expect(resolveRequestRole(req(sailAdminToken))).resolves.toEqual({
      ok: false,
      reason: "user_not_found",
    });
    error.mockRestore();
  });

  it("does not change a user who IS in master_users (normal path, no ship checks)", async () => {
    configureDb(
      [{ id: 9, userType: "Office", role: "Forms Manager" }],
      [{ roleId: "fm", roleName: "Forms Manager", roleType: "Office" }],
    );
    await expect(resolveRequestRole(req(sailAdminToken))).resolves.toMatchObject({
      ok: true,
      role: { roleName: "Forms Manager" },
    });
    expect(instanceIdMock).not.toHaveBeenCalled();
  });
});

describe("blankShipAdmin helpers", () => {
  it("lists exactly the allowed token roles", () => {
    expect([...BLANK_SHIP_ADMIN_ROLES]).toEqual(["Sail Admin", "Vessel Admin"]);
    expect(isBlankShipAdminRole("sail admin")).toBe(true);
    expect(isBlankShipAdminRole(null)).toBe(false);
    expect(isBlankShipAdminRole(4)).toBe(false);
  });

  it("returns null without a database for a non-admin role", async () => {
    await expect(resolveBlankShipAdmin("Crew Manager", undefined)).resolves.toBeNull();
  });
});
