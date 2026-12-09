import { eq, and, inArray, desc, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { promotionReviewsV2 } from "../../../../shared/v2/promotions/schema";
import type { PromotionReviewV2, InsertPromotionReviewV2 } from "../../../../shared/v2/promotions/types";
import { promotionReviewUuid } from "../utils/reviewUuid";
import { captureChange } from "../../sync/changeCapture";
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

  // Writes. `executor` is a transaction (tx) or the default connection. Each
  // written row is reported to the sync change capture on the same executor
  // (PRD-07); the actor is the row's created_by / updated_by.
  async create(data: Omit<InsertPromotionReviewV2, "reviewUuid">, executor: any = getDb()): Promise<PromotionReviewV2> {
    // The uuid comes from crew + target rank (PRD-01), so the office and a
    // vessel that each create this review make the same row. If it already
    // exists (live or soft-deleted) nothing is inserted; report it as the
    // same unique violation the crew+rank index gives.
    const results = await executor
      .insert(promotionReviewsV2)
      .values({ ...data, reviewUuid: promotionReviewUuid(data.crewMemberId, data.promotionToRank) })
      .onConflictDoNothing({ target: promotionReviewsV2.reviewUuid })
      .returning();
    const row = results[0];
    if (!row) {
      throw Object.assign(new Error("Promotion review already exists for this crew member and rank"), { code: "23505" });
    }
    await captureChange(executor, {
      table: promotionReviewsV2, rowUuid: row?.reviewUuid, oldRow: null, newRow: row,
      actorUuid: (data as any).createdByUuid ?? null,
    });
    return row;
  }

  async update(reviewUuid: string, data: Partial<InsertPromotionReviewV2>, executor: any = getDb()): Promise<PromotionReviewV2 | undefined> {
    const old = await this.findLive(reviewUuid, executor);
    if (!old) return undefined;
    const results = await executor
      .update(promotionReviewsV2)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(promotionReviewsV2.id, old.id))
      .returning();
    await captureChange(executor, {
      table: promotionReviewsV2, rowUuid: reviewUuid, oldRow: old, newRow: results[0],
      actorUuid: (data as any).updatedByUuid ?? null,
    });
    return results[0];
  }

  // Crew and target rank of every deleted review. Auto-create skips these
  // pairs, so a deleted review is not made again with a new uuid (PRD-12).
  async findDeletedKeys(executor: any = getDb()): Promise<Array<{ crewMemberId: string; promotionToRank: string }>> {
    return executor
      .select({ crewMemberId: promotionReviewsV2.crewMemberId, promotionToRank: promotionReviewsV2.promotionToRank })
      .from(promotionReviewsV2)
      .where(eq(promotionReviewsV2.isDeleted, true));
  }

  // The review row only; the service deletes the child rows in the same
  // transaction (PRD-12).
  async softDelete(reviewUuid: string, auditUserUuid: string | null = null, executor: any = getDb()): Promise<boolean> {
    const old = await this.findLive(reviewUuid, executor);
    if (!old) return false;
    const results = await executor
      .update(promotionReviewsV2)
      .set({ isDeleted: true, updatedAt: new Date(), ...(auditUserUuid ? { updatedByUuid: auditUserUuid } : {}) })
      .where(eq(promotionReviewsV2.id, old.id))
      .returning();
    await captureChange(executor, {
      table: promotionReviewsV2, rowUuid: reviewUuid, oldRow: old, newRow: results[0], actorUuid: auditUserUuid,
    });
    return results.length > 0;
  }

  // The live review as stored, read on the executor of the write that follows.
  private async findLive(reviewUuid: string, executor: any): Promise<PromotionReviewV2 | undefined> {
    const rows = await executor
      .select()
      .from(promotionReviewsV2)
      .where(and(eq(promotionReviewsV2.reviewUuid, reviewUuid), eq(promotionReviewsV2.isDeleted, false)));
    return rows[0];
  }
}
