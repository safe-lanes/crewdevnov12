import { eq, and, inArray } from "drizzle-orm";
import { getDb } from "../../db";
import { apprAppraiserCommentsV2 } from "../../../../shared/v2/appraisals/schema";
import type { ApprAppraiserCommentV2 } from "../../../../shared/v2/appraisals/types";
import type { AppraisalSectionChanges } from "../../../../shared/v2/appraisals/appraisalChanges";
import { syncChildRows, textField, type ChildTableConfig } from "./childRowSync";
import { keepSavedRank, liveAppraiserCommentColumns } from "../../shared/ranks/liveAppraisalPromotionRankColumns";

// A transaction (tx) or the default connection.
type Executor = any;

const ROWS: ChildTableConfig = {
  table: apprAppraiserCommentsV2,
  uuidKey: "appraiserCommentUuid",
  shown: { shownRank: liveAppraiserCommentColumns.rank },
  fields: [
    textField("name"),
    // Re-saving the name shown now keeps it exactly as saved (Rank ID conversion).
    {
      column: "rank",
      from: ["rank"],
      normalize: (row, current, shown) =>
        (keepSavedRank(row.rank || null, shown?.shownRank, current?.rank) as string | null) || null,
    },
    textField("comment"),
  ],
};

export class ApprAppraiserCommentsRepository {
  async findByAppraisalUuids(appraisalUuids: string[]): Promise<Map<string, ApprAppraiserCommentV2[]>> {
    if (appraisalUuids.length === 0) return new Map();
    const db = getDb();
    const rows = await db
      .select(liveAppraiserCommentColumns)
      .from(apprAppraiserCommentsV2)
      .where(and(
        inArray(apprAppraiserCommentsV2.appraisalUuid, appraisalUuids),
        eq(apprAppraiserCommentsV2.isDeleted, false)
      ))
      .orderBy(apprAppraiserCommentsV2.sortOrder);
    const map = new Map<string, ApprAppraiserCommentV2[]>();
    for (const row of rows) {
      if (!map.has(row.appraisalUuid)) map.set(row.appraisalUuid, []);
      map.get(row.appraisalUuid)!.push(row);
    }
    return map;
  }

  // The whole section (create, stage submits): rows matched by uuid, live rows
  // missing from `rows` are soft-deleted, unchanged rows are not written.
  async syncForAppraisal(appraisalUuid: string, rows: any[], auditUserUuid?: string, executor: Executor = getDb()): Promise<number> {
    return syncChildRows(executor, ROWS, appraisalUuid, { rows }, "replace", auditUserUuid);
  }

  // A save-draft change set: only the given rows and deletions are written.
  async applyChanges(appraisalUuid: string, changes: AppraisalSectionChanges, auditUserUuid?: string, executor: Executor = getDb()): Promise<number> {
    return syncChildRows(executor, ROWS, appraisalUuid, changes, "patch", auditUserUuid);
  }
}
