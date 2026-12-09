import { eq, and, notInArray, asc } from "drizzle-orm";
import { getDb } from "../../db";
import { daPersonnelTestedV2 } from "../../../../shared/v2/drugs-alcohol/schema";
import type {
  DaPersonnelTestedV2,
  InsertDaPersonnelTestedV2,
} from "../../../../shared/v2/drugs-alcohol/schema";
import { liveDaPersonnelTestedColumns } from "../../shared/ranks/liveRestHoursRankColumns";
import { v4 as uuidv4 } from "uuid";

export class PersonnelTestedRepository {
  async findByTestRecordUuid(testRecordUuid: string): Promise<DaPersonnelTestedV2[]> {
    const db = getDb();
    return db
      .select(liveDaPersonnelTestedColumns)
      .from(daPersonnelTestedV2)
      .where(
        and(
          eq(daPersonnelTestedV2.testRecordUuid, testRecordUuid),
          eq(daPersonnelTestedV2.isDeleted, false)
        )
      )
      .orderBy(asc(daPersonnelTestedV2.sortOrder));
  }

  async findByUuid(ptUuid: string): Promise<DaPersonnelTestedV2 | null> {
    const db = getDb();
    const results = await db
      .select(liveDaPersonnelTestedColumns)
      .from(daPersonnelTestedV2)
      .where(
        and(
          eq(daPersonnelTestedV2.ptUuid, ptUuid),
          eq(daPersonnelTestedV2.isDeleted, false)
        )
      );
    return results[0] || null;
  }

  async create(data: Omit<InsertDaPersonnelTestedV2, "ptUuid">): Promise<DaPersonnelTestedV2> {
    const db = getDb();
    const results = await db
      .insert(daPersonnelTestedV2)
      .values({
        ...data,
        ptUuid: uuidv4(),
      })
      .returning(liveDaPersonnelTestedColumns);
    return results[0];
  }

  async updateByUuid(ptUuid: string, data: Partial<InsertDaPersonnelTestedV2>): Promise<DaPersonnelTestedV2> {
    const db = getDb();
    const results = await db
      .update(daPersonnelTestedV2)
      .set({ ...data, updatedAt: new Date() })
      .where(
        and(
          eq(daPersonnelTestedV2.ptUuid, ptUuid),
          eq(daPersonnelTestedV2.isDeleted, false)
        )
      )
      .returning(liveDaPersonnelTestedColumns);
    return results[0];
  }

  async softDeleteByTestRecordUuid(testRecordUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db
      .update(daPersonnelTestedV2)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(
        and(
          eq(daPersonnelTestedV2.testRecordUuid, testRecordUuid),
          eq(daPersonnelTestedV2.isDeleted, false)
        )
      )
      .returning();
    return results.length > 0;
  }

  async softDeleteExcluding(testRecordUuid: string, keepUuids: string[]): Promise<boolean> {
    const db = getDb();
    const conditions = [
      eq(daPersonnelTestedV2.testRecordUuid, testRecordUuid),
      eq(daPersonnelTestedV2.isDeleted, false),
    ];
    if (keepUuids.length > 0) {
      conditions.push(notInArray(daPersonnelTestedV2.ptUuid, keepUuids));
    }
    const results = await db
      .update(daPersonnelTestedV2)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(and(...conditions))
      .returning();
    return results.length > 0;
  }
}
