import { beforeEach, describe, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({ role: { ok: true, role: { roleId: "role" } } as any, grants: [] as any[], menus: [] as any[] }));
vi.mock("../../server/v2/auth/roleResolutionService", () => ({ resolveRequestRole: async () => fake.role }));
vi.mock("../../server/v2/db", () => ({ getDb: () => ({
  select: (fields: any) => ({ from: () => ({ where: async () => fields.menuId ? fake.menus : fake.grants }) }),
}) }));
import { requirePermission } from "../../server/middleware/requirePermission";
describe("Additional move Rank Admin authorization", () => {
  beforeEach(() => {
    fake.role = { ok: true, role: { roleId: "role" } }; fake.menus = [{ menuId: "rank-admin" }]; fake.grants = [];
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  it.each(["create", "delete"] as const)("requires explicit %s permission", async action => {
    const handler = requirePermission("Rank Admin", action);
    const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn() }; const next = vi.fn();
    await handler({} as any, res, next);
    expect(res.status).toHaveBeenCalledWith(403); expect(next).not.toHaveBeenCalled();
    fake.grants = [{ cancreate: action === "create", candelete: action === "delete" }];
    await handler({} as any, res, next);
    expect(next).toHaveBeenCalledOnce();
    expect(handler.permissionRequirement).toEqual({ menuName: "Rank Admin", action });
  });
  it("fails closed when the role cannot be resolved", async () => {
    fake.role = { ok: false, reason: "missing identity" };
    const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn() }; const next = vi.fn();
    await requirePermission("Rank Admin", "create")({} as any, res, next);
    expect(res.status).toHaveBeenCalledWith(403); expect(next).not.toHaveBeenCalled();
  });
});
