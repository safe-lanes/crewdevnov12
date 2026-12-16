import { and, count, desc, eq, ilike, ne, or, sql, type SQL } from "drizzle-orm";
import { appCrewPendingChanges, type CrewPendingChange, type InsertCrewPendingChange } from "../../../shared/v2/crew-app/schema";
import { crewMembersV2 } from "../../../shared/v2/crew-pool/schema";
import type { ListSubmissionsQuery } from "../../../shared/v2/crew-app/types";
import { getDb } from "../db";

export interface Reviewer {
  uuid: string;
  name: string | null;
}

export interface PendingChangeWithCrew {
  change: CrewPendingChange;
  firstName: string | null;
  familyName: string | null;
  empNo: string | null;
}

const notDeleted = eq(appCrewPendingChanges.isDeleted, false);
/** LIKE wildcards typed by the user are searched for as plain text. */
const contains = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

export const pendingChangesRepository = {
  async insert(values: InsertCrewPendingChange): Promise<CrewPendingChange> {
    const [row] = await getDb().insert(appCrewPendingChanges).values(values).returning();
    return row;
  },

  async findByOperation(crewUuid: string, operationUuid: string): Promise<CrewPendingChange | undefined> {
    const [row] = await getDb()
      .select()
      .from(appCrewPendingChanges)
      .where(and(eq(appCrewPendingChanges.crewUuid, crewUuid), eq(appCrewPendingChanges.operationUuid, operationUuid)))
      .limit(1);
    return row;
  },

  async findByUuid(pendingUuid: string): Promise<CrewPendingChange | undefined> {
    const [row] = await getDb()
      .select().from(appCrewPendingChanges)
      .where(and(eq(appCrewPendingChanges.pendingUuid, pendingUuid), notDeleted)).limit(1);
    return row;
  },

  /** Locks the row until the transaction ends, so two reviewers cannot decide at the same time. */
  async lockByUuid(pendingUuid: string): Promise<CrewPendingChange | undefined> {
    const [row] = await getDb()
      .select().from(appCrewPendingChanges)
      .where(and(eq(appCrewPendingChanges.pendingUuid, pendingUuid), notDeleted)).limit(1).for("update");
    return row;
  },

  async countPending(crewUuid: string): Promise<number> {
    const [row] = await getDb()
      .select({ total: count() }).from(appCrewPendingChanges)
      .where(and(eq(appCrewPendingChanges.crewUuid, crewUuid), eq(appCrewPendingChanges.status, "pending"), notDeleted));
    return row.total;
  },

  /** The crew member's own submissions: everything still waiting, then the latest decided ones. */
  async listForCrew(crewUuid: string, limit: number): Promise<CrewPendingChange[]> {
    return getDb()
      .select().from(appCrewPendingChanges)
      .where(and(eq(appCrewPendingChanges.crewUuid, crewUuid), ne(appCrewPendingChanges.status, "withdrawn"), notDeleted))
      .orderBy(sql`(${appCrewPendingChanges.status} = 'pending') DESC`, desc(appCrewPendingChanges.submittedAt))
      .limit(limit);
  },

  async listForOffice(query: ListSubmissionsQuery, pageSize: number): Promise<{ rows: PendingChangeWithCrew[]; total: number }> {
    const conditions: Array<SQL | undefined> = [eq(appCrewPendingChanges.status, query.status), notDeleted];
    if (query.section) conditions.push(eq(appCrewPendingChanges.section, query.section));
    if (query.search) {
      const text = contains(query.search);
      conditions.push(
        or(
          ilike(crewMembersV2.empNo, text),
          ilike(sql`concat_ws(' ', ${crewMembersV2.firstName}, ${crewMembersV2.familyName})`, text),
        ),
      );
    }
    const where = and(...conditions);
    const joined = eq(appCrewPendingChanges.crewUuid, crewMembersV2.crewUuid);
    const [rows, [{ total }]] = await Promise.all([
      getDb()
        .select({
          change: appCrewPendingChanges,
          firstName: crewMembersV2.firstName,
          familyName: crewMembersV2.familyName,
          empNo: crewMembersV2.empNo,
        })
        .from(appCrewPendingChanges).leftJoin(crewMembersV2, joined).where(where)
        .orderBy(desc(appCrewPendingChanges.submittedAt), desc(appCrewPendingChanges.id))
        .limit(pageSize).offset((query.page - 1) * pageSize),
      getDb().select({ total: count() }).from(appCrewPendingChanges).leftJoin(crewMembersV2, joined).where(where),
    ]);
    return { rows, total };
  },

  /** Closes a submission that is still waiting; undefined when somebody else already did. */
  async close(
    pendingUuid: string,
    status: "approved" | "rejected" | "withdrawn",
    by: Reviewer,
    reason: string | null = null,
  ): Promise<CrewPendingChange | undefined> {
    const reviewed = status !== "withdrawn";
    const [row] = await getDb()
      .update(appCrewPendingChanges)
      .set({
        status,
        rejectionReason: reason,
        reviewedByUuid: reviewed ? by.uuid : null,
        reviewedByName: reviewed ? by.name : null,
        reviewedAt: reviewed ? new Date() : null,
        updatedByUuid: by.uuid,
        updatedAt: new Date(),
      })
      .where(and(eq(appCrewPendingChanges.pendingUuid, pendingUuid), eq(appCrewPendingChanges.status, "pending")))
      .returning();
    return row;
  },
};
