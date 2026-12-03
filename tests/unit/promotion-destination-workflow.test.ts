import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  reviews: new Map<string, any>(), completed: [] as any[], lockEvents: [] as string[], children: new Map<string, any>(),
  choices: [{ rankUuid: "bosun", rank: "Bosun", priority: "primary" },
    { rankUuid: "pumpman", rank: "Pumpman", priority: "secondary" }],
  pending: Promise.resolve() as Promise<any>,
  txActive: false,
  presentRank: "AB",
  ledger: null as any, ledgers: new Map<string, any>(), rankWrites: [] as string[],
}));
const fake = vi.hoisted(() => ({
  repo: {
    findByUuid: vi.fn(async (id: string) => state.reviews.get(id)),
    findByCrewMemberId: vi.fn(async (crew: string) => [...state.reviews.values()].filter(r => r.crewMemberId === crew)),
    findByCrewAndRank: vi.fn(async (crew: string, rank: string) =>
      [...state.reviews.values()].find(r => r.crewMemberId === crew && r.promotionToRank === rank)),
    findAll: vi.fn(async () => [...state.reviews.values()]),
    create: vi.fn(async (data: any) => {
      const review = { ...data, reviewUuid: `review-${state.reviews.size}`, id: state.reviews.size };
      state.reviews.set(review.reviewUuid, review); return review;
    }),
    update: vi.fn(async (id: string, data: any) => {
      const review = { ...state.reviews.get(id), ...data };
      state.reviews.set(id, review); return review;
    }),
  },
  child: {
    findByReviewUuid: vi.fn(async () => []),
    findByReviewUuids: vi.fn(async () => []),
  },
  seaSplit: vi.fn(async () => ({ status: "created" })),
  rhSplit: vi.fn(async () => ({ status: "split" })),
  db: {
    transaction: vi.fn(async (work: any) => {
      // Deliberately queue writes so concurrent saves observe committed state.
      const previous = state.pending;
      let release!: () => void;
      state.pending = new Promise<void>(r => { release = r; });
      await previous;
      state.txActive = true;
      try { return await work({
        execute: async () => { state.lockEvents.push("crew-lock"); },
        insert: () => ({ values: (data: any) => ({ onConflictDoNothing: () => ({ returning: async () => {
          if (state.ledgers.has(data.reviewUuid)) return [];
          state.ledger = data; state.ledgers.set(data.reviewUuid, data); return [{ id: 1 }];
        } }) }) }),
        update: () => ({ set: (data: any) => ({ where: async () => {
          state.rankWrites.push(data.presentRank); state.presentRank = data.presentRank;
        } }) }),
      }); }
      finally { state.txActive = false; release(); }
    }),
    select: vi.fn(() => ({ from: () => ({ where: async () => [{ presentRank: state.presentRank, empNo: "CREW", status: "Active" }] }) })),
  },
}));
vi.mock("../../server/v2/db", () => ({ getDb: () => fake.db }));
vi.mock("../../server/v2/promotions/repositories", () => Object.fromEntries([
  "PromotionReviewsRepository", "CriteriaStatusRepository", "CesTestsRepository", "CriteriaCommentsRepository",
  "TrainingCommentsRepository", "TrainingNeedsRepository", "ApprovalsRepository", "ChecklistProgressRepository",
  "CriteriaMasterRepository", "SuitabilityRepository", "ExecutionLedgerRepository",
].map(name => [name, class { constructor() { return name === "PromotionReviewsRepository" ? fake.repo : fake.child; } }])));
vi.mock("../../server/v2/admin/repositories/promotionHierarchiesRepository", () => ({
  PromotionHierarchiesRepository: class { async findAll() { return []; } },
}));
vi.mock("../../server/v2/admin/services", () => ({ formsService: {} }));
vi.mock("../../server/v2/shared/fileStorageService.js", () => ({ fileStorageService: {} }));
vi.mock("../../server/v2/shared/serveAttachmentHelper.js", () => ({ decodeStoredFile: vi.fn() }));
vi.mock("../../server/v2/crew-pool/services/crewMembersService", () => ({
  crewMembersService: { getByEmpNo: async () => ({ crewUuid: "crew-uuid", presentRank: state.presentRank }) },
}));
vi.mock("../../server/v2/crew-pool/services/crewSeaServiceService", () => ({ crewSeaServiceService: { splitForPromotion: fake.seaSplit } }));
vi.mock("../../server/v2/rest-hours/services/rhPromotionService", () => ({ rhPromotionService: { splitForPromotion: fake.rhSplit } }));
vi.mock("../../server/v2/promotions/services/promotionDestinationsService", () => ({
  DestinationError: class extends Error {},
  promotionDestinationsService: {
    crewSource: async () => state.presentRank,
    resolve: async (rank: string) => ({ sourceRank: rank, sourceRankUuid: "ab", choices: state.choices, explicit: true }),
  },
}));

import { PromotionReviewsService, PromotionGuardError } from "../../server/v2/promotions/services/promotionReviewsService";

describe("Destination choices reuse the promotion workflow", () => {
  let service: PromotionReviewsService;
  const empty = (id = "existing", target = "Bosun") => ({
    reviewUuid: id, crewMemberId: "CREW", promotionToRank: target,
    sourceRank: "AB", sourceRankUuid: "ab", status: "draft",
  });
  beforeEach(() => {
    vi.clearAllMocks();
    state.reviews.clear(); state.children.clear(); state.completed = []; state.lockEvents = []; state.pending = Promise.resolve();
    state.presentRank = "AB";
    state.ledger = null; state.ledgers.clear(); state.rankWrites = [];
    state.choices = [{ rankUuid: "bosun", rank: "Bosun", priority: "primary" },
      { rankUuid: "pumpman", rank: "Pumpman", priority: "secondary" }];
    service = new PromotionReviewsService();
    vi.spyOn(service as any, "getReviewByUuid").mockImplementation(async (id: any) => ({
      ...state.reviews.get(id), ...(state.children.get(id) || {}),
    }));
    vi.spyOn(service as any, "saveChildData").mockImplementation(async (id: any, data: any) => {
      state.children.set(id, { ...(state.children.get(id) || {}), ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) });
    });
    vi.spyOn(service as any, "resolvePromotionPinForSubmittedStatus").mockImplementation(async (params: any) =>
      ["submitted", "approved", "completed"].includes(params.status)
        ? { formVersionId: params.formVersionId || 101, formVersionUuid: params.formVersionUuid || "version-pinned" } : null);
    vi.spyOn(service as any, "resolvePromotionLockFlag").mockResolvedValue(true);
    vi.spyOn(service as any, "runCompletionHook").mockImplementation(async (review: any) => {
      if (review.status === "completed") state.completed.push({ review, txActive: state.txActive });
    });
  });
  it("switches an empty draft on the same UUID and retains exactly one scalar destination", async () => {
    state.reviews.set("existing", empty());
    const result = await service.updateReview("existing", {
      promotionToRank: "Pumpman", expectedPromotionToRank: "Bosun", status: "draft",
      sourceRank: "forged-source", targetRankUuid: "forged-target",
    });
    expect(result).toMatchObject({ reviewUuid: "existing", promotionToRank: "Pumpman", sourceRank: "AB", targetRankUuid: "pumpman" });
    expect(state.reviews.size).toBe(1);
    expect(fake.repo.create).not.toHaveBeenCalled();
    expect(state.completed).toEqual([]);
  });
  it("rejects a stale target-change request without changing anything", async () => {
    state.reviews.set("existing", empty("existing", "Pumpman"));
    await expect(service.updateReview("existing", {
      promotionToRank: "Bosun", expectedPromotionToRank: "Bosun",
    })).rejects.toThrow(/changed since/);
    expect(fake.repo.update).not.toHaveBeenCalled();
  });
  it("does not retarget a saved review or remove its training/comment evidence", async () => {
    state.reviews.set("existing", empty());
    state.children.set("existing", { criteriaComments: '{"a2":[{"text":"retained"}]}', trainingNeeds: '[{"id":"stable-tn","training":"Safety"}]' });
    await expect(service.updateReview("existing", { promotionToRank: "Pumpman", expectedPromotionToRank: "Bosun" }))
      .rejects.toThrow(/saved answers/);
    expect(state.children.get("existing").trainingNeeds).toContain("stable-tn");
    expect(fake.repo.update).not.toHaveBeenCalled();
  });
  it.each(["submitted", "approved", "completed"])("locks the destination at %s", async status => {
    state.reviews.set("existing", { ...empty(), status });
    await expect(service.updateReview("existing", { promotionToRank: "Pumpman", expectedPromotionToRank: "Bosun" }))
      .rejects.toThrow(/first submission/);
  });
  it("does not submit or change the saved selection when the target has no released form", async () => {
    state.reviews.set("existing", empty("existing", "Pumpman"));
    vi.mocked((service as any).resolvePromotionPinForSubmittedStatus).mockRestore();
    vi.spyOn(service as any, "resolveRequiredPromotionFormVersion").mockRejectedValueOnce(new PromotionGuardError('No released promotion form version exists for rank "Pumpman".'));
    await expect(service.updateReview("existing", { status: "submitted", expectedPromotionToRank: "Pumpman" })).rejects.toThrow(/No released/);
    expect(state.reviews.get("existing")).toMatchObject({ status: "draft", promotionToRank: "Pumpman" });
  });
  it("blocks first submission after a destination is removed, but permits keeping the draft", async () => {
    state.reviews.set("existing", empty("existing", "Pumpman"));
    state.choices = state.choices.slice(0, 1);
    await service.updateReview("existing", { partANotes: "retained draft", expectedPromotionToRank: "Pumpman" });
    await expect(service.updateReview("existing", { status: "submitted", expectedPromotionToRank: "Pumpman" })).rejects.toThrow(/not currently allowed/);
    expect(state.reviews.get("existing").status).toBe("draft");
    expect(state.reviews.get("existing").partANotes).toBe("retained draft");
  });
  it("allows an already-submitted removed destination to advance with its original pin", async () => {
    state.reviews.set("existing", { ...empty("existing", "Pumpman"), status: "submitted", formVersionId: 88, formVersionUuid: "original-pin" });
    state.choices = state.choices.slice(0, 1);
    const result = await service.updateReview("existing", { status: "approved" });
    expect(result).toMatchObject({ promotionToRank: "Pumpman", status: "approved", formVersionId: 88, formVersionUuid: "original-pin" });
  });
  it("does not merge reviews when the destination already has another review", async () => {
    state.reviews.set("existing", empty());
    state.reviews.set("other", empty("other", "Pumpman"));
    await expect(service.updateReview("existing", { promotionToRank: "Pumpman", expectedPromotionToRank: "Bosun" }))
      .rejects.toThrow(/already exists/);
    expect(state.reviews.size).toBe(2);
  });
  it("does not auto-create the primary while a secondary review exists", async () => {
    state.reviews.set("existing", empty("existing", "Pumpman"));
    const result = await service.ensurePromotionReviewsForEligibleCrew();
    expect(result).toEqual({ created: 0, existing: 1 });
    await expect(service.createReview({ crewMemberId: "CREW", promotionToRank: "Bosun" }))
      .rejects.toThrow(/already has a review/);
    expect(fake.repo.create).not.toHaveBeenCalled();
  });
  it("serializes simultaneous changes so stale data cannot overwrite the winner", async () => {
    state.reviews.set("existing", empty());
    const results = await Promise.allSettled([
      service.updateReview("existing", { promotionToRank: "Pumpman", expectedPromotionToRank: "Bosun" }),
      service.updateReview("existing", { promotionToRank: "Invalid", expectedPromotionToRank: "Bosun" }),
    ]);
    expect(results.map(r => r.status)).toEqual(["fulfilled", "rejected"]);
    expect(state.reviews.get("existing").promotionToRank).toBe("Pumpman");
    expect(state.lockEvents).toHaveLength(2);
  });
  it("rejects concurrent creation of primary and secondary for the same attempt", async () => {
    const results = await Promise.allSettled([
      service.createReview({ crewMemberId: "CREW", promotionToRank: "Bosun", status: "draft" }),
      service.createReview({ crewMemberId: "CREW", promotionToRank: "Pumpman", status: "draft" }),
    ]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(state.reviews.size).toBe(1);
  });
  it.each(["Bosun", "Pumpman"])("passes saved %s into existing prior-joining execution after the save commits", async target => {
    state.reviews.set("existing", { ...empty("existing", target), status: "approved", promotionTiming: "prior-joining",
      formVersionId: 101, formVersionUuid: "pinned" });
    await service.updateReview("existing", { status: "completed", promotionDate: "2026-01-10" });
    expect(state.completed).toHaveLength(1);
    expect(state.completed[0].review.promotionToRank).toBe(target);
    expect(state.completed[0].txActive).toBe(false);
  });
  it("rejects replacing the crew identity or accessing another crew's review options", async () => {
    state.reviews.set("existing", empty());
    await expect(service.updateReview("existing", { crewMemberId: "OTHER" })).rejects.toThrow(/crew member/);
    await expect(service.getDestinationOptions("OTHER", "existing")).rejects.toThrow(/not found/);
  });
  it("permits the next legitimate promotion after a previous review completes", async () => {
    state.reviews.set("previous", { ...empty("previous"), status: "completed" });
    state.presentRank = "Bosun";
    const created = await service.createReview({ crewMemberId: "CREW", promotionToRank: "Pumpman", status: "draft" });
    expect(created?.promotionToRank).toBe("Pumpman");
    expect(state.reviews.size).toBe(2);
  });
  it.each([
    { checklistProgressData: '{"sections":[{"assessmentPoints":[{"comments":[{"text":"Bosun only"}]}]}]}' },
    { criteriaComments: '{"a2":[{"text":"Bosun only"}]}' },
    { trainingNeeds: '[{"training":"Bosun only"}]' },
    { partANotes: "Bosun only" },
  ])("rejects stale two-tab evidence saves without attaching them to the changed destination", async evidence => {
    state.reviews.set("existing", empty());
    const tabA = { ...evidence, expectedPromotionToRank: "Bosun" };
    await service.updateReview("existing", { promotionToRank: "Pumpman", expectedPromotionToRank: "Bosun" });
    const writes = fake.repo.update.mock.calls.length;
    await expect(service.updateReview("existing", tabA)).rejects.toThrow(/changed since/);
    expect(fake.repo.update).toHaveBeenCalledTimes(writes);
    expect(state.reviews.get("existing").promotionToRank).toBe("Pumpman");
    expect(state.children.get("existing")?.checklistProgressData).toBeUndefined();
    expect(state.children.get("existing")?.criteriaComments).toBeUndefined();
    expect(state.children.get("existing")?.trainingNeeds).toBeUndefined();
  });
  it("requires a destination expectation for mutable partial evidence writes", async () => {
    state.reviews.set("existing", empty());
    await expect(service.updateReview("existing", { checklistProgressData: '{"sections":[]}' })).rejects.toThrow(/could not be verified/);
    expect(fake.repo.update).not.toHaveBeenCalled();
    await service.updateReview("existing", { checklistProgressData: '{"sections":[]}', expectedPromotionToRank: "Bosun" });
    expect(state.children.get("existing").checklistProgressData).toBe('{"sections":[]}');
  });
  it("also rejects unversioned checklist writes after another tab submitted the new destination", async () => {
    state.reviews.set("existing", { ...empty("existing", "Pumpman"), status: "submitted", formVersionId: 101, formVersionUuid: "pinned" });
    await expect(service.updateReview("existing", { checklistProgressData: '{"sections":[]}' })).rejects.toThrow(/could not be verified/);
    await expect(service.updateReview("existing", { checklistProgressData: '{"sections":[]}', expectedPromotionToRank: "Bosun" })).rejects.toThrow(/changed since/);
    expect(fake.repo.update).not.toHaveBeenCalled();
  });
  it("lets evidence saved first prevent a concurrent target switch without losing it", async () => {
    state.reviews.set("existing", empty());
    const evidence = '{"sections":[{"assessmentPoints":[{"comments":[{"text":"Bosun evidence"}]}]}]}';
    const result = await Promise.allSettled([
      service.updateReview("existing", { checklistProgressData: evidence, expectedPromotionToRank: "Bosun" }),
      service.updateReview("existing", { promotionToRank: "Pumpman", expectedPromotionToRank: "Bosun" }),
    ]);
    expect(result[0].status).toBe("fulfilled");
    expect(result[1].status).toBe("rejected");
    expect(state.reviews.get("existing").promotionToRank).toBe("Bosun");
    expect(state.children.get("existing").checklistProgressData).toBe(evidence);
  });
  it.each([
    ["Bosun", "prior-joining"], ["Pumpman", "prior-joining"],
    ["Bosun", "on-board"], ["Pumpman", "on-board"],
  ])("executes %s via %s through the unchanged ledger and split consumers exactly once", async (target, timing) => {
    vi.mocked((service as any).runCompletionHook).mockRestore();
    fake.child.findByReviewUuid.mockImplementation(async () => state.ledger);
    vi.spyOn(service as any, "resolveOnboardPromotionContext").mockResolvedValue({ currentPlanUuid: "old-plan", targetPosition: target, vesselUuid: "vessel" });
    vi.spyOn(service as any, "withOnboardPositionLock").mockImplementation(async (_context: any, task: any) => task());
    const placement = vi.spyOn(service as any, "placePromoteeOnTargetRank").mockResolvedValue(undefined);
    const signoff = vi.spyOn(service as any, "signOffPromoteeOldRank").mockResolvedValue(undefined);
    state.reviews.set("existing", { ...empty("existing", target), status: "approved", promotionTiming: timing,
      formVersionId: 101, formVersionUuid: "pinned" });
    await service.updateReview("existing", { status: "completed", promotionDate: "2026-01-10" });
    expect(state.rankWrites).toEqual([target]);
    expect(state.ledger).toMatchObject({ reviewUuid: "existing", fromRank: "AB", toRank: target, effectiveDate: "2026-01-10" });
    expect(fake.seaSplit).toHaveBeenCalledWith(expect.objectContaining({ newRank: target, oldRank: "AB", splitDate: "2026-01-10" }));
    expect(fake.rhSplit).toHaveBeenCalledWith(expect.objectContaining({ newRank: target, oldRank: "AB", splitDate: "2026-01-10" }));
    if (timing === "on-board") {
      expect(placement).toHaveBeenCalledWith(expect.objectContaining({ promotionToRank: target }), null, "2026-01-10", expect.anything());
      expect(signoff).toHaveBeenCalled();
    } else {
      expect(placement).not.toHaveBeenCalled();
    }
    await service.updateReview("existing", { status: "completed" });
    expect(state.rankWrites).toEqual([target]);
    expect(fake.seaSplit).toHaveBeenCalledOnce();
    expect(fake.rhSplit).toHaveBeenCalledOnce();
  });
  it("creates a new event when returning to a previously completed destination", async () => {
    state.reviews.set("old-bosun", { ...empty("old-bosun"), status: "completed" });
    state.children.set("old-bosun", { checklistProgressData: '{"old":"evidence"}' });
    const historical = structuredClone(state.reviews.get("old-bosun"));
    const result = await service.createReview({ crewMemberId: "CREW", promotionToRank: "Bosun", status: "draft" });
    expect(result!.reviewUuid).not.toBe("old-bosun");
    expect(result).toMatchObject({ sourceRank: "AB", promotionToRank: "Bosun" });
    expect(state.reviews.get("old-bosun")).toEqual(historical);
    expect(state.children.get("old-bosun")).toEqual({ checklistProgressData: '{"old":"evidence"}' });
  });
  it("does not open a completed review through the legacy active crew/rank lookup", async () => {
    state.reviews.set("historical", { ...empty("historical"), status: "completed" });
    expect(await service.getReviewByCrewAndRank("CREW", "Bosun")).toBeNull();
    state.reviews.set("new", empty("new"));
    expect(await service.getReviewByCrewAndRank("CREW", "Bosun")).toMatchObject({ reviewUuid: "new" });
  });
  it("auto-creates a fresh normal-primary review despite a completed review to that destination", async () => {
    state.reviews.set("old", { ...empty("old"), status: "completed" });
    const result = await service.ensurePromotionReviewsForEligibleCrew();
    expect(result.created).toBe(1);
    expect(state.reviews.size).toBe(2);
    expect(state.reviews.get("old").status).toBe("completed");
  });
  it("does not auto-create a review from an additional-only choice", async () => {
    state.choices = [{ rankUuid: "bosun", rank: "Bosun", priority: "additional" }];
    expect((await service.ensurePromotionReviewsForEligibleCrew()).created).toBe(0);
    expect(fake.repo.create).not.toHaveBeenCalled();
  });
  it("serializes concurrent attempts to create a new repeated-destination event", async () => {
    state.reviews.set("old", { ...empty("old"), status: "completed" });
    const results = await Promise.allSettled([
      service.createReview({ crewMemberId: "CREW", promotionToRank: "Bosun", status: "draft" }),
      service.createReview({ crewMemberId: "CREW", promotionToRank: "Bosun", status: "draft" }),
    ]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(r => r.status === "rejected")).toHaveLength(1);
    expect(state.reviews.size).toBe(2);
    expect(state.reviews.get("old").status).toBe("completed");
  });
  it("allows selecting a previously completed target on a fresh empty review", async () => {
    state.reviews.set("old", { ...empty("old"), status: "completed" });
    state.reviews.set("new", empty("new", "Pumpman"));
    const result = await service.updateReview("new", { promotionToRank: "Bosun", expectedPromotionToRank: "Pumpman" });
    expect(result).toMatchObject({ reviewUuid: "new", promotionToRank: "Bosun" });
    expect(state.reviews.get("old")).toMatchObject({ status: "completed", promotionToRank: "Bosun" });
  });
  it("blocks a stale source review after the crew rank changed", async () => {
    state.reviews.set("existing", empty());
    state.presentRank = "Pumpman";
    await expect(service.updateReview("existing", { partANotes: "wrong period", expectedPromotionToRank: "Bosun" })).rejects.toThrow(/previous source rank/);
    expect(state.children.size).toBe(0);
  });
  it("does not reuse a draft from a different source rank for a new current-source event", async () => {
    state.reviews.set("old", { ...empty("old"), sourceRank: "Pumpman" });
    expect(await service.getReviewByCrewAndRank("CREW", "Bosun")).toBeNull();
    const created = await service.createReview({ crewMemberId: "CREW", promotionToRank: "Bosun" });
    expect(created).toMatchObject({ sourceRank: "AB", promotionToRank: "Bosun" });
    expect(created!.reviewUuid).not.toBe("old");
    expect(state.reviews.get("old").sourceRank).toBe("Pumpman");
  });
  it("executes AB → Pumpman → Bosun → Pumpman as three independent idempotent events", async () => {
    fake.child.findByReviewUuid.mockImplementation(async (id: any) => state.ledgers.get(id));
    const events = [
      { reviewUuid: "event-1", sourceRank: "AB", promotionToRank: "Pumpman" },
      { reviewUuid: "event-2", sourceRank: "Pumpman", promotionToRank: "Bosun" },
      { reviewUuid: "event-3", sourceRank: "Bosun", promotionToRank: "Pumpman" },
    ].map(event => ({ ...event, crewMemberId: "CREW", status: "completed", promotionTiming: "prior-joining" }));
    for (const [index, event] of events.entries()) {
      await service.applyPromotedRank(event as any, { effectiveDate: `2026-0${index + 1}-10` });
    }
    expect(state.rankWrites).toEqual(["Pumpman", "Bosun", "Pumpman"]);
    expect([...state.ledgers.values()].map(l => [l.fromRank, l.toRank])).toEqual([
      ["AB", "Pumpman"], ["Pumpman", "Bosun"], ["Bosun", "Pumpman"],
    ]);
    expect(state.ledgers.size).toBe(3);
    for (const event of events) await service.applyPromotedRank(event as any);
    expect(state.rankWrites).toHaveLength(3);
    expect(fake.seaSplit).toHaveBeenCalledTimes(3);
    expect(fake.rhSplit).toHaveBeenCalledTimes(3);
  });
  it.each(["Bosun", "Pumpman"])("exposes only the selected %s destination to Rotation and Vessel Planning", async target => {
    const saved = { ...empty("existing", target), status: "approved", promotionTiming: "prior-joining" };
    const crew = { empNo: "CREW", crewUuid: "crew-uuid" };
    const responses = [[saved], [crew], [crew], [saved]];
    (fake.db as any).select = () => ({ from: () => ({ where: async () => responses.shift() }) });
    expect(await service.getApprovedPriorJoiningPromoteesToRank(target)).toEqual([
      { crewUuid: "crew-uuid", promotionToRank: target },
    ]);
    expect(await service.getPendingPriorJoiningByCrewUuids(["crew-uuid"])).toEqual(
      new Map([["crew-uuid", { promotionToRank: target }]]),
    );
  });
});
