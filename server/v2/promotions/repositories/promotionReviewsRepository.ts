import { eq, and, inArray, desc, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { promotionReviewsV2 } from "../../../../shared/v2/promotions/schema";
import type { InsertPromotionReviewV2 } from "../../../../shared/v2/promotions/types";
import { v4 as uuidv4 } from "uuid";
import { livePromotionReviewColumns, type LivePromotionReviewV2 } from "../../shared/ranks/liveAppraisalPromotionRankColumns";
import { rankNameIs } from "../../shared/ranks/liveVesselRankColumns";

export class PromotionReviewsRepository {
  async findAll(): Promise<LivePromotionReviewV2[]> {
    const db = getDb();
    return db
      .select(livePromotionReviewColumns)
      .from(promotionReviewsV2)
      .where(eq(promotionReviewsV2.isDeleted, false))
      .orderBy(desc(promotionReviewsV2.createdAt));
  }

  async findByUuid(reviewUuid: string): Promise<LivePromotionReviewV2 | undefined> {
    const db = getDb();
    const results = await db
      .select(livePromotionReviewColumns)
      .from(promotionReviewsV2)
      .where(and(eq(promotionReviewsV2.reviewUuid, reviewUuid), eq(promotionReviewsV2.isDeleted, false)));
    return results[0];
  }

  async findById(id: number): Promise<LivePromotionReviewV2 | undefined> {
    const db = getDb();
    const results = await db
      .select(livePromotionReviewColumns)
      .from(promotionReviewsV2)
      .where(and(eq(promotionReviewsV2.id, id), eq(promotionReviewsV2.isDeleted, false)));
    return results[0];
  }

  async findByCrewMemberId(crewMemberId: string): Promise<LivePromotionReviewV2[]> {
    const db = getDb();
    return db
      .select(livePromotionReviewColumns)
      .from(promotionReviewsV2)
      .where(and(eq(promotionReviewsV2.crewMemberId, crewMemberId), eq(promotionReviewsV2.isDeleted, false)))
      .orderBy(desc(promotionReviewsV2.createdAt));
  }

  async findByCrewAndRank(crewMemberId: string, promotionToRank: string): Promise<LivePromotionReviewV2 | undefined> {
    const db = getDb();
    const results = await db
      .select(livePromotionReviewColumns)
      .from(promotionReviewsV2)
      .where(and(
        eq(promotionReviewsV2.crewMemberId, crewMemberId),
        rankNameIs(promotionReviewsV2.promotionToRank, promotionReviewsV2.promotionToRankCode, promotionToRank),
        eq(promotionReviewsV2.isDeleted, false)
      ))
      // A review saved with exactly this name wins over one only shown with it now.
      .orderBy(sql`(${promotionReviewsV2.promotionToRank} = ${promotionToRank}) DESC`, promotionReviewsV2.id);
    return results[0];
  }

  async findByUuids(reviewUuids: string[]): Promise<LivePromotionReviewV2[]> {
    if (reviewUuids.length === 0) return [];
    const db = getDb();
    return db
      .select(livePromotionReviewColumns)
      .from(promotionReviewsV2)
      .where(and(inArray(promotionReviewsV2.reviewUuid, reviewUuids), eq(promotionReviewsV2.isDeleted, false)));
  }

  async create(data: Omit<InsertPromotionReviewV2, "reviewUuid">): Promise<LivePromotionReviewV2> {
    const db = getDb();
    const results = await db
      .insert(promotionReviewsV2)
      .values({ ...data, reviewUuid: uuidv4() })
      .returning(livePromotionReviewColumns);
    return results[0];
  }

  async update(reviewUuid: string, data: Partial<InsertPromotionReviewV2>): Promise<LivePromotionReviewV2 | undefined> {
    const db = getDb();
    const results = await db
      .update(promotionReviewsV2)
      .set({ ...data, updatedAt: new Date() })
      .where(and(eq(promotionReviewsV2.reviewUuid, reviewUuid), eq(promotionReviewsV2.isDeleted, false)))
      .returning(livePromotionReviewColumns);
    return results[0];
  }

  async softDelete(reviewUuid: string, auditUserUuid: string | null = null): Promise<boolean> {
    const db = getDb();
    const results = await db
      .update(promotionReviewsV2)
      .set({ isDeleted: true, updatedAt: new Date(), updatedByUuid: auditUserUuid })
      .where(and(eq(promotionReviewsV2.reviewUuid, reviewUuid), eq(promotionReviewsV2.isDeleted, false)))
      .returning(livePromotionReviewColumns);
    return results.length > 0;
  }
}
