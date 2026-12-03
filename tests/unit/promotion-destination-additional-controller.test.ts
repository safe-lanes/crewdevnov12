import { beforeEach, describe, expect, it, vi } from "vitest";
const service = vi.hoisted(() => ({ create: vi.fn(), remove: vi.fn(), configurations: vi.fn() }));
vi.mock("../../server/v2/promotions/services/promotionAdditionalMovesService", () => ({ promotionAdditionalMovesService: service }));
vi.mock("../../server/v2/promotions/services/promotionDestinationsService", () => ({ DestinationError: class extends Error {} }));
import { promotionAdditionalMovesController as controller } from "../../server/v2/admin/controllers/promotionAdditionalMovesController";
import { DestinationError } from "../../server/v2/promotions/services/promotionDestinationsService";
const source = "11111111-1111-4111-8111-111111111111", target = "22222222-2222-4222-8222-222222222222";
const response = () => {
  const res: any = { status: vi.fn(), json: vi.fn() }; res.status.mockReturnValue(res); res.json.mockReturnValue(res); return res;
};
describe("Additional move API request boundaries", () => {
  beforeEach(() => vi.resetAllMocks());
  it("uses the authenticated actor and accepts only two directional UUIDs", async () => {
    service.create.mockResolvedValue({ moveUuid: target }); const res = response();
    await controller.create({ user: { id: 99 }, body: { sourceRankUuid: source, targetRankUuid: target } } as any, res);
    expect(service.create).toHaveBeenCalledWith(source, target, "99");
    expect(res.status).toHaveBeenCalledWith(201);
  });
  it.each([
    { sourceRankUuid: source, targetRankUuid: target, auditUserUuid: "spoof" },
    { sourceRankUuid: "invalid", targetRankUuid: target },
    { sourceRankUuid: source }, {}, { sourceRankUuid: source, targetRankUuid: target, reverse: true },
  ])("rejects forged audit, invalid or unsupported payloads", async body => {
    const res = response(); await controller.create({ body } as any, res);
    expect(res.status).toHaveBeenCalledWith(400); expect(service.create).not.toHaveBeenCalled();
  });
  it("returns a clear validation failure, not success", async () => {
    service.create.mockRejectedValue(new DestinationError("Ranks must be different")); const res = response();
    await controller.create({ body: { sourceRankUuid: source, targetRankUuid: target } } as any, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });
  it("reports duplicate/concurrent constraint conflicts safely", async () => {
    service.create.mockRejectedValue({ cause: { code: "23505" } }); const res = response();
    await controller.create({ body: { sourceRankUuid: source, targetRankUuid: target } } as any, res);
    expect(res.status).toHaveBeenCalledWith(409);
  });
  it("soft removes using the authenticated actor", async () => {
    service.remove.mockResolvedValue(true); const res = response();
    await controller.remove({ user: { id: 99 }, params: { moveUuid: target } } as any, res);
    expect(service.remove).toHaveBeenCalledWith(target, "99"); expect(res.json).toHaveBeenCalledWith({ success: true });
  });
  it("returns not-found rather than claiming a removal succeeded", async () => {
    service.remove.mockResolvedValue(false); const res = response();
    await controller.remove({ params: { moveUuid: target } } as any, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });
  it("rejects an invalid delete identity before service access", async () => {
    const res = response(); await controller.remove({ params: { moveUuid: "../x" } } as any, res);
    expect(res.status).toHaveBeenCalledWith(400); expect(service.remove).not.toHaveBeenCalled();
  });
});
