import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const state = vi.hoisted(() => ({
  reviews: new Map<string, any>(), crews: [] as any[], plans: [] as any[], ledgers: new Map<string, any>(),
  locks: new Map<string, Promise<void>>(), heldPositions: new Set<string>(), events: [] as string[],
  target: "Pumpman", preReads: 0, releasePreReads: (() => {}) as () => void, preReadBarrier: Promise.resolve(),
}));
const boundary = vi.hoisted(() => ({ db: null as any, params: null as any, tableName: null as any }));
vi.mock("../../server/v2/shared/ranks/liveCrewRankColumns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../server/v2/shared/ranks/liveCrewRankColumns")>();
  return { ...actual, toLiveRankNames: vi.fn(async (values: string[]) =>
    new Map(values.map(value => [value, value === "Old Bosun" ? "Bosun" : value]))) };
});

vi.mock("../../server/v2/db", async () => {
  const { scopedPromotionDb } = await import("../../server/v2/promotions/promotionDbScope");
  return { getDb: () => scopedPromotionDb(boundary.db) };
});
vi.mock("../../server/storage", () => ({ db: {}, pool: {}, storage: {} }));
vi.mock("../../server/v2/admin/services", () => ({ formsService: {} }));
vi.mock("../../server/v2/shared/uploadHelpers", () => ({}));
vi.mock("../../server/v2/shared/serveAttachmentHelper.js", () => ({ decodeStoredFile: vi.fn() }));
vi.mock("../../server/v2/promotions/repositories", () => ({
  PromotionReviewsRepository: class {
    async findByUuid(id: string) { return state.reviews.get(id); }
    async update(id: string, data: any) {
      expect(state.heldPositions.size).toBe(1);
      state.events.push(`persist:${id}`);
      const review = { ...state.reviews.get(id), ...data };
      state.reviews.set(id, review);
      return review;
    }
  },
  ExecutionLedgerRepository: class { async findByReviewUuid(id: string) { return state.ledgers.get(id); } },
  CriteriaStatusRepository: class {}, CesTestsRepository: class {}, CriteriaCommentsRepository: class {},
  TrainingCommentsRepository: class {}, TrainingNeedsRepository: class {}, ApprovalsRepository: class {},
  ChecklistProgressRepository: class {}, CriteriaMasterRepository: class {}, SuitabilityRepository: class {},
}));
vi.mock("../../server/v2/admin/repositories/promotionHierarchiesRepository", () => ({ PromotionHierarchiesRepository: class {} }));
vi.mock("../../server/v2/crew-pool/services/crewMembersService", () => ({
  crewMembersService: { getByEmpNo: async (empNo: string) => ({ ...state.crews.find(c => c.empNo === empNo) }) },
}));
vi.mock("../../server/v2/crew-pool/services/crewAssignmentsService", () => ({
  crewAssignmentsService: { getCurrent: async () => ({ vesselUuid: "vessel" }) },
}));
vi.mock("../../server/v2/admin/services/vesselRevisionsService", () => ({
  vesselRevisionsService: { getRanksByVesselId: async () => [{ displayRole: state.target }] },
}));
vi.mock("../../server/v2/crew-pool/services/crewSeaServiceService", () => ({
  crewSeaServiceService: { splitForPromotion: async () => ({ status: "created" }) },
}));
vi.mock("../../server/v2/rest-hours/services/rhPromotionService", () => ({
  rhPromotionService: { splitForPromotion: async () => ({ status: "split" }) },
}));
vi.mock("../../server/v2/vessel/services/vesselPlanningService", () => ({
  vesselPlanningService: {
    update: async (id: string, data: any) => {
      expect(state.heldPositions.size).toBe(1);
      state.events.push(`place-primary:${data.crewUuid}`);
      await new Promise(resolve => setTimeout(resolve, 10));
      Object.assign(state.plans.find(p => p.planUuid === id), data);
    },
    create: async (data: any) => {
      expect(state.heldPositions.size).toBe(1);
      state.events.push(`place-secondary:${data.crewUuid}`);
      await new Promise(resolve => setTimeout(resolve, 10));
      state.plans.push({ ...data, planUuid: `secondary-${data.crewUuid}` });
    },
    signOffForRankChange: async (id: string) => {
      expect(state.heldPositions.size).toBe(1);
      state.events.push(`signoff:${id}`);
      await new Promise(resolve => setTimeout(resolve, 5));
      state.plans.find(p => p.planUuid === id).isArchived = true;
    },
  },
}));

import { PromotionReviewsService } from "../../server/v2/promotions/services/promotionReviewsService";

// Database-boundary fixture: execute the REAL position-lock method, real guard
// reads, completion hook, ledger engine, placement and old-position sign-off.
// Only SQL persistence/service I/O is simulated. Locks are keyed by the SQL's
// actual parameters, so unrelated crew locks do NOT serialize the two writers.
function fixtureDb() {
  const select = () => ({ from: (table: any) => ({ where: async (query: any) => {
    const name = boundary.tableName(table);
    if (name === "crew_members_v2") {
      const id = boundary.params(query)[0];
      return state.crews.filter(c => c.empNo === id || c.crewUuid === id).map(c => ({ ...c }));
    }
    if (name === "vessel_planning_v2") {
      const rows = state.plans.filter(p => !p.isArchived && !p.isDeleted).map(p => ({ ...p }));
      if (!state.heldPositions.size && state.preReads < 2) {
        if (++state.preReads === 2) state.releasePreReads();
        await state.preReadBarrier;
      }
      state.events.push(state.heldPositions.size ? "read-planning:locked" : "read-planning:unlocked");
      return rows;
    }
    throw new Error(`Unexpected read of ${name}`);
  } }) });
  const db: any = {
    select,
    transaction: async (work: any) => {
      const releases: Array<() => void> = [];
      let crewLock: string | null = null;
      try {
        return await work({
          select,
          execute: async (query: any) => {
            const params = boundary.params(query);
            const isCrew = params.length === 1;
            const key = isCrew ? `promotion-crew-write:${params[0]}` : params.join(":");
            const previous = state.locks.get(key) ?? Promise.resolve();
            let release!: () => void;
            state.locks.set(key, new Promise<void>(resolve => { release = resolve; }));
            await previous;
            if (isCrew) crewLock = params[0];
            else { state.heldPositions.add(key); state.events.push(`lock:${key}`); }
            releases.push(() => {
              if (!isCrew) { state.events.push(`unlock:${key}`); state.heldPositions.delete(key); }
              release();
            });
          },
          insert: () => ({ values: (data: any) => ({ onConflictDoNothing: () => ({ returning: async () => {
            expect(state.heldPositions.size).toBe(1);
            expect(state.events).toContain(`commit:${data.crewMemberId}`);
            if (state.ledgers.has(data.reviewUuid)) return [];
            state.events.push(`ledger:${data.crewMemberId}`);
            state.ledgers.set(data.reviewUuid, data);
            return [{ id: state.ledgers.size }];
          } }) }) }),
          update: () => ({ set: (data: any) => ({ where: async (query: any) => {
            const uuid = boundary.params(query)[0];
            Object.assign(state.crews.find(c => c.crewUuid === uuid), data);
          } }) }),
        });
      } finally {
        if (crewLock) state.events.push(`commit:${crewLock}`);
        releases.reverse().forEach(release => release());
      }
    },
  };
  return db;
}

describe("Onboard completion across competing crew", () => {
  beforeAll(async () => {
    // These lazy imports can use the native module instance rather than the
    // statically mocked instance. Stub only their I/O on both boundaries.
    const assignments = await vi.importActual<any>("../../server/v2/crew-pool/services/crewAssignmentsService");
    vi.spyOn(assignments.crewAssignmentsService, "getCurrent").mockResolvedValue({ vesselUuid: "vessel" });
    const revisions = await vi.importActual<any>("../../server/v2/admin/services/vesselRevisionsService");
    vi.spyOn(revisions.vesselRevisionsService, "getRanksByVesselId").mockImplementation(async () => [{ displayRole: state.target }]);
    const sea = await vi.importActual<any>("../../server/v2/crew-pool/services/crewSeaServiceService");
    vi.spyOn(sea.crewSeaServiceService, "splitForPromotion").mockResolvedValue({ status: "created" });
    const rh = await vi.importActual<any>("../../server/v2/rest-hours/services/rhPromotionService");
    vi.spyOn(rh.rhPromotionService, "splitForPromotion").mockResolvedValue({ status: "split" });
  });
  beforeEach(() => {
    state.reviews.clear(); state.ledgers.clear(); state.locks.clear(); state.heldPositions.clear(); state.events = [];
    state.preReads = 0;
    state.preReadBarrier = new Promise<void>(resolve => { state.releasePreReads = resolve; });
    state.crews = [1, 2].map(i => ({ crewUuid: `crew-${i}`, empNo: `EMP-${i}`, presentRank: "AB" }));
    state.plans = state.crews.flatMap((c, i) => [
      { planUuid: `old-${i + 1}`, crewUuid: c.crewUuid, vesselUuid: "vessel", rank: `AB_${i + 1}`, rankId: "AB-ID", crewStatus: "primary", signOnDate: "2025-01-01" },
      { planUuid: `relief-${i + 1}`, crewUuid: `relief-${i + 1}`, vesselUuid: "vessel", rank: `AB_${i + 1}`, rankId: "AB-ID", crewStatus: "secondary", signOnDate: "2025-01-01" },
    ]);
    boundary.params = (query: any) => new PgDialect().sqlToQuery(query).params;
    boundary.tableName = getTableName;
    boundary.db = fixtureDb();
  });
  function setup(target: string, occupied: boolean) {
    state.target = target;
    state.plans.push({ planUuid: "target-primary", vesselUuid: "vessel", rank: target, rankId: "TARGET-ID", crewStatus: "primary",
      crewUuid: occupied ? "existing-primary" : null, signOnDate: occupied ? "2025-01-01" : null });
    state.crews.forEach((c, i) => state.reviews.set(`review-${i + 1}`, {
      reviewUuid: `review-${i + 1}`, crewMemberId: c.empNo, promotionToRank: target,
      status: "approved", promotionTiming: "on-board", sourceRank: "AB", sourceRankUuid: "ab",
      formVersionId: 1, formVersionUuid: "pinned-version",
    }));
    const service = new PromotionReviewsService();
    vi.spyOn(service, "getReviewByUuid").mockImplementation(async id => state.reviews.get(id));
    vi.spyOn(service as any, "saveChildData").mockResolvedValue(undefined);
    expect(vi.isMockFunction((service as any).withOnboardPositionLock)).toBe(false);
    expect(vi.isMockFunction((service as any).placePromoteeOnTargetRank)).toBe(false);
    return service;
  }
  it.each(["Bosun", "Pumpman"])("serializes vacant %s placement through rank commit and old-position sign-off", async target => {
    const service = setup(target, false);
    await Promise.all([1, 2].map(i => service.updateReview(`review-${i}`, { status: "completed", promotionDate: "2025-01-10" })));
    const targets = state.plans.filter(p => p.rank === target && p.crewUuid);
    expect(targets).toHaveLength(2);
    expect(targets.filter(p => p.crewStatus === "primary")).toHaveLength(1);
    expect(targets.filter(p => p.crewStatus === "secondary")).toHaveLength(1);
    expect(new Set(targets.map(p => p.crewUuid)).size).toBe(2);
    expect(state.ledgers.size).toBe(2);
    expect(state.crews.map(c => c.presentRank)).toEqual([target, target]);
    expect(state.plans.filter(p => p.planUuid.startsWith("old-") && p.isArchived)).toHaveLength(2);
    const firstUnlock = state.events.indexOf(`unlock:vessel:${target}`);
    const secondLock = state.events.lastIndexOf(`lock:vessel:${target}`);
    expect(firstUnlock).toBeLessThan(secondLock);
    expect(state.events.slice(0, firstUnlock).some(e => e.startsWith("signoff:"))).toBe(true);
    expect(state.heldPositions.size).toBe(0);
  });
  it("revalidates after waiting and rejects a second crew when the only secondary slot is filled", async () => {
    const service = setup("Pumpman", true);
    const outcomes = await Promise.allSettled([1, 2].map(i =>
      service.updateReview(`review-${i}`, { status: "completed", promotionDate: "2025-01-10" })));
    expect(outcomes.filter(o => o.status === "fulfilled")).toHaveLength(1);
    const failure = outcomes.find(o => o.status === "rejected") as PromiseRejectedResult;
    expect(failure.reason.message).toMatch(/Neither a Primary nor Secondary/);
    expect(state.ledgers.size).toBe(1);
    expect([...state.reviews.values()].filter(r => r.status === "completed")).toHaveLength(1);
    expect([...state.reviews.values()].filter(r => r.status === "approved")).toHaveLength(1);
    expect(state.plans.filter(p => p.rank === "Pumpman" && p.crewStatus === "secondary")).toHaveLength(1);
    expect(state.crews.filter(c => c.presentRank === "Pumpman")).toHaveLength(1);
  });
});
