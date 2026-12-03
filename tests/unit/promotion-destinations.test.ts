import { describe, it, expect, vi, beforeEach } from "vitest";
import { destinationChangeReason, hasPromotionEvidence, legacyPromotionSource, promotionRankKey } from "../../shared/promotion-destinations";

const mocks = vi.hoisted(() => ({ db: {} as any, hierarchies: [] as any[] }));
vi.mock("../../server/v2/db", () => ({ getDb: () => mocks.db }));
vi.mock("../../server/v2/admin/repositories/promotionHierarchiesRepository", () => ({
  PromotionHierarchiesRepository: class { findAll() { return Promise.resolve(mocks.hierarchies); } },
}));
import { PromotionDestinationsService } from "../../server/v2/promotions/services/promotionDestinationsService";
import { scopedPromotionDb, withPromotionDb } from "../../server/v2/promotions/promotionDbScope";

const ranks = [
  { crUuid: "source-a", rank: "Able Seaman", rankId: "r1" },
  { crUuid: "target-b", rank: "Bosun", rankId: "r2" },
  { crUuid: "target-c", rank: "Pumpman", rankId: "r3" },
  { crUuid: "engine-a", rank: "4th Engineer", rankId: "r4" },
  { crUuid: "engine-b", rank: "3rd Engineer", rankId: "r5" },
  { crUuid: "engine-c", rank: "Electrical Officer", rankId: "r6" },
];
const mapping = (source: string, target: string, priority = "primary") => ({
  destinationUuid: `${source}-${priority}`, sourceRankUuid: source, targetRankUuid: target, priority,
});

describe("Promotion evidence and destination protection", () => {
  it.each([{ cesTestsData: "[null]" }, { trainingNeeds: "[null]" }, { criteriaComments: '{"a2":"legacy comment"}' }])("fails closed for malformed or legacy evidence", review => {
    expect(hasPromotionEvidence(review)).toBe(true);
  });
  it.each(["submitted", "for approval", "approved", "completed"])("locks %s reviews", status => {
    expect(destinationChangeReason({ status })).toMatch(/first submission/);
  });
  it("allows an empty unsubmitted review, but never a pinned review", () => {
    expect(destinationChangeReason({ status: "In Progress" })).toBeNull();
    expect(destinationChangeReason({ status: "draft", formVersionId: 17 })).not.toBeNull();
  });
  it.each([
    { partANotes: "evidence" },
    { criteriaMeetsStatus: '{"a2.1":"yes"}' },
    { criteriaVerifiedStatus: '{"a2.2":"no"}' },
    { cesTestsData: '[{"score":"0"}]' },
    { criteriaComments: '{"a2":[{"text":"keep this"}]}' },
    { criteriaComments: '{"a3":{"tn-uuid":[{"text":"training note"}]}}' },
    { trainingNeeds: '[{"training":"Safety"}]' },
    { approvalData: '[{"approver":"person"}]' },
    { selectedApproversForSubmission: '[{"userUuid":"person"}]' },
    { b2FleetGroups: ["fleet"] },
    { checklistProgressData: '{"sections":[{"assessmentPoints":[{"attachments":[{"id":"file"}]}]}]}' },
    { checklistProgressData: '{"sections":[{"assessmentPoints":[{"verifications":[{"id":"verification"}]}]}]}' },
  ])("locks saved content without clearing it: %j", review => {
    const original = JSON.stringify(review);
    expect(hasPromotionEvidence(review)).toBe(true);
    expect(destinationChangeReason({ status: "draft", ...review })).toMatch(/saved/);
    expect(JSON.stringify(review)).toBe(original);
  });
  it("does not mistake generated criteria labels/thresholds for evidence", () => {
    expect(hasPromotionEvidence({
      criteriaMeetsStatus: "{}", cesTestsData: '[{"description":"CES","minScore":"70"}]',
      checklistProgressData: '{"sections":[{"assessmentPoints":[{"text":"Item","completed":false,"verifications":[],"attachments":[]}]}]}',
    })).toBe(false);
  });
  it.each(["broken-json", "{}", "null"])("fails closed for malformed saved lists: %s", value => {
    expect(hasPromotionEvidence({ cesTestsData: value })).toBe(true);
  });
  it("keeps numbered vessel positions separate from the base promotion rank", () => {
    expect(promotionRankKey("Able Seaman_2")).toBe(promotionRankKey("Able Seaman"));
  });
});

describe("Promotion write tenant isolation", () => {
  it("scopes child repository work to the transaction and restores the normal connection", async () => {
    const tenant = {}, tx = {};
    expect(scopedPromotionDb(tenant)).toBe(tenant);
    await withPromotionDb(tenant, tx, async () => {
      await Promise.resolve();
      expect(scopedPromotionDb(tenant)).toBe(tx);
      expect(() => scopedPromotionDb({})).toThrow(/Tenant changed/);
    });
    expect(scopedPromotionDb(tenant)).toBe(tenant);
  });
  it("keeps concurrent tenant write transactions separate", async () => {
    const a = {}, b = {}, aTx = {}, bTx = {};
    await Promise.all([
      withPromotionDb(a, aTx, async () => { await new Promise(resolve => setTimeout(resolve, 5)); expect(scopedPromotionDb(a)).toBe(aTx); }),
      withPromotionDb(b, bTx, async () => { await Promise.resolve(); expect(scopedPromotionDb(b)).toBe(bTx); }),
    ]);
  });
});

describe("Generic source-specific destination resolution", () => {
  let service: PromotionDestinationsService;
  beforeEach(() => {
    vi.restoreAllMocks();
    mocks.hierarchies = [{ rankPath: ["Able Seaman", "Bosun", "Pumpman"] }];
    service = new PromotionDestinationsService();
    vi.spyOn(service, "catalog").mockResolvedValue(ranks);
    vi.spyOn(service, "rows").mockResolvedValue([]);
    mocks.db = { select: () => ({ from: () => ({ where: async () => [] }) }) };
  });
  it("preserves an unmapped legacy single path", async () => {
    expect((await service.resolve("Able Seaman")).choices).toEqual([
      { rankUuid: "target-b", rank: "Bosun", priority: "primary" },
    ]);
  });
  it("does not convert two alternatives into a consecutive ladder", async () => {
    vi.mocked(service.rows).mockResolvedValue([
      mapping("source-a", "target-b"), mapping("source-a", "target-c", "secondary"),
    ] as any);
    expect((await service.resolve("Able Seaman")).choices.map(c => c.rank)).toEqual(["Bosun", "Pumpman"]);
  });
  it("works for an unrelated engineering source without hardcoding", async () => {
    vi.mocked(service.rows).mockResolvedValue([
      mapping("engine-a", "engine-b"), mapping("engine-a", "engine-c", "secondary"),
    ] as any);
    expect((await service.resolve("4th Engineer_1")).choices.map(c => c.rank)).toEqual(["3rd Engineer", "Electrical Officer"]);
  });
  it("never falls back when an explicit mapping is invalid", async () => {
    vi.mocked(service.rows).mockResolvedValue([mapping("source-a", "missing-target")] as any);
    await expect(service.resolve("Able Seaman")).rejects.toThrow(/unavailable/);
  });
  it("rejects a secondary-only explicit configuration", async () => {
    vi.mocked(service.rows).mockResolvedValue([mapping("source-a", "target-c", "secondary")] as any);
    await expect(service.resolve("Able Seaman")).rejects.toThrow(/unavailable/);
  });
  it("does not select from another source or another tenant's catalog", async () => {
    vi.mocked(service.rows).mockResolvedValue([mapping("other-tenant", "target-c")] as any);
    expect((await service.resolve("Able Seaman")).explicit).toBe(false);
    vi.mocked(service.catalog).mockResolvedValue([]);
    vi.mocked(service.rows).mockResolvedValue([mapping("source-a", "target-b")] as any);
    await expect(service.resolve("Able Seaman", "source-a")).rejects.toThrow(/unavailable/);
  });
  it("ignores inactive legacy hierarchies", async () => {
    mocks.hierarchies[0].isActive = false;
    expect((await service.resolve("Able Seaman")).choices).toEqual([]);
  });
  it("rejects ambiguous company source labels", async () => {
    vi.mocked(service.catalog).mockResolvedValue([...ranks, { ...ranks[0], crUuid: "duplicate" }]);
    await expect(service.resolve("Able Seaman")).rejects.toThrow(/ambiguous/);
  });
  it.each([
    ["source-a", "source-a", null],
    ["source-a", "target-b", "target-b"],
    ["source-a", "target-b", "source-a"],
    ["source-a", "", null],
  ])("rejects invalid source/target combinations", async (source, primary, secondary) => {
    await expect(service.save(source!, primary!, secondary, null)).rejects.toThrow(/distinct/);
  });
  it("rejects unavailable company ranks before writes", async () => {
    mocks.db.transaction = (work: any) => work({ execute: vi.fn() });
    await expect(service.save("source-a", "missing", null, null)).rejects.toThrow(/valid/);
  });
  it("rejects a cycle before writes", async () => {
    mocks.db.transaction = (work: any) => work({ execute: vi.fn() });
    vi.mocked(service.rows).mockResolvedValue([mapping("target-b", "source-a")] as any);
    await expect(service.save("source-a", "target-b", null, null)).rejects.toThrow(/circular/);
  });
  it("rejects a cycle that includes an unmapped legacy step", async () => {
    mocks.db.transaction = (work: any) => work({ execute: vi.fn() });
    await expect(service.save("target-b", "source-a", null, null)).rejects.toThrow(/circular/);
  });
  it("keeps unchanged mapping UUIDs and avoids rewriting them", async () => {
    const tx = { execute: vi.fn(), update: vi.fn(), insert: vi.fn() };
    mocks.db.transaction = (work: any) => work(tx);
    vi.mocked(service.rows).mockResolvedValue([mapping("source-a", "target-b")] as any);
    await service.save("source-a", "target-b", null, "actor");
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.execute).toHaveBeenCalledOnce();
  });
});

describe("Promotion history does not infer branch predecessors", () => {
  const hierarchies = [{ rankPath: ["Able Seaman", "Bosun", "Pumpman"] }];
  it("preserves a unique legacy predecessor", () => {
    expect(legacyPromotionSource("Bosun", hierarchies, new Set())).toBe("Able Seaman");
  });
  it("leaves branch targets unknown without a saved source", () => {
    expect(legacyPromotionSource("Pumpman", hierarchies, new Set(["pumpman"]))).toBeNull();
  });
  it("does not guess when multiple paths name different sources", () => {
    expect(legacyPromotionSource("Bosun", [...hierarchies, { rankPath: ["Other Rank", "Bosun"] }], new Set())).toBeNull();
  });
});
