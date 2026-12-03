import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => ({
  base: {} as any, state: { hierarchies: [] as any[], rows: [] as any[] },
  ranks: [] as any[], failHierarchy: false, failInsert: false, log: [] as string[],
}));
vi.mock("../../server/v2/db", async () => {
  const { scopedPromotionDb } = await import("../../server/v2/promotions/promotionDbScope");
  return { getDb: () => scopedPromotionDb(mocks.base) };
});
vi.mock("../../server/v2/admin/repositories/promotionHierarchiesRepository", () => ({
  PromotionHierarchiesRepository: class {
    async findAll() { return mocks.state.hierarchies.filter(h => !h.isDeleted); }
    async findByUuid(uuid: string) { return mocks.state.hierarchies.find(h => h.phUuid === uuid && !h.isDeleted); }
    async create(data: any) {
      mocks.log.push("hierarchy:create");
      if (mocks.failHierarchy) throw new Error("Hierarchy write failed");
      const row = { id: 1, phUuid: "hierarchy-uuid", ...data };
      mocks.state.hierarchies.push(row); return row;
    }
    async updateById(id: number, data: any) {
      mocks.log.push("hierarchy:update");
      if (mocks.failHierarchy) throw new Error("Hierarchy write failed");
      const row = mocks.state.hierarchies.find(h => h.id === id);
      Object.assign(row, data); return row;
    }
  },
}));
import { promotionHierarchiesService as service } from "../../server/v2/admin/services/promotionHierarchiesService";
import { promotionDestinationsService } from "../../server/v2/promotions/services/promotionDestinationsService";

const path = ["AB", "Bosun", "Pumpman", "Master"];
const priorities = { AB: "primary", Bosun: "primary", Pumpman: "secondary", Master: "primary" } as const;
const rankId = (rank: string) => `uuid-${rank}`;
const existing = (extra = {}) => ({
  id: 1, phUuid: "hierarchy-uuid", groupName: "Ratings", rankPath: JSON.stringify(path),
  rankPriorities: null, isActive: true, isDeleted: false, ...extra,
});
const mapping = (source: string, target: string, priority = "primary") => ({
  destinationUuid: `${source}-${priority}`, sourceRankUuid: rankId(source), targetRankUuid: rankId(target), priority, isDeleted: false,
});
function setupDb() {
  const tx: any = {
    execute: vi.fn(async (statement: any) => {
      mocks.log.push("lock");
      expect(new PgDialect().sqlToQuery(statement).sql).toContain("pg_advisory_xact_lock");
    }),
    select: () => ({
      from: (table: any) => {
        const result = getTableName(table) === "adm_promotion_additional_moves_v2" ? [] : getTableName(table) === "adm_company_ranks_v2"
          ? mocks.ranks : mocks.state.rows.filter(row => !row.isDeleted);
        return { where: async () => result, then: (resolve: any) => Promise.resolve(result).then(resolve) };
      },
    }),
    update: () => ({
      set: (values: any) => ({
        where: async (condition: any) => {
          mocks.log.push("mapping:update");
          const uuid = new PgDialect().sqlToQuery(condition).params[0];
          const row = mocks.state.rows.find(r => r.destinationUuid === uuid);
          Object.assign(row, values);
        },
      }),
    }),
    insert: () => ({
      values: async (values: any) => {
        mocks.log.push("mapping:insert");
        if (mocks.failInsert) throw new Error("Mapping insert failed");
        mocks.state.rows.push(values);
      },
    }),
  };
  mocks.base = {
    ...tx,
    transaction: async (work: any) => {
      const before = { hierarchies: mocks.state.hierarchies.map(h => ({ ...h })), rows: mocks.state.rows.map(r => ({ ...r })) };
      try { const result = await work(tx); mocks.log.push("commit"); return result; }
      catch (error) { mocks.state = before; mocks.log.push("rollback"); throw error; }
    },
  };
}
describe("Atomic inline hierarchy service", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mocks.state = { hierarchies: [], rows: [] };
    mocks.ranks = [...path, "Outside"].map(rank => ({
      id: rank, crUuid: rankId(rank), rankId: `R-${rank}`, rank, isRoleRow: false,
    }));
    mocks.failHierarchy = false; mocks.failInsert = false; mocks.log = [];
    setupDb();
    vi.spyOn(promotionDestinationsService, "catalog").mockImplementation(async () => mocks.ranks);
  });
  it("persists inline alternatives atomically and reopens them", async () => {
    await service.create({ groupName: "Ratings", rankPath: JSON.stringify(path), rankPriorities: priorities, auditUserUuid: "actor" });
    expect(mocks.log[0]).toBe("lock"); expect(mocks.log.at(-1)).toBe("commit");
    expect((await service.getById(1)).rankPriorities).toEqual(priorities);
    expect(mocks.state.rows.filter(r => !r.isDeleted)).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceRankUuid: rankId("AB"), targetRankUuid: rankId("Bosun"),
        priority: "primary", destinationUuid: expect.any(String), createdByUuid: "actor" }),
    ]));
    for (const source of ["Bosun", "Pumpman"]) {
      expect((await promotionDestinationsService.resolve(source)).choices.map(c => c.rank)).toEqual(["Master"]);
    }
    expect((await promotionDestinationsService.resolve("AB")).choices.map(c => c.rank)).toEqual(["Bosun", "Pumpman"]);
  });
  it("does not change all-primary progression or create redundant destination mappings", async () => {
    mocks.state.hierarchies = [existing()];
    await service.updateById(1, { groupName: "Renamed" });
    expect(mocks.state.rows).toHaveLength(0);
    expect((await promotionDestinationsService.resolve("Bosun")).choices.map(c => c.rank)).toEqual(["Pumpman"]);
  });
  it("saves and reopens neutral Select choices without changing the promotion path", async () => {
    mocks.state.hierarchies = [existing()];
    await service.updateById(1, { rankPriorities: {} });
    expect((await service.getById(1)).rankPriorities).toEqual({});
    expect(mocks.state.rows).toHaveLength(0);
    expect((await promotionDestinationsService.resolve("Bosun")).choices.map(c => c.rank)).toEqual(["Pumpman"]);
  });
  it("does not replace historical review source inference for an unchanged all-primary hierarchy", async () => {
    mocks.state.hierarchies = [existing()];
    const result = await service.updateById(1, { groupName: "Renamed" });
    expect((result as any).rankPath).toEqual(path);
    expect(Object.values((result as any).rankPriorities)).toEqual(["primary", "primary", "primary", "primary"]);
  });
  it("hydrates compatible legacy mappings and preserves their UUIDs on save", async () => {
    mocks.state.hierarchies = [existing()];
    mocks.state.rows = [mapping("AB", "Bosun"), mapping("AB", "Pumpman", "secondary")];
    expect((await service.getAll())[0].rankPriorities).toEqual({ Bosun: "primary", Pumpman: "secondary" });
    await service.updateById(1, { rankPath: JSON.stringify(path), rankPriorities: priorities });
    expect(mocks.state.rows.find(r => r.destinationUuid === "AB-primary")?.isDeleted).toBe(false);
    expect(mocks.state.rows.find(r => r.destinationUuid === "AB-secondary")?.isDeleted).toBe(false);
    expect(mocks.log.filter(l => l === "mapping:update")).toHaveLength(0);
  });
  it("blocks incompatible old mappings from update or delete without any writes", async () => {
    mocks.state.hierarchies = [existing()];
    mocks.state.rows = [mapping("AB", "Outside")];
    expect((await service.getAll())[0].compatibilityError).toMatch(/cannot be represented/);
    await expect(service.updateById(1, { groupName: "New" })).rejects.toThrow(/cannot be represented/);
    await expect(service.deleteById(1)).rejects.toThrow(/cannot be represented/);
    expect(mocks.log.some(l => l.startsWith("mapping:") || l.startsWith("hierarchy:"))).toBe(false);
  });
  it("rolls back mapping changes if the hierarchy write fails", async () => {
    mocks.state.hierarchies = [existing()];
    const before = structuredClone(mocks.state); mocks.failHierarchy = true;
    await expect(service.updateById(1, { rankPriorities: priorities })).rejects.toThrow(/Hierarchy write failed/);
    expect(mocks.log).toContain("mapping:insert");
    expect(mocks.log.at(-1)).toBe("rollback"); expect(mocks.state).toEqual(before);
  });
  it("rolls back soft-retired slots if a replacement insert fails", async () => {
    mocks.state.hierarchies = [existing({ rankPriorities: priorities })];
    mocks.state.rows = [mapping("AB", "Bosun"), mapping("AB", "Pumpman", "secondary"), mapping("Bosun", "Master")];
    const before = structuredClone(mocks.state); mocks.failInsert = true;
    await expect(service.updateById(1, { rankPath: JSON.stringify(["AB", "Pumpman", "Bosun", "Master"]),
      rankPriorities: { AB: "primary", Pumpman: "primary", Bosun: "secondary", Master: "primary" } })).rejects.toThrow(/Mapping insert failed/);
    expect(mocks.log).toContain("mapping:update"); expect(mocks.state).toEqual(before);
  });
  it("removes obsolete mappings on rank removal and leaves unrelated sources untouched", async () => {
    mocks.state.hierarchies = [existing({ rankPriorities: priorities })];
    mocks.state.rows = [mapping("AB", "Bosun"), mapping("AB", "Pumpman", "secondary"), mapping("Bosun", "Master"), mapping("Outside", "Master")];
    await service.updateById(1, { rankPath: JSON.stringify(["AB", "Bosun", "Master"]),
      rankPriorities: { AB: "primary", Bosun: "primary", Master: "primary" } });
    expect(mocks.state.rows.find(r => r.destinationUuid === "AB-secondary")?.isDeleted).toBe(true);
    expect(mocks.state.rows.find(r => r.destinationUuid === "Outside-primary")?.isDeleted).toBe(false);
  });
  it("soft-deletes the hierarchy and its mappings as one operation", async () => {
    mocks.state.hierarchies = [existing()]; mocks.state.rows = [mapping("AB", "Bosun")];
    expect(await service.deleteById(1, "actor")).toBe(true);
    expect(mocks.state.hierarchies[0].isDeleted).toBe(true);
    expect(mocks.state.rows[0].isDeleted).toBe(true);
    expect(mocks.state.rows[0].updatedByUuid).toBe("actor");
  });
  it("rejects unavailable ranks and duplicate membership before writes", async () => {
    mocks.ranks = mocks.ranks.filter(r => r.rank !== "Pumpman");
    await expect(service.create({ groupName: "Ratings", rankPath: JSON.stringify(path) })).rejects.toThrow(/unavailable/);
    mocks.state.hierarchies = [existing()];
    await expect(service.create({ groupName: "Other", rankPath: '["AB","Master"]' })).rejects.toThrow(/only one/);
    expect(mocks.log.some(l => l.startsWith("mapping:") || l.startsWith("hierarchy:"))).toBe(false);
  });
  it("rejects circular edges through an untouched explicit configuration", async () => {
    mocks.state.rows = [mapping("Master", "AB")];
    await expect(service.create({ groupName: "Ratings", rankPath: JSON.stringify(path) })).rejects.toThrow(/incompatible/);
    expect(mocks.state.hierarchies).toHaveLength(0);
  });
  it("blocks standalone writes from desynchronizing inline-managed ranks", async () => {
    mocks.state.hierarchies = [existing({ rankPriorities: priorities })];
    await expect(promotionDestinationsService.save(rankId("AB"), rankId("Bosun"), null, null)).rejects.toThrow(/managed/);
    await expect(promotionDestinationsService.remove(rankId("AB"), null)).rejects.toThrow(/managed/);
  });
  it("keeps inactive metadata reopenable, with no promotion choices until reactivated", async () => {
    mocks.state.hierarchies = [existing()];
    await service.updateById(1, { rankPriorities: priorities, isActive: false });
    expect((await service.getAll())[0].compatibilityError).toBeNull();
    expect((await promotionDestinationsService.resolve("AB")).choices).toEqual([]);
    await service.updateById(1, { isActive: true });
    expect((await promotionDestinationsService.resolve("AB")).choices).toHaveLength(2);
  });
});
