import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { mergeAdditionalPromotionChoices, isOpenPromotionReview } from "../../shared/promotion-additional-moves";

const fake = vi.hoisted(() => ({ db: {} as any, rows: [] as any[], fail: false, lock: vi.fn() }));
vi.mock("../../server/v2/db", () => ({ getDb: () => fake.db }));
vi.mock("../../server/v2/admin/repositories/promotionHierarchiesRepository", () => ({
  PromotionHierarchiesRepository: class { async findAll() { return []; } },
}));
import { PromotionAdditionalMovesService } from "../../server/v2/promotions/services/promotionAdditionalMovesService";
import { promotionDestinationsService } from "../../server/v2/promotions/services/promotionDestinationsService";

const ids = {
  AB: "11111111-1111-4111-8111-111111111111", Pumpman: "22222222-2222-4222-8222-222222222222",
  Bosun: "33333333-3333-4333-8333-333333333333", OS: "44444444-4444-4444-8444-444444444444",
  Engineer: "55555555-5555-4555-8555-555555555555",
};
const ranks = Object.entries(ids).map(([rank, crUuid]) => ({ rank, crUuid, rankId: rank }));
const choice = (rank: keyof typeof ids, priority: "primary" | "secondary" | "additional" = "primary") =>
  ({ rank: rank as string, rankUuid: ids[rank], priority });
function database() {
  const tx: any = {
    execute: async () => { fake.lock(); },
    select: () => ({
      from: (table: any) => {
        const rows = () => getTableName(table) === "adm_company_ranks_v2" ? ranks : fake.rows;
        return {
          then: (resolve: any) => Promise.resolve(rows()).then(resolve),
          where: async (condition: any) => {
            const params = new PgDialect().sqlToQuery(condition).params;
            return rows().filter((r: any) => !r.isDeleted && (!params.length || r.sourceRankUuid === params[0]));
          },
        };
      },
    }),
    insert: () => ({ values: (data: any) => ({ returning: async () => {
      if (fake.fail) throw new Error("write failed");
      fake.rows.push({ ...data }); return [data];
    } }) }),
    update: () => ({ set: (data: any) => ({ where: async (condition: any) => {
      const [uuid] = new PgDialect().sqlToQuery(condition).params;
      if (fake.fail) throw new Error("write failed");
      Object.assign(fake.rows.find(r => r.moveUuid === uuid)!, data);
    } }) }),
  };
  fake.db = { ...tx, transaction: async (work: any) => {
    const before = structuredClone(fake.rows);
    try { return await work(tx); } catch (error) { fake.rows = before; throw error; }
  } };
}
describe("Explicit additional promotion moves", () => {
  let service: PromotionAdditionalMovesService;
  beforeEach(() => {
    vi.restoreAllMocks(); fake.rows = []; fake.fail = false; fake.lock.mockClear(); database();
    service = new PromotionAdditionalMovesService();
    vi.spyOn(promotionDestinationsService, "catalog").mockResolvedValue(ranks);
    vi.spyOn(promotionDestinationsService as any, "resolveNormal").mockImplementation(async (rank: any) => ({
      sourceRank: rank, sourceRankUuid: ids[rank as keyof typeof ids], explicit: false,
      choices: rank === "AB" ? [choice("Pumpman"), choice("Bosun", "secondary")]
        : rank === "Engineer" ? [] : [choice("Engineer")],
    }));
  });
  it("does not change Primary/Secondary when no additional moves exist", async () => {
    expect((await promotionDestinationsService.resolve("AB")).choices).toEqual([choice("Pumpman"), choice("Bosun", "secondary")]);
  });
  it("adds a directional move without creating its reverse or changing hierarchy default", async () => {
    await service.create(ids.Pumpman, ids.Bosun, "actor");
    expect((await promotionDestinationsService.resolve("Pumpman")).choices).toEqual([choice("Engineer"), choice("Bosun", "additional")]);
    expect((await promotionDestinationsService.resolve("Bosun")).choices).toEqual([choice("Engineer")]);
    expect(fake.rows).toHaveLength(1);
    expect(fake.rows[0]).toMatchObject({ createdByUuid: "actor", updatedByUuid: "actor" });
    expect(fake.lock).toHaveBeenCalledOnce();
  });
  it("allows explicitly configured reverse moves without relaxing hierarchy cycle checks", async () => {
    await service.create(ids.Pumpman, ids.Bosun, "actor");
    await service.create(ids.Bosun, ids.Pumpman, "actor");
    expect((await promotionDestinationsService.resolve("Bosun")).choices).toEqual([choice("Engineer"), choice("Pumpman", "additional")]);
    expect((await promotionDestinationsService.resolve("AB")).choices).toEqual([choice("Pumpman"), choice("Bosun", "secondary")]);
  });
  it("allows multiple explicit targets, including OS, but no undeclared target", async () => {
    await service.create(ids.Pumpman, ids.Bosun, "actor");
    await service.create(ids.Pumpman, ids.OS, "actor");
    expect((await promotionDestinationsService.resolve("Pumpman")).choices.map(c => c.rank)).toEqual(["Engineer", "Bosun", "OS"]);
  });
  it("keeps an extra-only source manual, with no fabricated Primary", async () => {
    await service.create(ids.Engineer, ids.Bosun, "actor");
    const result = await promotionDestinationsService.resolve("Engineer");
    expect(result.choices).toEqual([choice("Bosun", "additional")]);
    expect(result.choices.some(c => c.priority === "primary")).toBe(false);
  });
  it("deduplicates an additional target already present as a normal destination", async () => {
    await service.create(ids.AB, ids.Pumpman, "actor");
    expect((await promotionDestinationsService.resolve("AB")).choices).toEqual([choice("Pumpman"), choice("Bosun", "secondary")]);
  });
  it.each([[ids.Pumpman, ids.Pumpman], [ids.Pumpman, "unknown"], ["unknown", ids.Bosun], ["", ids.Bosun]])(
    "rejects self, missing and non-applicable ranks without writes", async (source, target) => {
      await expect(service.create(source, target, "actor")).rejects.toThrow();
      expect(fake.rows).toHaveLength(0);
    });
  it("rejects duplicate active directions but permits recreate after soft removal", async () => {
    const row = await service.create(ids.Pumpman, ids.Bosun, "creator");
    await expect(service.create(ids.Pumpman, ids.Bosun, "creator")).rejects.toThrow(/already exists/);
    await service.remove(row.moveUuid, "remover");
    expect(fake.rows[0]).toMatchObject({ isDeleted: true, updatedByUuid: "remover" });
    await service.create(ids.Pumpman, ids.Bosun, "new-creator");
    expect(fake.rows).toHaveLength(2);
  });
  it("removes only one direction and does not touch other sources or the reverse", async () => {
    const row = await service.create(ids.Pumpman, ids.Bosun, "actor");
    await service.create(ids.Bosun, ids.Pumpman, "actor");
    await service.remove(row.moveUuid, "actor");
    expect((await promotionDestinationsService.resolve("Pumpman")).choices).toEqual([choice("Engineer")]);
    expect((await promotionDestinationsService.resolve("Bosun")).choices).toEqual([choice("Engineer"), choice("Pumpman", "additional")]);
    expect(await service.remove(row.moveUuid, "actor")).toBe(false);
  });
  it("does not change records after a failed create or delete", async () => {
    fake.fail = true;
    await expect(service.create(ids.Pumpman, ids.Bosun, "actor")).rejects.toThrow(/write failed/);
    expect(fake.rows).toEqual([]);
    fake.fail = false;
    const row = await service.create(ids.Pumpman, ids.Bosun, "actor");
    fake.fail = true;
    await expect(service.remove(row.moveUuid, "actor")).rejects.toThrow(/write failed/);
    expect(fake.rows[0].isDeleted).not.toBe(true);
  });
  it("fails closed for a configured target removed from the applicable catalog", async () => {
    await service.create(ids.Pumpman, ids.Bosun, "actor");
    vi.mocked(promotionDestinationsService.catalog).mockResolvedValue(ranks.filter(r => r.rank !== "Bosun"));
    await expect(promotionDestinationsService.resolve("Pumpman")).rejects.toThrow(/unavailable/);
  });
  it("lists saved directions with exact rank identities", async () => {
    const row = await service.create(ids.Pumpman, ids.Bosun, "actor");
    expect(await service.configurations()).toEqual([{
      moveUuid: row.moveUuid, sourceRankUuid: ids.Pumpman, targetRankUuid: ids.Bosun,
      sourceRank: "Pumpman", targetRank: "Bosun",
    }]);
  });
});
describe("Additional-choice and repeated-event contracts", () => {
  it("does not mutate normal choices or add a reverse choice", () => {
    const normal = [choice("Pumpman"), choice("Bosun", "secondary")];
    const before = structuredClone(normal);
    expect(mergeAdditionalPromotionChoices(normal, [choice("OS"), choice("OS")])).toEqual([...before, choice("OS", "additional")]);
    expect(normal).toEqual(before);
  });
  it.each(["completed", "Completed", " COMPLETED "])("excludes historical %s events from active-event lookup", status => {
    expect(isOpenPromotionReview({ status })).toBe(false);
  });
  it.each(["draft", "submitted", "approved", "In Progress", null])("preserves active %s reviews", status => {
    expect(isOpenPromotionReview({ status })).toBe(true);
  });
});
