import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ create: vi.fn(), updateById: vi.fn(), deleteById: vi.fn() }));
vi.mock("../../server/v2/admin/services/promotionHierarchiesService", () => ({ promotionHierarchiesService: mocks }));
import { promotionHierarchiesController as controller } from "../../server/v2/admin/controllers/promotionHierarchiesController";
import { HierarchyConfigurationError } from "../../shared/promotion-hierarchy";
const response = () => {
  const res: any = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res); res.json.mockReturnValue(res); return res;
};
describe("Inline hierarchy request boundaries", () => {
  beforeEach(() => vi.clearAllMocks());
  it("uses the JWT actor for creation and retains the backward-compatible path wire shape", async () => {
    const res = response(); mocks.create.mockResolvedValue({ id: 1 });
    await controller.create({ user: { id: "token-user" }, body: {
      groupName: "Ratings", rankPath: ["AB", "Bosun", "Pumpman"], rankPriorities: { Pumpman: "secondary" },
    } } as any, res);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      auditUserUuid: "token-user", rankPath: '["AB","Bosun","Pumpman"]', rankPriorities: { Pumpman: "secondary" },
    }));
    expect(res.status).toHaveBeenCalledWith(201);
  });
  it("rejects body-supplied audit identities instead of trusting them", async () => {
    const res = response();
    await controller.create({ user: { id: "real-user" }, body: {
      groupName: "Ratings", rankPath: ["AB", "Bosun"], auditUserUuid: "other-user",
    } } as any, res);
    expect(res.status).toHaveBeenCalledWith(400); expect(mocks.create).not.toHaveBeenCalled();
  });
  it.each([{ Pumpman: "unknown" }, ["secondary"], "secondary"])("rejects malformed priorities", rankPriorities => {
    const res = response();
    return controller.create({ body: { groupName: "Ratings", rankPath: ["AB", "Bosun"], rankPriorities } } as any, res)
      .then(() => { expect(res.status).toHaveBeenCalledWith(400); expect(mocks.create).not.toHaveBeenCalled(); });
  });
  it("returns a readable validation error rather than reporting an incompatible save as successful", async () => {
    const res = response(); mocks.updateById.mockRejectedValue(new HierarchyConfigurationError("Existing destinations cannot be represented."));
    await controller.update({ params: { id: "1" }, user: { id: "actor" },
      body: { rankPriorities: { Pumpman: "secondary" } } } as any, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "Existing destinations cannot be represented." });
  });
  it("records the JWT actor on deletion", async () => {
    const res = response(); mocks.deleteById.mockResolvedValue(true);
    await controller.delete({ params: { id: "1" }, user: { id: "actor" } } as any, res);
    expect(mocks.deleteById).toHaveBeenCalledWith(1, "actor");
  });
});
