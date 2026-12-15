/**
 * Merge regression (crew_main -> crew_sahil): crew_main's destination identity guard needs
 * `expectedPromotionToRank` on every content save, while crew_sahil's controller merges the
 * payload through section enforcement, which only keeps writable fields. The controller must
 * carry the guard field past enforcement, or every Part A / checklist save is refused.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const service = vi.hoisted(() => ({
  getReviewByUuid: vi.fn(),
  updateReview: vi.fn(),
  withChecklistLock: vi.fn(async (_uuid: string, fn: () => Promise<unknown>) => fn()),
}));

vi.mock("../../server/v2/db", () => ({ getDb: () => ({}) }));
vi.mock("../../server/v2/db.js", () => ({ getDb: () => ({}) }));
vi.mock("../../server/v2/auth/roleResolutionService", () => ({ resolveRequestRole: vi.fn() }));
vi.mock("../../server/v2/company-forms/trustedPrincipalService", () => ({ resolveTrustedVesselScope: vi.fn() }));
vi.mock("../../server/v2/shared/serveAttachmentHelper.js", () => ({ serveAttachmentFromFilePath: vi.fn() }));
vi.mock("../../server/v2/promotions/verifierContextService", () => ({ resolveVerifierContext: vi.fn(async () => null) }));
vi.mock("../../server/v2/promotions/services/promotionLookupsService", () => ({ promotionLookupsService: {} }));
vi.mock("../../server/v2/promotions/services/promotionDestinationsService", () => ({
  DestinationError: class DestinationError extends Error {},
}));
vi.mock("../../server/v2/promotions/services/promotionReviewsService", () => ({
  // The real schema declares expectedPromotionToRank and expectedChecklistVersion as optional strings.
  promotionReviewWritableSchema: z.object({
    promotionToRank: z.string().optional(),
    expectedPromotionToRank: z.string().optional(),
    expectedChecklistVersion: z.string().optional(),
    partANotes: z.string().nullable().optional(),
    auditUserUuid: z.string().optional(),
  }),
  PromotionGuardError: class PromotionGuardError extends Error {},
  PromotionConflictError: class PromotionConflictError extends Error {},
  PromotionReviewsService: class { constructor() { return service; } },
}));
vi.mock("../../server/v2/promotions/services", () => ({
  PromotionReviewsService: class { constructor() { return service; } },
}));

import { PromotionReviewsController } from "../../server/v2/promotions/controllers/promotionReviewsController";

const rights = (on: boolean) => ({ view: on, create: on, edit: on, delete: on });
function actor(overrides: Record<string, unknown> = {}) {
  return {
    ok: true, masterUserId: 1, roleId: "r", roleName: "Office", roleType: "Office",
    isShipUser: false, isOfficeUser: true, actorUuid: "actor-1", actorLogin: "office",
    promotionsView: true, dashboardView: true, allCreate: true, allEdit: true, allDelete: true,
    canBackfill: false, vesselScope: [],
    sections: { A1: rights(true), A2: rights(true), A3: rights(true), A4: rights(true), B: rights(true), C: rights(true) },
    checklist: { checklist: rights(true), completed: rights(true), comments: rights(true), verify: rights(true) },
    ...overrides,
  };
}
function response() {
  const res: any = { statusCode: 200, body: undefined };
  res.status = vi.fn((code: number) => { res.statusCode = code; return res; });
  res.json = vi.fn((body: unknown) => { res.body = body; return res; });
  return res;
}
const existing = { reviewUuid: "rev-1", crewMemberId: "crew-1", promotionToRank: "Chief Officer", partANotes: "old", status: "draft" };

describe("promotion PATCH keeps crew_main's destination guard behind crew_sahil's section enforcement", () => {
  beforeEach(() => {
    service.getReviewByUuid.mockReset().mockResolvedValue(existing);
    service.updateReview.mockReset().mockImplementation(async (_uuid: string, payload: any) => ({ ...existing, ...payload }));
  });

  it("passes expectedPromotionToRank to the service together with the permitted section change", async () => {
    const res = response();
    await new PromotionReviewsController().updateReview({
      params: { reviewUuid: "rev-1" },
      body: { partANotes: "new", expectedPromotionToRank: "Chief Officer", auditUserUuid: "spoofed" },
      promotionsPermissions: actor(),
    } as any, res);

    expect(res.statusCode).toBe(200);
    expect(service.updateReview).toHaveBeenCalledOnce();
    const payload = service.updateReview.mock.calls[0][1];
    expect(payload).toMatchObject({ partANotes: "new", expectedPromotionToRank: "Chief Officer", auditUserUuid: "actor-1" });
  });

  it("still applies section enforcement: a denied section is refused before the service is called", async () => {
    const res = response();
    const denied = actor({ sections: { ...actor().sections, A4: rights(false), A2: rights(false), A3: rights(false), A1: rights(false) } });
    await new PromotionReviewsController().updateReview({
      params: { reviewUuid: "rev-1" },
      body: { partANotes: "new", expectedPromotionToRank: "Chief Officer" },
      promotionsPermissions: denied,
    } as any, res);
    expect(res.statusCode).toBe(403);
    expect(service.updateReview).not.toHaveBeenCalled();
  });

  it("does not invent a guard value when the client sent none", async () => {
    const res = response();
    await new PromotionReviewsController().updateReview({
      params: { reviewUuid: "rev-1" },
      body: { partANotes: "new" },
      promotionsPermissions: actor(),
    } as any, res);
    expect(service.updateReview.mock.calls[0][1]).not.toHaveProperty("expectedPromotionToRank");
  });

  it("requires Promotions All edit to change the destination of an existing review", async () => {
    const res = response();
    await new PromotionReviewsController().updateReview({
      params: { reviewUuid: "rev-1" },
      body: { promotionToRank: "Master", expectedPromotionToRank: "Chief Officer" },
      promotionsPermissions: actor({ allEdit: false }),
    } as any, res);
    expect(res.statusCode).toBe(403);
    expect(service.updateReview).not.toHaveBeenCalled();
  });
});
