import { eq, and, asc, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { admAvailableRanksV2 } from "../../../../shared/v2/admin/schema";
import type { AdmAvailableRankV2, InsertAdmAvailableRankV2 } from "../../../../shared/v2/admin/types";
import { v4 as uuidv4 } from "uuid";
import { applyAuditUser } from "../utils/auditUser";

export class AvailableRanksRepository {
  async findAll(): Promise<AdmAvailableRankV2[]> {
    const db = getDb();
    return db
      .select()
      .from(admAvailableRanksV2)
      .where(eq(admAvailableRanksV2.isDeleted, false))
      .orderBy(asc(admAvailableRanksV2.sortOrder));
  }

  async findAllIncludingDeleted(): Promise<AdmAvailableRankV2[]> {
    const db = getDb();
    return db
      .select()
      .from(admAvailableRanksV2)
      .orderBy(asc(admAvailableRanksV2.sortOrder));
  }

  async findById(id: number): Promise<AdmAvailableRankV2 | undefined> {
    const db = getDb();
    const results = await db
      .select()
      .from(admAvailableRanksV2)
      .where(and(eq(admAvailableRanksV2.id, id), eq(admAvailableRanksV2.isDeleted, false)));
    return results[0];
  }

  async findByUuid(arUuid: string): Promise<AdmAvailableRankV2 | undefined> {
    const db = getDb();
    const results = await db
      .select()
      .from(admAvailableRanksV2)
      .where(and(eq(admAvailableRanksV2.arUuid, arUuid), eq(admAvailableRanksV2.isDeleted, false)));
    return results[0];
  }

  async create(data: Omit<InsertAdmAvailableRankV2, "arUuid">): Promise<AdmAvailableRankV2> {
    const db = getDb();
    const results = await db
      .insert(admAvailableRanksV2)
      .values({ ...data, arUuid: uuidv4() })
      .returning();
    return results[0];
  }

  async updateById(id: number, data: Partial<InsertAdmAvailableRankV2>): Promise<AdmAvailableRankV2 | undefined> {
    const db = getDb();
    const results = await db
      .update(admAvailableRanksV2)
      .set({ ...data, updatedAt: new Date() })
      .where(and(eq(admAvailableRanksV2.id, id), eq(admAvailableRanksV2.isDeleted, false)))
      .returning();
    return results[0];
  }

  async update(arUuid: string, data: Partial<InsertAdmAvailableRankV2>): Promise<AdmAvailableRankV2 | undefined> {
    const db = getDb();
    const results = await db
      .update(admAvailableRanksV2)
      .set({ ...data, updatedAt: new Date() })
      .where(and(eq(admAvailableRanksV2.arUuid, arUuid), eq(admAvailableRanksV2.isDeleted, false)))
      .returning();
    return results[0];
  }

  /** Earlier labels from rename history (Rank ID conversion). */
  async findRenameHistory(): Promise<{ rankId: string; oldLabel: string }[]> {
    const db = getDb();
    const result = await db.execute(sql`SELECT rank_id, old_label FROM adm_rank_rename_history_v2`);
    return (result.rows as any[]).map((row) => ({ rankId: row.rank_id, oldLabel: row.old_label }));
  }

  /**
   * A label change and its rename history entry in one transaction (Rank ID conversion,
   * Stage 9: saved rank text is no longer rewritten; screens read names live through the
   * saved codes, and earlier labels still find the rank through rename history). The rank
   * row is locked first so the label recorded as replaced is the one actually stored, even
   * if two people save at once.
   */
  async updateByIdWithRename(
    id: number,
    data: Partial<InsertAdmAvailableRankV2>,
    userUuid: string | null,
  ): Promise<AdmAvailableRankV2 | undefined> {
    const db = getDb();
    return db.transaction(async (tx: any) => {
      const match = and(eq(admAvailableRanksV2.id, id), eq(admAvailableRanksV2.isDeleted, false));
      const locked = await tx.select().from(admAvailableRanksV2).where(match).for("update");
      const before: AdmAvailableRankV2 | undefined = locked[0];
      if (!before) return undefined;
      const results = await tx
        .update(admAvailableRanksV2)
        .set({ ...data, updatedAt: new Date() })
        .where(match)
        .returning();
      const after: AdmAvailableRankV2 = results[0];
      const oldLabel = before.label?.trim() ? before.label : before.name;
      if (!before.rankId?.trim() || !after.label?.trim() || !oldLabel?.trim() || after.label === oldLabel) {
        return after;
      }
      // One rename at a time per company database (as before).
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('apply_rank_rename'))`);
      await tx.execute(
        sql`INSERT INTO adm_rank_rename_history_v2 (rank_id, old_label, new_label, renamed_by_uuid)
            VALUES (${before.rankId}, ${oldLabel}, ${after.label}, ${userUuid})`,
      );
      return after;
    });
  }

  async softDeleteById(id: number): Promise<boolean> {
    const db = getDb();
    const results = await db
      .update(admAvailableRanksV2)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(and(eq(admAvailableRanksV2.id, id), eq(admAvailableRanksV2.isDeleted, false)))
      .returning();
    return results.length > 0;
  }

  async softDelete(arUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db
      .update(admAvailableRanksV2)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(and(eq(admAvailableRanksV2.arUuid, arUuid), eq(admAvailableRanksV2.isDeleted, false)))
      .returning();
    return results.length > 0;
  }

  async softDeleteAll(): Promise<boolean> {
    const db = getDb();
    const results = await db
      .update(admAvailableRanksV2)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(admAvailableRanksV2.isDeleted, false))
      .returning();
    return results.length > 0;
  }

  async updateSortOrders(orders: { id: number; sortOrder: number }[], auditUserUuid: string | null = null): Promise<boolean> {
    const db = getDb();
    for (const { id, sortOrder } of orders) {
      await db
        .update(admAvailableRanksV2)
        .set(applyAuditUser({ sortOrder, auditUserUuid }))
        .where(and(eq(admAvailableRanksV2.id, id), eq(admAvailableRanksV2.isDeleted, false)));
    }
    return true;
  }
}
