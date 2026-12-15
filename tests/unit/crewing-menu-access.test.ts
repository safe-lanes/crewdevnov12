import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

const holder = vi.hoisted(() => ({ rows: [] as { ruid: string }[], where: vi.fn() }));
vi.mock("@server/v2/db", () => ({
  getDb: () => ({
    select: () => ({ from: () => ({ where: (...args: unknown[]) => { holder.where(...args); return Promise.resolve(holder.rows); } }) }),
  }),
}));

import {
  buildCrewingMenuAccessResponse,
  resolveRoleFromTokenClaim,
  type MenuInput,
  type PermissionInput,
} from "@server/v2/admin/services/menuAccessService";

const menu = (id: number, muid: string, name: string, parentMenu: string | null = null, extra: Partial<MenuInput> = {}): MenuInput =>
  ({ id, muid, name, displayName: name, route: `/${muid}`, parentMenu, sortOrder: id, isActive: true, isDeleted: false, ...extra });
const perm = (menuId: string, flags: Partial<PermissionInput> = {}): PermissionInput =>
  ({ menuId, canview: true, cancreate: false, canedit: false, candelete: false, ...flags });

const MENUS: MenuInput[] = [
  menu(1, "home", "Crewing"),
  menu(3, "rec", "Recruitment"),
  menu(2, "pool", "Crew Pool"),
  menu(11, "rec-in", "In Progress", "rec"),
  menu(12, "rec-done", "Recruited", "rec"),
  menu(10, "admin", "Admin"),
  menu(21, "forms", "Forms", "admin"),
  menu(22, "ac", "Access Control", "admin"),
  menu(30, "gone", "Deleted Menu", null, { isDeleted: true }),
  menu(31, "off", "Inactive Menu", null, { isActive: false }),
];

const build = (permissions: PermissionInput[], accessControlManagement = false) =>
  buildCrewingMenuAccessResponse({ ruid: "r-1", menus: MENUS, permissions, accessControlManagement });
const find = (items: any[], name: string): any => {
  for (const i of items) { if (i.menuName === name) return i; const c = find(i.children, name); if (c) return c; }
};

describe("buildCrewingMenuAccessResponse", () => {
  it("returns the Technical-compatible envelope with only the ruid as role", () => {
    const res = build([]);
    expect(res.scope).toBe("crewing");
    expect(res.role).toEqual({ ruid: "r-1" });
    expect(Object.keys(res.modules)).toEqual(["hasAccess", "menus"]);
    expect(Object.keys(res.modules.menus[0])).toEqual([
      "menuId", "menuName", "shortCode", "displayName", "iconName", "route", "moduleId", "isMain", "sortOrder",
      "view", "create", "edit", "delete", "children",
    ]);
  });

  it("builds the tree by parent muid, sorted by sortOrder, excluding inactive/deleted", () => {
    const res = build([]);
    expect(res.modules.menus.map((m) => m.menuName)).toEqual(["Crewing", "Crew Pool", "Recruitment", "Admin"]);
    expect(find(res.modules.menus, "Recruitment").children.map((c: any) => c.menuName)).toEqual(["In Progress", "Recruited"]);
    expect(find(res.modules.menus, "Deleted Menu")).toBeUndefined();
    expect(find(res.modules.menus, "Inactive Menu")).toBeUndefined();
    expect(find(res.modules.menus, "Crewing").isMain).toBe(1);
    expect(find(res.modules.menus, "Recruitment").iconName).toBe("UserPlus");
  });

  it("fails closed with no permission rows", () => {
    const res = build([]);
    expect(res.modules.hasAccess).toBe(false);
    expect(find(res.modules.menus, "In Progress")).toMatchObject({ view: 0, create: 0, edit: 0, delete: 0 });
  });

  it("maps flags and rolls parent view up from children", () => {
    const res = build([perm("rec-in", { cancreate: true, canedit: true }), perm("rec", { canview: false })]);
    expect(find(res.modules.menus, "In Progress")).toMatchObject({ view: 1, create: 1, edit: 1, delete: 0 });
    expect(find(res.modules.menus, "Recruited").view).toBe(0);
    expect(find(res.modules.menus, "Recruitment").view).toBe(1);
    expect(res.modules.hasAccess).toBe(true);
  });

  it("hasAccess is true only when some menu is viewable", () => {
    expect(build([]).modules.hasAccess).toBe(false);
    expect(build([perm("rec-done")]).modules.hasAccess).toBe(true);
    expect(build([perm("pool", { canview: false, cancreate: true })]).modules.hasAccess).toBe(false);
  });

  it("ignores deleted permission rows", () => {
    const res = build([perm("pool", { isDeleted: true })]);
    expect(find(res.modules.menus, "Crew Pool").view).toBe(0);
  });

  it("Access Control and Admin follow the management grant", () => {
    const denied = build([perm("ac")]);
    expect(find(denied.modules.menus, "Access Control").view).toBe(0);
    expect(find(denied.modules.menus, "Admin").view).toBe(0);
    const allowed = build([], true);
    expect(find(allowed.modules.menus, "Access Control").view).toBe(1);
    expect(find(allowed.modules.menus, "Admin").view).toBe(1);
    const child = build([perm("forms")]);
    expect(find(child.modules.menus, "Admin").view).toBe(1);
  });
});

describe("resolveRoleFromTokenClaim", () => {
  beforeEach(() => { holder.rows = []; holder.where.mockClear(); });
  const req = (user: unknown) => ({ user }) as Request;

  it("rejects a missing or blank role claim without querying", async () => {
    expect(await resolveRoleFromTokenClaim(req({ id: 1, roleId: 7 }))).toEqual({ ok: false, reason: "role_claim_missing" });
    expect(await resolveRoleFromTokenClaim(req({ id: 1, role: "   " }))).toEqual({ ok: false, reason: "role_claim_missing" });
    expect(holder.where).not.toHaveBeenCalled();
  });

  it("returns the single matching ruid", async () => {
    holder.rows = [{ ruid: "ruid-vu" }];
    expect(await resolveRoleFromTokenClaim(req({ id: 1, role: " Vessel User ", roleId: 42 }))).toEqual({ ok: true, ruid: "ruid-vu" });
  });

  it("reports no match and ambiguity", async () => {
    expect(await resolveRoleFromTokenClaim(req({ role: "Nobody" }))).toEqual({ ok: false, reason: "role_not_matched" });
    holder.rows = [{ ruid: "a" }, { ruid: "b" }];
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await resolveRoleFromTokenClaim(req({ role: "Dup" }))).toEqual({ ok: false, reason: "role_ambiguous" });
  });
});

describe("accessControlController.getMyMenus", () => {
  it("returns 403 with the reason when the role claim cannot be resolved, ignoring ?roleRuid", async () => {
    const { accessControlController } = await import("@server/v2/admin/controllers/accessControlController");
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    await accessControlController.getMyMenus(
      { user: { id: 1 }, query: { roleRuid: "7a55c5d8-7c83-47eb-b71d-88bb2542ca32" } } as unknown as Request,
      { status, json } as unknown as Response,
    );
    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith({ error: "forbidden", reason: "role_claim_missing" });
  });
});
