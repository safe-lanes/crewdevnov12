import { eq, and, desc, like, or, isNull, sql } from "drizzle-orm";
import { liveCrewMemberColumns } from "../../shared/ranks/liveCrewRankColumns";
import { getDb } from "../../db";
import { crewMembersV2 } from "../../../../shared/v2/crew-pool/schema";
import type {
  CrewMemberV2,
  InsertCrewMemberV2,
} from "../../../../shared/v2/crew-pool/types";
import { v4 as uuidv4 } from "uuid";

import {personalColumns} from "../personalReadScope";
export class CrewMembersRepository {
  async findAll(filters?: {
    status?: string;
    isActive?: boolean;
    search?: string;
  }): Promise<CrewMemberV2[]> {
    const db = getDb();
    let conditions = [
      eq(crewMembersV2.isDeleted, false),
      isNull(crewMembersV2.archivedAt),
    ];

    if (filters?.status) {
      conditions.push(eq(crewMembersV2.status, filters.status));
    }
    if (filters?.isActive !== undefined) {
      conditions.push(eq(crewMembersV2.isActive, filters.isActive));
    }
    if(filters?.search)conditions.push(sql`(
      lower(${crewMembersV2.firstName}) LIKE ${`%${filters.search.toLowerCase()}%`} OR
      lower(${crewMembersV2.familyName}) LIKE ${`%${filters.search.toLowerCase()}%`} OR
      lower(${crewMembersV2.empNo}) LIKE ${`%${filters.search.toLowerCase()}%`} OR
      lower(${crewMembersV2.employeeId}) LIKE ${`%${filters.search.toLowerCase()}%`})`);

    let query = db
      .select({ ...personalColumns(crewMembersV2), presentRank: liveCrewMemberColumns.presentRank, rankAppliedFor: liveCrewMemberColumns.rankAppliedFor })
      .from(crewMembersV2)
      .where(and(...conditions))
      .orderBy(desc(crewMembersV2.createdAt));

    const results = await query;

    return results;
  }

  async findById(id: number): Promise<CrewMemberV2 | undefined> {
    const db = getDb();
    const results = await db
      .select({ ...personalColumns(crewMembersV2), presentRank: liveCrewMemberColumns.presentRank, rankAppliedFor: liveCrewMemberColumns.rankAppliedFor })
      .from(crewMembersV2)
      .where(
        and(eq(crewMembersV2.id, id), eq(crewMembersV2.isDeleted, false))
      );
    return results[0];
  }

  async findByUuid(crewUuid: string): Promise<CrewMemberV2 | undefined> {
    const db = getDb();
    const results = await db
      .select({ ...personalColumns(crewMembersV2), presentRank: liveCrewMemberColumns.presentRank, rankAppliedFor: liveCrewMemberColumns.rankAppliedFor })
      .from(crewMembersV2)
      .where(
        and(
          eq(crewMembersV2.crewUuid, crewUuid),
          eq(crewMembersV2.isDeleted, false)
        )
      );
    return results[0];
  }

  async findByEmpNo(empNo: string): Promise<CrewMemberV2 | undefined> {
    const db = getDb();
    const results = await db
      .select({ ...personalColumns(crewMembersV2), presentRank: liveCrewMemberColumns.presentRank, rankAppliedFor: liveCrewMemberColumns.rankAppliedFor })
      .from(crewMembersV2)
      .where(
        and(eq(crewMembersV2.empNo, empNo), eq(crewMembersV2.isDeleted, false))
      );
    return results[0];
  }

  async create(
    data: Omit<InsertCrewMemberV2, "crewUuid">
  ): Promise<CrewMemberV2> {
    const db = getDb();
    const results = await db
      .insert(crewMembersV2)
      .values({
        ...data,
        crewUuid: uuidv4(),
      })
      .returning(personalColumns(crewMembersV2));
    return results[0];
  }

  async update(
    crewUuid: string,
    data: Partial<InsertCrewMemberV2>
  ): Promise<CrewMemberV2 | undefined> {
    const db = getDb();
    const results = await db
      .update(crewMembersV2)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(crewMembersV2.crewUuid, crewUuid))
      .returning(personalColumns(crewMembersV2));
    return results[0];
  }

  async updateById(
    id: number,
    data: Partial<InsertCrewMemberV2>
  ): Promise<CrewMemberV2 | undefined> {
    const db = getDb();
    const results = await db
      .update(crewMembersV2)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(crewMembersV2.id, id))
      .returning(personalColumns(crewMembersV2));
    return results[0];
  }

  async softDelete(crewUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db
      .update(crewMembersV2)
      .set({
        isDeleted: true,
        archivedAt: new Date(),
        isActive: false,
        updatedAt: new Date(),
      })
      .where(eq(crewMembersV2.crewUuid, crewUuid))
      .returning();
    return results.length > 0;
  }

  async softDeleteById(id: number): Promise<boolean> {
    const db = getDb();
    const results = await db
      .update(crewMembersV2)
      .set({
        isDeleted: true,
        archivedAt: new Date(),
        isActive: false,
        updatedAt: new Date(),
      })
      .where(eq(crewMembersV2.id, id))
      .returning();
    return results.length > 0;
  }

  async archive(crewUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db
      .update(crewMembersV2)
      .set({
        archivedAt: new Date(),
        isActive: false,
        updatedAt: new Date(),
      })
      .where(eq(crewMembersV2.crewUuid, crewUuid))
      .returning();
    return results.length > 0;
  }

  async unarchive(crewUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db
      .update(crewMembersV2)
      .set({
        archivedAt: null,
        isActive: true,
        updatedAt: new Date(),
      })
      .where(eq(crewMembersV2.crewUuid, crewUuid))
      .returning();
    return results.length > 0;
  }
}
