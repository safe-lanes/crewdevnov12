import { eq, and, desc, inArray } from "drizzle-orm";
import { getDb } from "../../db";
import { rhCrewRecordsV2 } from "../../../../shared/v2/rest-hours/schema";
import type {
  RhCrewRecordV2,
  InsertRhCrewRecordV2,
} from "../../../../shared/v2/rest-hours/types";
import { liveRhCrewRecordColumns } from "../../shared/ranks/liveRestHoursRankColumns";
import { v4 as uuidv4 } from "uuid";

export class CrewRecordsRepository {
  async findAll(filters?: {
    vesselId?: string;
    vesselIds?: string[];
    crewMemberId?: string;
    monthValue?: string;
    monthValues?: string[];
  }): Promise<RhCrewRecordV2[]> {
    const db = getDb();
    let conditions = [eq(rhCrewRecordsV2.isDeleted, false)];

    if (filters?.vesselId) {
      conditions.push(eq(rhCrewRecordsV2.vesselId, filters.vesselId));
    }
    if (filters?.vesselIds && filters.vesselIds.length > 0) {
      conditions.push(inArray(rhCrewRecordsV2.vesselId, filters.vesselIds));
    }
    if (filters?.crewMemberId) {
      conditions.push(eq(rhCrewRecordsV2.crewMemberId, filters.crewMemberId));
    }
    if (filters?.monthValue) {
      conditions.push(eq(rhCrewRecordsV2.monthValue, filters.monthValue));
    }
    if (filters?.monthValues && filters.monthValues.length > 0) {
      conditions.push(inArray(rhCrewRecordsV2.monthValue, filters.monthValues));
    }

    const results = await db
      .select(liveRhCrewRecordColumns)
      .from(rhCrewRecordsV2)
      .where(and(...conditions))
      .orderBy(desc(rhCrewRecordsV2.createdAt));

    return results;
  }

  async findByUuid(rhCrewRecordUuid: string): Promise<RhCrewRecordV2 | undefined> {
    const db = getDb();
    const results = await db
      .select(liveRhCrewRecordColumns)
      .from(rhCrewRecordsV2)
      .where(
        and(
          eq(rhCrewRecordsV2.rhCrewRecordUuid, rhCrewRecordUuid),
          eq(rhCrewRecordsV2.isDeleted, false)
        )
      );
    return results[0];
  }

  async create(
    data: Omit<InsertRhCrewRecordV2, "rhCrewRecordUuid">
  ): Promise<RhCrewRecordV2> {
    const db = getDb();
    const results = await db
      .insert(rhCrewRecordsV2)
      .values({
        ...data,
        rhCrewRecordUuid: uuidv4(),
      })
      .returning(liveRhCrewRecordColumns);
    return results[0];
  }

  async update(
    rhCrewRecordUuid: string,
    data: Partial<InsertRhCrewRecordV2>
  ): Promise<RhCrewRecordV2 | undefined> {
    const db = getDb();
    const results = await db
      .update(rhCrewRecordsV2)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(rhCrewRecordsV2.rhCrewRecordUuid, rhCrewRecordUuid))
      .returning(liveRhCrewRecordColumns);
    return results[0];
  }

  async softDelete(rhCrewRecordUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db
      .update(rhCrewRecordsV2)
      .set({
        isDeleted: true,
        updatedAt: new Date(),
      })
      .where(eq(rhCrewRecordsV2.rhCrewRecordUuid, rhCrewRecordUuid))
      .returning();
    return results.length > 0;
  }
}
