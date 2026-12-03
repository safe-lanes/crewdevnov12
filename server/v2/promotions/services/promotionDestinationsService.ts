import { and, eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { getDb } from "../../db";
import { admCompanyRanksV2, admAvailableRanksV2, admPromotionDestinationsV2, admPromotionAdditionalMovesV2 } from "../../../../shared/v2/admin/schema";
import { mergeAdditionalPromotionChoices, type AllowedPromotionChoice } from "../../../../shared/promotion-additional-moves";
import { crewMembersV2 } from "../../../../shared/v2/crew-pool/schema";
import { PromotionHierarchiesRepository } from "../../admin/repositories/promotionHierarchiesRepository";
import { promotionRankKey } from "../../../../shared/promotion-destinations";
import { hierarchyEdges, parseHierarchyPath, HierarchyConfigurationError } from "../../../../shared/promotion-hierarchy";

export class DestinationError extends Error {}
type Rank = { crUuid: string; rank: string; rankId: string };
export type DestinationChoice = AllowedPromotionChoice;

export class PromotionDestinationsService {
  private async assertStandaloneSource(source: string, ranks: Rank[]) {
    const rank = ranks.find(r => r.crUuid === source);
    for (const h of await new PromotionHierarchiesRepository().findAll()) {
      if (h.rankPriorities != null && rank && parseHierarchyPath(h.rankPath).some(r =>
          promotionRankKey(r) === promotionRankKey(rank.rank))) {
        throw new DestinationError("This rank is managed by Promotion Hierarchy Configuration. Update the hierarchy instead.");
      }
    }
  }
  async catalog(db = getDb()): Promise<Rank[]> {
    const [ranks, available] = await Promise.all([
      db.select().from(admCompanyRanksV2).where(sql`COALESCE(${admCompanyRanksV2.isDeleted}, false) = false`),
      db.select().from(admAvailableRanksV2).where(and(
        sql`COALESCE(${admAvailableRanksV2.isDeleted}, false) = false`,
        eq(admAvailableRanksV2.applicableToCompany, true))),
    ]);
    return ranks.filter((r: any) => !r.isRoleRow && available.some((a: any) =>
      (a.rankId && a.rankId === r.rankId) || promotionRankKey(a.label || a.name) === promotionRankKey(r.rank)));
  }

  async rows(db = getDb()) {
    return db.select().from(admPromotionDestinationsV2)
      .where(sql`COALESCE(${admPromotionDestinationsV2.isDeleted}, false) = false`);
  }

  async configurations() {
    const db = getDb();
    const [rows, ranks] = await Promise.all([this.rows(db),
      db.select().from(admCompanyRanksV2)]);
    const names = new Map<string, string>(ranks.map((r: any) => [r.crUuid, r.rank]));
    const sources = [...new Set<string>(rows.map((r: any) => r.sourceRankUuid))];
    return sources.map(sourceRankUuid => {
      const primary = rows.find((r: any) => r.sourceRankUuid === sourceRankUuid && r.priority === "primary");
      const secondary = rows.find((r: any) => r.sourceRankUuid === sourceRankUuid && r.priority === "secondary");
      return {
        sourceRankUuid, sourceRank: names.get(sourceRankUuid) || "Unavailable rank",
        primaryRankUuid: primary?.targetRankUuid ?? null,
        primaryRank: names.get(primary?.targetRankUuid ?? "") || "Unavailable rank",
        secondaryRankUuid: secondary?.targetRankUuid ?? null,
        secondaryRank: secondary ? names.get(secondary.targetRankUuid) || "Unavailable rank" : null,
      };
    });
  }

  async save(source: string, primary: string, secondary: string | null, actor: string | null) {
    if (!source || !primary || source === primary || source === secondary || primary === secondary) {
      throw new DestinationError("Choose distinct source, primary and optional secondary company ranks.");
    }
    const db = getDb();
    return db.transaction(async (tx: any) => {
      // Serialize all configuration changes to validate the complete graph,
      // including concurrent edits of different sources.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('promotion-destination-configuration'))`);
      const ranks = await this.catalog(tx);
      if ([source, primary, secondary].filter(Boolean).some(uuid => !ranks.some(r => r.crUuid === uuid))) {
        throw new DestinationError("All selected ranks must be valid, applicable company ranks.");
      }
      await this.assertStandaloneSource(source, ranks);
      const rows = await this.rows(tx);
      const edges: [string, string][] = rows.filter((r: any) => r.sourceRankUuid !== source)
        .map((r: any) => [r.sourceRankUuid, r.targetRankUuid] as [string, string]);
      edges.push([source, primary]);
      if (secondary) edges.push([source, secondary]);
      const overriddenSources = new Set([source, ...rows.map((r: any) => r.sourceRankUuid)]);
      for (const h of await new PromotionHierarchiesRepository().findAll()) {
        if (h.isActive === false) continue;
        let path: string[];
        try { path = typeof h.rankPath === "string" ? JSON.parse(h.rankPath) : h.rankPath; } catch { continue; }
        for (const edge of hierarchyEdges(path, h.rankPriorities ?? {})) {
          const from = ranks.find(r => promotionRankKey(r.rank) === promotionRankKey(edge.source));
          for (const choice of edge.choices) {
            const to = ranks.find(r => promotionRankKey(r.rank) === promotionRankKey(choice.rank));
            if (from && to && !overriddenSources.has(from.crUuid) && from.crUuid !== to.crUuid) {
              edges.push([from.crUuid, to.crUuid]);
            }
          }
        }
      }
      const visit = (node: string, path: Set<string>): boolean => {
        if (path.has(node)) return true;
        const next = new Set(path).add(node);
        return edges.filter(([from]) => from === node).some(([, to]) => visit(to, next));
      };
      if (visit(source, new Set())) throw new DestinationError("Promotion destinations cannot form a circular path.");
      // Retire only changed slots; unchanged mappings keep their UUIDs/audit.
      for (const row of rows.filter((r: any) => r.sourceRankUuid === source)) {
        const requested = row.priority === "primary" ? primary : secondary;
        if (row.targetRankUuid !== requested) {
          await tx.update(admPromotionDestinationsV2).set({ isDeleted: true, updatedAt: new Date(), updatedByUuid: actor })
            .where(eq(admPromotionDestinationsV2.destinationUuid, row.destinationUuid));
        }
      }
      for (const [priority, target] of [["primary", primary], ["secondary", secondary]] as const) {
        if (!target || rows.some((r: any) => r.sourceRankUuid === source && r.priority === priority && r.targetRankUuid === target)) continue;
        await tx.insert(admPromotionDestinationsV2).values({
          destinationUuid: randomUUID(), sourceRankUuid: source, targetRankUuid: target,
          priority, createdByUuid: actor, updatedByUuid: actor,
        });
      }
    });
  }

  async remove(source: string, actor: string | null) {
    const db = getDb();
    await db.transaction(async (tx: any) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('promotion-destination-configuration'))`);
      await this.assertStandaloneSource(source, await this.catalog(tx));
      await tx.update(admPromotionDestinationsV2).set({ isDeleted: true, updatedByUuid: actor, updatedAt: new Date() })
        .where(eq(admPromotionDestinationsV2.sourceRankUuid, source));
    });
  }

  async resolve(sourceRank: string, sourceRankUuid?: string | null): Promise<{
    sourceRank: string; sourceRankUuid: string | null; choices: DestinationChoice[]; explicit: boolean;
  }> {
    const normal = await this.resolveNormal(sourceRank, sourceRankUuid);
    if (!normal.sourceRankUuid) return normal;
    const db = getDb();
    const moves: Array<typeof admPromotionAdditionalMovesV2.$inferSelect> = await db.select().from(admPromotionAdditionalMovesV2).where(and(
      eq(admPromotionAdditionalMovesV2.sourceRankUuid, normal.sourceRankUuid),
      sql`COALESCE(${admPromotionAdditionalMovesV2.isDeleted}, false) = false`,
    ));
    if (!moves.length) return normal;
    const ranks = await this.catalog(db);
    const additional = moves.map(move => {
      const target = ranks.find(r => r.crUuid === move.targetRankUuid);
      if (!target) throw new DestinationError("An additional destination rank is unavailable. Correct the configuration before proceeding.");
      return { rankUuid: target.crUuid, rank: target.rank };
    });
    return { ...normal, choices: mergeAdditionalPromotionChoices(normal.choices, additional) };
  }

  private async resolveNormal(sourceRank: string, sourceRankUuid?: string | null): Promise<{
    sourceRank: string; sourceRankUuid: string | null; choices: DestinationChoice[]; explicit: boolean;
  }> {
    const db = getDb();
    const [ranks, mappings, hierarchies] = await Promise.all([
      this.catalog(db), this.rows(db), new PromotionHierarchiesRepository().findAll(),
    ]);
    const matches = sourceRankUuid ? ranks.filter(r => r.crUuid === sourceRankUuid)
      : ranks.filter(r => promotionRankKey(r.rank) === promotionRankKey(sourceRank));
    if (matches.length > 1) throw new DestinationError("Source rank is ambiguous; check company rank configuration.");
    const source = matches[0];
    const rows = mappings.filter((m: any) => sourceRankUuid
      ? m.sourceRankUuid === sourceRankUuid : source && m.sourceRankUuid === source.crUuid);
    if (rows.length) {
      if (!source || !rows.some((r: any) => r.priority === "primary")) {
        throw new DestinationError("Promotion destination configuration is unavailable. Ask an administrator to correct it.");
      }
      const choices = rows.map((row: any): DestinationChoice => {
        const target = ranks.find(r => r.crUuid === row.targetRankUuid);
        if (!target) throw new DestinationError("A configured promotion rank is unavailable. Correct the configuration before proceeding.");
        return { rankUuid: target.crUuid, rank: target.rank, priority: row.priority };
      }).sort((a: DestinationChoice, b: DestinationChoice) => a.priority === b.priority ? 0 : a.priority === "primary" ? -1 : 1);
      return { sourceRank, sourceRankUuid: source.crUuid, choices, explicit: true };
    }
    // Preserve legacy behavior only for an unmapped source, never invalid explicit mappings.
    let next: string | null = null;
    for (const h of hierarchies) {
      if (h.isActive === false) continue;
      let path: string[];
      try { path = typeof h.rankPath === "string" ? JSON.parse(h.rankPath) : h.rankPath; } catch { continue; }
      const unique = path.filter((r, i) => path.findIndex(v => promotionRankKey(v) === promotionRankKey(r)) === i);
      const index = unique.findIndex(r => promotionRankKey(r) === promotionRankKey(sourceRank));
      if (index < 0) continue;
      if (h.rankPriorities != null) {
        try {
          const edge = hierarchyEdges(path, h.rankPriorities).find(e =>
            promotionRankKey(e.source) === promotionRankKey(sourceRank));
          return {
            sourceRank, sourceRankUuid: source?.crUuid ?? null, explicit: false,
            choices: (edge?.choices ?? []).map(choice => {
              const target = ranks.find(r => promotionRankKey(r.rank) === promotionRankKey(choice.rank));
              if (!target) throw new DestinationError("A configured promotion rank is unavailable. Correct the configuration before proceeding.");
              return { rankUuid: target.crUuid, rank: target.rank, priority: choice.priority };
            }),
          };
        } catch (error) {
          if (error instanceof HierarchyConfigurationError) throw new DestinationError(error.message);
          throw error;
        }
      }
      next = unique[index + 1] ?? null;
      break;
    }
    const target = next ? ranks.find(r => promotionRankKey(r.rank) === promotionRankKey(next!)) : null;
    return { sourceRank, sourceRankUuid: source?.crUuid ?? null, explicit: false,
      choices: next ? [{ rankUuid: target?.crUuid ?? null, rank: next, priority: "primary" }] : [] };
  }

  async crewSource(crewMemberId: string) {
    const [crew] = await getDb().select({ presentRank: crewMembersV2.presentRank })
      .from(crewMembersV2).where(and(eq(crewMembersV2.empNo, crewMemberId),
        sql`COALESCE(${crewMembersV2.isDeleted}, false) = false`));
    if (!crew?.presentRank) throw new DestinationError("Crew member or current rank is unavailable.");
    return crew.presentRank;
  }
}

export const promotionDestinationsService = new PromotionDestinationsService();
