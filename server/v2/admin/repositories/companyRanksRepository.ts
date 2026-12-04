import { eq, and, asc, desc, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { admCompanyRanksV2 } from "../../../../shared/v2/admin/schema";
import { liveCompanyRankColumns } from "../../shared/ranks/liveRankColumns";
import { resolveRankCodes } from "../../shared/ranks/rankDirectory";
import type { AdmCompanyRankV2, InsertAdmCompanyRankV2 } from "../../../../shared/v2/admin/types";
import { v4 as uuidv4 } from "uuid";

export class CompanyRanksRepository {
  async findAll(): Promise<AdmCompanyRankV2[]> {
    const db = getDb();
    return db
      .select(liveCompanyRankColumns)
      .from(admCompanyRanksV2)
      .where(eq(admCompanyRanksV2.isDeleted, false))
      .orderBy(desc(admCompanyRanksV2.createdAt));
  }

  async findById(id: string): Promise<AdmCompanyRankV2 | undefined> {
    const db = getDb();
    const results = await db
      .select(liveCompanyRankColumns)
      .from(admCompanyRanksV2)
      .where(and(eq(admCompanyRanksV2.id, id), eq(admCompanyRanksV2.isDeleted, false)));
    return results[0];
  }

  async findByUuid(crUuid: string): Promise<AdmCompanyRankV2 | undefined> {
    const db = getDb();
    const results = await db
      .select(liveCompanyRankColumns)
      .from(admCompanyRanksV2)
      .where(and(eq(admCompanyRanksV2.crUuid, crUuid), eq(admCompanyRanksV2.isDeleted, false)));
    return results[0];
  }

  async findByName(rankName: string): Promise<AdmCompanyRankV2 | undefined> {
    const db = getDb();
    // Rank ID conversion: find the rank by its Rank Master code (any current or earlier
    // name of the rank works); the saved-name match below is kept for unmatched names.
    const code = (await resolveRankCodes([rankName], db)).get(rankName);
    if (code) {
      const byCode = await db
        .select(liveCompanyRankColumns)
        .from(admCompanyRanksV2)
        .where(and(eq(admCompanyRanksV2.rankId, code), eq(admCompanyRanksV2.isDeleted, false)))
        .orderBy(asc(admCompanyRanksV2.isRoleRow));
      if (byCode[0]) return byCode[0];
    }
    const results = await db
      .select(liveCompanyRankColumns)
      .from(admCompanyRanksV2)
      .where(and(eq(admCompanyRanksV2.rank, rankName), eq(admCompanyRanksV2.isDeleted, false)));
    return results[0];
  }

  async create(data: Omit<InsertAdmCompanyRankV2, "crUuid">): Promise<AdmCompanyRankV2> {
    const db = getDb();
    const results = await db
      .insert(admCompanyRanksV2)
      .values({ ...data, crUuid: uuidv4() })
      .returning();
    return results[0];
  }

  async updateById(id: string, data: Partial<InsertAdmCompanyRankV2>): Promise<AdmCompanyRankV2 | undefined> {
    const db = getDb();
    const results = await db
      .update(admCompanyRanksV2)
      .set({ ...data, updatedAt: new Date() })
      .where(and(eq(admCompanyRanksV2.id, id), eq(admCompanyRanksV2.isDeleted, false)))
      .returning();
    return results[0];
  }

  async softDeleteById(id: string): Promise<boolean> {
    const db = getDb();
    const results = await db
      .update(admCompanyRanksV2)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(and(eq(admCompanyRanksV2.id, id), eq(admCompanyRanksV2.isDeleted, false)))
      .returning();
    return results.length > 0;
  }

  async saveAll(ranks: InsertAdmCompanyRankV2[]): Promise<AdmCompanyRankV2[]> {
    const db = getDb();
    return db.transaction(async (tx: any) => {
      // Company editor payloads may omit crUuid. A normal catalog save must
      // not regenerate identities referenced by promotion destinations.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('promotion-destination-configuration'))`);
      const previous = await tx.select().from(admCompanyRanksV2);
      const uuids = new Map<string, string>(previous.map((rank: any) => [rank.id, rank.crUuid]));
      const ranksWithUuids = ranks.map(rank => ({
        ...rank, crUuid: uuids.get(rank.id) || rank.crUuid || uuidv4(),
      }));
      await tx.delete(admCompanyRanksV2);
      if (!ranksWithUuids.length) return [];
      return tx.insert(admCompanyRanksV2).values(ranksWithUuids).returning();
    });
  }
}
