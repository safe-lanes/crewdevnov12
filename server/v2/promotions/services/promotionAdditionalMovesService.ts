import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { getDb } from "../../db";
import { admCompanyRanksV2, admPromotionAdditionalMovesV2 } from "../../../../shared/v2/admin/schema";
import { DestinationError, promotionDestinationsService } from "./promotionDestinationsService";

export class PromotionAdditionalMovesService {
  async rows(db = getDb()): Promise<Array<typeof admPromotionAdditionalMovesV2.$inferSelect>> {
    return db.select().from(admPromotionAdditionalMovesV2)
      .where(sql`COALESCE(${admPromotionAdditionalMovesV2.isDeleted}, false) = false`);
  }
  async configurations() {
    const db = getDb();
    const [rows, ranks] = await Promise.all([this.rows(db), db.select().from(admCompanyRanksV2)]);
    const labels = new Map<string, string>(ranks.map((r: any) => [r.crUuid, r.rank]));
    return rows.map(row => ({
      moveUuid: row.moveUuid, sourceRankUuid: row.sourceRankUuid, targetRankUuid: row.targetRankUuid,
      sourceRank: labels.get(row.sourceRankUuid) || "Unavailable rank",
      targetRank: labels.get(row.targetRankUuid) || "Unavailable rank",
    }));
  }
  async create(source: string, target: string, actor: string | null) {
    if (!source || !target || source === target) throw new DestinationError("Source and destination must be different company ranks.");
    const db = getDb();
    return db.transaction(async (tx: any) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('promotion-destination-configuration'))`);
      const ranks = await promotionDestinationsService.catalog(tx);
      if (![source, target].every(id => ranks.some(r => r.crUuid === id))) {
        throw new DestinationError("Both ranks must be active, applicable company base ranks.");
      }
      const rows = await this.rows(tx);
      if (rows.some(row => row.sourceRankUuid === source && row.targetRankUuid === target)) {
        throw new DestinationError("This directional additional move already exists.");
      }
      // Reverse moves are explicit exceptions, not edges in the acyclic hierarchy.
      const [created] = await tx.insert(admPromotionAdditionalMovesV2).values({
        moveUuid: randomUUID(), sourceRankUuid: source, targetRankUuid: target,
        createdByUuid: actor, updatedByUuid: actor,
      }).returning();
      return created;
    });
  }
  async remove(moveUuid: string, actor: string | null) {
    const db = getDb();
    return db.transaction(async (tx: any) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('promotion-destination-configuration'))`);
      const row = (await this.rows(tx)).find(row => row.moveUuid === moveUuid);
      if (!row) return false;
      await tx.update(admPromotionAdditionalMovesV2).set({ isDeleted: true, updatedAt: new Date(), updatedByUuid: actor })
        .where(eq(admPromotionAdditionalMovesV2.moveUuid, moveUuid));
      return true;
    });
  }
}
export const promotionAdditionalMovesService = new PromotionAdditionalMovesService();
