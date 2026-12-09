import { eq, and, desc } from "drizzle-orm";
import { getDb } from "../../db";
import { rhDailyRecordsV2 } from "../../../../shared/v2/rest-hours/schema";
import type {
  RhDailyRecordV2,
  InsertRhDailyRecordV2,
} from "../../../../shared/v2/rest-hours/types";
import { liveRhDailyRecordColumns, rankMatches } from "../../shared/ranks/liveRestHoursRankColumns";
import { rhDailyMonthRankUuid } from "../utils/rhUuid";
import { insertOnNaturalKey } from "../utils/naturalKeyInsert";
import { captureChange } from "../../sync/changeCapture";
import { actorOf, capturedUpdate, inTx, lockByUuid, readWithColumns } from "../../sync/capturedWrite";

export class DailyRecordsRepository {
  async findAll(filters?: {
    vesselId?: string;
    crewMemberId?: string;
    monthYear?: string;
  }, tx?: any): Promise<RhDailyRecordV2[]> {
    const db = tx ?? getDb();
    let conditions = [eq(rhDailyRecordsV2.isDeleted, false)];

    if (filters?.vesselId) {
      conditions.push(eq(rhDailyRecordsV2.vesselId, filters.vesselId));
    }
    if (filters?.crewMemberId) {
      conditions.push(eq(rhDailyRecordsV2.crewMemberId, filters.crewMemberId));
    }
    if (filters?.monthYear) {
      conditions.push(eq(rhDailyRecordsV2.monthYear, filters.monthYear));
    }

    const results = await db
      .select(liveRhDailyRecordColumns)
      .from(rhDailyRecordsV2)
      .where(and(...conditions))
      .orderBy(desc(rhDailyRecordsV2.createdAt));

    return results;
  }

  async findByUuid(rhDailyUuid: string): Promise<RhDailyRecordV2 | undefined> {
    const db = getDb();
    const results = await db
      .select(liveRhDailyRecordColumns)
      .from(rhDailyRecordsV2)
      .where(
        and(
          eq(rhDailyRecordsV2.rhDailyUuid, rhDailyUuid),
          eq(rhDailyRecordsV2.isDeleted, false)
        )
      );
    return results[0];
  }

  // All rank-period records for a crew/vessel/month, ordered chronologically by
  // their applicability window (full-month / null window first). In the common
  // non-promotion case this returns a single record.
  async findAllByKey(
    crewMemberId: string,
    vesselId: string,
    monthYear: string, tx?: any): Promise<RhDailyRecordV2[]> {
    const db = tx ?? getDb();
    const results = await db
      .select(liveRhDailyRecordColumns)
      .from(rhDailyRecordsV2)
      .where(
        and(
          eq(rhDailyRecordsV2.crewMemberId, crewMemberId),
          eq(rhDailyRecordsV2.vesselId, vesselId),
          eq(rhDailyRecordsV2.monthYear, monthYear),
          eq(rhDailyRecordsV2.isDeleted, false)
        )
      );
    return results.sort(
      (a: RhDailyRecordV2, b: RhDailyRecordV2) =>
        (a.applicableFrom ?? '').localeCompare(b.applicableFrom ?? '')
    );
  }

  // Single "active" record for a crew/vessel/month. With no split (the common
  // case) there is exactly one record and this is byte-identical to before. When
  // a promotion has split the month, the latest rank period is returned so legacy
  // single-record callers see the current rank. When `rank` is supplied and a
  // split exists, the record for that specific rank period is returned so each
  // rank row in the UI edits its own window.
  async findByKey(
    crewMemberId: string,
    vesselId: string,
    monthYear: string,
    rank?: string
  ): Promise<RhDailyRecordV2 | undefined> {
    const all = await this.findAllByKey(crewMemberId, vesselId, monthYear);
    if (all.length <= 1) return all[0];
    if (rank) {
      // Name as saved (as today) or as shown now (Rank ID conversion, Stage 5).
      const byRank = all.filter((r: RhDailyRecordV2) => rankMatches(r, rank));
      if (byRank.length > 0) return byRank[byRank.length - 1];
    }
    const fullMonth = all.find((r: RhDailyRecordV2) => !r.applicableFrom && !r.applicableTo);
    if (fullMonth) return fullMonth;
    return all[all.length - 1];
  }

  async create(
    data: Omit<InsertRhDailyRecordV2, "rhDailyUuid">, tx?: any): Promise<RhDailyRecordV2> {
    // The id comes from the key (G18), so the office and a ship that each make
    // this crew-month give the same row the same uuid, and the unique index (live
    // rows only, 0291) decides: a second create updates the live row.
    const uuid = rhDailyMonthRankUuid(data.vesselId, data.crewMemberId, data.monthYear, data.rank);
    return inTx(tx, async (db) => {
      // The row as it was (it may exist and be updated or revived): needed for the capture.
      const old = await lockByUuid(db, rhDailyRecordsV2, "rhDailyUuid", uuid);
      const row = await insertOnNaturalKey(db, rhDailyRecordsV2, {
        uuidColumn: "rhDailyUuid",
        uuid,
        keyColumns: ["crewMemberId", "vesselId", "monthYear", "rank"],
        values: data,
      });
      await captureChange(db, {
        table: rhDailyRecordsV2, rowUuid: row.rhDailyUuid, oldRow: old ?? null, newRow: row,
        actorUuid: actorOf(data),
      });
      // Capture saw the saved row; the caller gets the rank as shown now (Rank Master).
      return (await readWithColumns<RhDailyRecordV2>(
        db, rhDailyRecordsV2, "rhDailyUuid", row.rhDailyUuid, liveRhDailyRecordColumns, row,
      )) as RhDailyRecordV2;
    });
  }

  async update(
    rhDailyUuid: string,
    data: Partial<InsertRhDailyRecordV2>, tx?: any): Promise<RhDailyRecordV2 | undefined> {
    return capturedUpdate<RhDailyRecordV2>(
      tx, rhDailyRecordsV2, "rhDailyUuid", rhDailyUuid, { ...data, updatedAt: new Date() },
      undefined, undefined, liveRhDailyRecordColumns);
  }

  async softDelete(rhDailyUuid: string, tx?: any): Promise<boolean> {
    const row = await capturedUpdate(
      tx, rhDailyRecordsV2, "rhDailyUuid", rhDailyUuid, { isDeleted: true, updatedAt: new Date() });
    return !!row;
  }
}
