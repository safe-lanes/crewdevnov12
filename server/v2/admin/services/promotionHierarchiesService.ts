import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { PromotionHierarchiesRepository } from "../repositories/promotionHierarchiesRepository";
import { applyAuditUser } from "../utils/auditUser";
import { getDb } from "../../db";
import { withPromotionDb } from "../../promotions/promotionDbScope";
import { promotionDestinationsService } from "../../promotions/services/promotionDestinationsService";
import { admCompanyRanksV2, admPromotionDestinationsV2 } from "../../../../shared/v2/admin/schema";
import { promotionRankKey } from "../../../../shared/promotion-destinations";
import {
  assertAcyclicPromotionEdges, hierarchyEdges, inlineHierarchyState, parseHierarchyPath,
  HierarchyConfigurationError, type RankPriorities,
} from "../../../../shared/promotion-hierarchy";
import type { InsertAdmPromotionHierarchyV2 } from "../../../../shared/v2/admin/types";

const repo = new PromotionHierarchiesRepository();
type Input = Partial<InsertAdmPromotionHierarchyV2> & { auditUserUuid?: string | null };
type CompanyRank = typeof admCompanyRanksV2.$inferSelect;
type DestinationRow = typeof admPromotionDestinationsV2.$inferSelect;

async function snapshot() {
  const db = getDb();
  const [hierarchies, rawRows, rawRanks] = await Promise.all([
    repo.findAll(), promotionDestinationsService.rows(db), db.select().from(admCompanyRanksV2),
  ]);
  const ranks: CompanyRank[] = rawRanks;
  const rows: DestinationRow[] = rawRows;
  const names = new Map<string, string>(ranks.map(r => [r.crUuid, r.rank]));
  const named = rows.map(row => ({
    source: names.get(row.sourceRankUuid) ?? `Unavailable source ${row.sourceRankUuid}`,
    target: names.get(row.targetRankUuid) ?? `Unavailable destination ${row.targetRankUuid}`,
    priority: row.priority as "primary" | "secondary",
  }));
  return { hierarchies, rows, ranks, named };
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>;

function present(hierarchy: any, state: Snapshot) {
  try {
    const path = parseHierarchyPath(hierarchy.rankPath);
    const rankPriorities = inlineHierarchyState(path, hierarchy.rankPriorities, state.named);
    hierarchyEdges(path, rankPriorities);
    return { ...hierarchy, rankPath: path, rankPriorities, compatibilityError: null };
  } catch (error) {
    if (!(error instanceof HierarchyConfigurationError)) throw error;
    let path: string[] = [];
    try { path = parseHierarchyPath(hierarchy.rankPath); } catch { /* keep the invalid configuration blocked */ }
    return { ...hierarchy, rankPath: path, compatibilityError: error.message };
  }
}

function matchRank(label: string, ranks: Snapshot["ranks"]) {
  const matches = ranks.filter(r => !r.isRoleRow && promotionRankKey(r.rank) === promotionRankKey(label));
  if (matches.length !== 1) throw new HierarchyConfigurationError(`Company rank ${label} is unavailable or ambiguous.`);
  return matches[0];
}

async function write(id: number | null, input: Input, deleting = false) {
  const baseDb = getDb();
  return baseDb.transaction(async (tx: any) => withPromotionDb(baseDb, tx, async () => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('promotion-destination-configuration'))`);
    const state = await snapshot();
    const old = id == null ? undefined : state.hierarchies.find(h => h.id === id);
    if (id != null && !old) throw new Error(`Promotion hierarchy not found: ${id}`);
    const oldView = old ? present(old, state) : null;
    if (oldView?.compatibilityError) throw new HierarchyConfigurationError(oldView.compatibilityError);
    const path = deleting ? [] : parseHierarchyPath(input.rankPath ?? old?.rankPath);
    const groupName = (input.groupName ?? old?.groupName ?? "").trim();
    if (!deleting && !groupName) throw new HierarchyConfigurationError("Enter a group name.");

    // Old callers may omit metadata on unchanged paths, never silently reset it.
    const priorities: RankPriorities = input.rankPriorities ?? Object.fromEntries(path.map(rank =>
      [rank, oldView?.rankPriorities?.[rank] ?? "primary"]));
    const edges = deleting ? [] : hierarchyEdges(path, priorities);
    for (const h of state.hierarchies.filter(h => h.id !== id)) {
      const other = parseHierarchyPath(h.rankPath);
      if (path.some(rank => other.some(r => promotionRankKey(r) === promotionRankKey(rank)))) {
        throw new HierarchyConfigurationError("Each company base rank may belong to only one promotion hierarchy.");
      }
    }
    const catalog = await promotionDestinationsService.catalog(tx);
    for (const rank of path) matchRank(rank, catalog as Snapshot["ranks"]);
    const oldKeys = new Set<string>((oldView?.rankPath ?? []).map(promotionRankKey));
    const affectedKeys = new Set<string>([...oldKeys, ...path.map(promotionRankKey)]);
    const affected = new Set(state.ranks.filter(r => !r.isRoleRow && affectedKeys.has(promotionRankKey(r.rank))).map(r => r.crUuid));
    const isActive = input.isActive ?? old?.isActive ?? true;
    const desired = deleting || !isActive ? [] : edges.filter(edge => {
      const source = matchRank(edge.source, state.ranks);
      const legacyNext = path[path.indexOf(edge.source) + 1];
      return edge.choices.length > 1 || edge.choices.some(c => c.rank !== legacyNext) ||
        state.rows.some(r => r.sourceRankUuid === source.crUuid);
    }).flatMap(edge => edge.choices.map(choice => ({
      sourceRankUuid: matchRank(edge.source, state.ranks).crUuid,
      targetRankUuid: matchRank(choice.rank, state.ranks).crUuid, priority: choice.priority,
    })));
    // A newly added source may already have standalone explicit choices. Do not take
    // ownership of a different configuration merely by putting its rank in a path.
    for (const row of state.rows.filter(r => affected.has(r.sourceRankUuid))) {
      const sourceName = state.ranks.find(r => r.crUuid === row.sourceRankUuid)?.rank ?? "";
      if (!oldKeys.has(promotionRankKey(sourceName)) && !desired.some(d =>
        d.sourceRankUuid === row.sourceRankUuid && d.targetRankUuid === row.targetRankUuid && d.priority === row.priority)) {
        throw new HierarchyConfigurationError("An added rank has incompatible existing destinations. No configuration was changed.");
      }
    }
    const remaining = state.rows.filter(r => !affected.has(r.sourceRankUuid));
    const combined = [...remaining, ...desired];
    const graph: [string, string][] = combined.map(r => [r.sourceRankUuid, r.targetRankUuid]);
    if (!deleting && isActive) {
      for (const edge of edges) {
        for (const choice of edge.choices) graph.push([
          matchRank(edge.source, state.ranks).crUuid, matchRank(choice.rank, state.ranks).crUuid,
        ]);
      }
    }
    const overridden = new Set(combined.map(r => r.sourceRankUuid));
    // Include untouched legacy edges in cycle checks, but never recreate a
    // sequential edge inside an inline group or from its most senior peers.
    for (const h of state.hierarchies.filter(h => h.id !== id && h.isActive !== false)) {
      const hPath = parseHierarchyPath(h.rankPath);
      const hEdges = hierarchyEdges(hPath, h.rankPriorities ?? {});
      for (const edge of hEdges) {
        const from = matchRank(edge.source, state.ranks);
        if (overridden.has(from.crUuid)) continue;
        for (const choice of edge.choices) graph.push([from.crUuid, matchRank(choice.rank, state.ranks).crUuid]);
      }
    }
    assertAcyclicPromotionEdges(graph);

    const actor = input.auditUserUuid ?? null;
    // Retire only changed slots, before inserting any replacements (unique slots).
    for (const row of state.rows.filter(r => affected.has(r.sourceRankUuid))) {
      if (!desired.some(d => d.sourceRankUuid === row.sourceRankUuid &&
          d.targetRankUuid === row.targetRankUuid && d.priority === row.priority)) {
        await tx.update(admPromotionDestinationsV2)
          .set({ isDeleted: true, updatedByUuid: actor, updatedAt: new Date() })
          .where(eq(admPromotionDestinationsV2.destinationUuid, row.destinationUuid));
      }
    }
    for (const row of desired) {
      if (!state.rows.some(r => r.sourceRankUuid === row.sourceRankUuid &&
          r.targetRankUuid === row.targetRankUuid && r.priority === row.priority)) {
        await tx.insert(admPromotionDestinationsV2).values({
          ...row, destinationUuid: randomUUID(), createdByUuid: actor, updatedByUuid: actor,
        });
      }
    }
    if (deleting) {
      await repo.updateById(id!, applyAuditUser({ isDeleted: true, auditUserUuid: actor }));
      return true;
    }
    const payload = applyAuditUser({
      groupName, rankPath: JSON.stringify(path), rankPriorities: priorities, isActive, auditUserUuid: actor,
    }, id == null);
    const saved = id == null ? await repo.create(payload) : await repo.updateById(id, payload);
    return { ...saved, rankPath: path, rankPriorities: priorities, compatibilityError: null };
  }));
}

export const promotionHierarchiesService = {
  async getAll(): Promise<any[]> {
    const state = await snapshot();
    return state.hierarchies.map(h => present(h, state));
  },
  async getById(id: number): Promise<any> {
    const state = await snapshot();
    const hierarchy = state.hierarchies.find(h => h.id === id);
    if (!hierarchy) throw new Error(`Promotion hierarchy not found: ${id}`);
    return present(hierarchy, state);
  },
  async getByUuid(phUuid: string): Promise<any> {
    const state = await snapshot();
    const hierarchy = state.hierarchies.find(h => h.phUuid === phUuid);
    if (!hierarchy) throw new Error(`Promotion hierarchy not found: ${phUuid}`);
    return present(hierarchy, state);
  },
  create: (data: Input) => write(null, data),
  updateById: (id: number, data: Input) => write(id, data),
  async update(phUuid: string, data: Input) {
    const hierarchy = await repo.findByUuid(phUuid);
    if (!hierarchy) throw new Error(`Promotion hierarchy not found: ${phUuid}`);
    return write(hierarchy.id, data);
  },
  deleteById: (id: number, actor: string | null = null) => write(id, { auditUserUuid: actor }, true),
  async delete(phUuid: string, actor: string | null = null) {
    const hierarchy = await repo.findByUuid(phUuid);
    if (!hierarchy) throw new Error(`Promotion hierarchy not found: ${phUuid}`);
    return write(hierarchy.id, { auditUserUuid: actor }, true);
  },
};
