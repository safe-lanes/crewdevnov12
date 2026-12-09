import { z } from "zod";
import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { getDb } from "../../db";
import { appraisalResultsV2 } from "../../../../shared/v2/appraisals/schema";
import type { ReportHandler, ReportHandlerContext } from "../types";
import type { ReportColumn } from "../../../../shared/v2/reports/types";
import { dateExpr, dateFilter, numericExpr, vesselMatchCond, vesselNameExpr, vesselScopeCond } from "./_shared";
import { getRankNameGroup } from "../../../../shared/crew-mapping";
import { liveAppraisalResultColumns } from "../../shared/ranks/liveAppraisalPromotionRankColumns";

// Base-rank comparison: strips a trailing "_<number>" variant suffix and
// matches case-insensitively against the selected rank + known synonyms.
const baseRankExpr = sql`LOWER(TRIM(regexp_replace(COALESCE(${appraisalResultsV2.seafarersRank}, ''), '_[0-9]+$', '')))`;
// Rank ID conversion, Stage 8: the rank as shown now, and a match on the selected rank's
// Rank Master code (a row without a saved code is resolved from its name; a position number
// such as AB_2 belongs to its rank, as above). Saved names still match as before.
const rankLive = liveAppraisalResultColumns.seafarersRank;
const rankCodeExpr = sql`coalesce(${appraisalResultsV2.seafarersRankCode}, resolve_rank_code(${appraisalResultsV2.seafarersRank}))`;
const rankGroupCond = (rank: string): SQL => {
  const names = getRankNameGroup(rank);
  return sql`(${baseRankExpr} IN (${sql.join(names.map((n) => sql`${n}`), sql`, `)}) OR ${rankCodeExpr} = resolve_rank_code(${rank}::text))`;
};

const apprDate = dateExpr(appraisalResultsV2.appraisalDate);

// appraisal_results_v2.vessel holds a master_vessels UUID (current writes) or
// a vessel name (older / synced rows); always show and sort by the name.
const apprVesselName = vesselNameExpr(appraisalResultsV2.vessel);

// Ship users see only appraisals on their own vessels. Returns null when a
// Ship user has no vessels, so the report returns nothing (fail closed).
// Office users and dev requests without a token are unrestricted.
function shipScopeConds(ctx: ReportHandlerContext): SQL[] | null {
  const actor = ctx.actor;
  if (!actor?.vesselUser) return [];
  if (actor.vessels.length === 0) return null;
  return [vesselScopeCond(appraisalResultsV2.vessel, actor.vessels)];
}

// ============================================================
// appr-pending : status not in (completed, approved, closed).
// ============================================================
const pendingFilters = z
  .object({
    vessel: z.string().trim().min(1).optional(),
    rank: z.string().trim().min(1).optional(),
  })
  .strict();

const pendingCols: ReportColumn[] = [
  { key: "name", label: "Name", type: "text" },
  { key: "rank", label: "Rank", type: "text" },
  { key: "vessel", label: "Vessel", type: "text" },
  { key: "appraisalDate", label: "Appraisal Date", type: "date", width: 140 },
  { key: "status", label: "Status", type: "status", width: 130 },
];

export const apprPendingReport: ReportHandler<z.infer<typeof pendingFilters>> = {
  reportId: "appr-pending",
  title: "Pending Appraisals",
  columns: pendingCols,
  filterSchema: pendingFilters,
  async run(filters, ctx) {
    const scope = shipScopeConds(ctx);
    if (!scope) return { total: 0, rows: [] };
    const db = getDb();
    const conds: SQL[] = [
      eq(appraisalResultsV2.isDeleted, false),
      sql`LOWER(COALESCE(${appraisalResultsV2.status}, '')) NOT IN ('completed', 'approved', 'closed', 'final')`,
      ...scope,
    ];
    if (filters.vessel) conds.push(vesselMatchCond(appraisalResultsV2.vessel, filters.vessel));
    if (filters.rank) conds.push(rankGroupCond(filters.rank));
    const where = and(...conds);

    const totalRes = await db.select({ c: sql<number>`count(*)` }).from(appraisalResultsV2).where(where);
    const total = Number(totalRes[0]?.c ?? 0);

    const sortMap: Record<string, PgColumn | SQL> = {
      name: appraisalResultsV2.seafarersName,
      rank: rankLive,
      vessel: apprVesselName,
      appraisalDate: apprDate,
      status: appraisalResultsV2.status,
    };
    const sortKey = ctx.sort?.key ?? "appraisalDate";
    const order = (ctx.sort?.direction === "desc" ? desc : asc)(sortMap[sortKey] ?? sortMap.appraisalDate);

    const rows = await db
      .select({
        name: appraisalResultsV2.seafarersName,
        rank: rankLive,
        vessel: apprVesselName,
        appraisalDate: appraisalResultsV2.appraisalDate,
        status: appraisalResultsV2.status,
      })
      .from(appraisalResultsV2)
      .where(where)
      .orderBy(order, asc(appraisalResultsV2.appraisalUuid))
      .limit(ctx.pageSize)
      .offset((ctx.page - 1) * ctx.pageSize);

    return {
      total,
      rows: rows.map((r: (typeof rows)[number]) => ({
        name: r.name ?? null,
        rank: r.rank ?? null,
        vessel: r.vessel ?? null,
        appraisalDate: r.appraisalDate ?? null,
        status: r.status ?? null,
      })),
    };
  },
};

// ============================================================
// appr-scores-summary : avg ratings grouped by rank.
// ============================================================
const scoresFilters = z
  .object({
    rank: z.string().trim().min(1).optional(),
    dateFrom: dateFilter,
    dateTo: dateFilter,
  })
  .strict();

const scoresCols: ReportColumn[] = [
  { key: "rank", label: "Rank", type: "text" },
  { key: "count", label: "Appraisals", type: "number", align: "right", width: 120 },
  { key: "avgOverall", label: "Avg Overall", type: "number", align: "right", width: 120 },
  { key: "avgCompetence", label: "Avg Competence", type: "number", align: "right", width: 150 },
  { key: "avgBehavioral", label: "Avg Behavioural", type: "number", align: "right", width: 150 },
];

// Grouped by the rank as shown now (Stage 8): names saved differently for the same rank are
// counted together; position numbers (AB_2) stay separate rows as before.
const rankExpr = sql<string>`COALESCE(NULLIF(TRIM(${rankLive}), ''), '—')`;
const countExpr = sql<number>`COUNT(*)`;
// Ratings are text; a value that is not a plain number counts as no rating.
const avgOverallExpr = sql<number>`ROUND(AVG(${numericExpr(appraisalResultsV2.overallRating)}), 2)`;
const avgCompetenceExpr = sql<number>`ROUND(AVG(${numericExpr(appraisalResultsV2.competenceRating)}), 2)`;
const avgBehavioralExpr = sql<number>`ROUND(AVG(${numericExpr(appraisalResultsV2.behavioralRating)}), 2)`;
const totalGroupsExpr = sql<number>`COUNT(*) OVER ()`;

export const apprScoresSummaryReport: ReportHandler<z.infer<typeof scoresFilters>> = {
  reportId: "appr-scores-summary",
  title: "Appraisal Scores Summary",
  columns: scoresCols,
  filterSchema: scoresFilters,
  async run(filters, ctx) {
    const scope = shipScopeConds(ctx);
    if (!scope) return { total: 0, rows: [] };
    const db = getDb();
    const conds: SQL[] = [eq(appraisalResultsV2.isDeleted, false), ...scope];
    if (filters.rank) conds.push(rankGroupCond(filters.rank));
    if (filters.dateFrom) conds.push(sql`${apprDate} >= ${filters.dateFrom}::date`);
    if (filters.dateTo) conds.push(sql`${apprDate} <= ${filters.dateTo}::date`);
    const where = and(...conds);

    const sortKey = ctx.sort?.key ?? "rank";
    const orderFn = ctx.sort?.direction === "desc" ? desc : asc;
    const orderExpr =
      sortKey === "count" ? orderFn(countExpr)
      : sortKey === "avgOverall" ? orderFn(avgOverallExpr)
      : sortKey === "avgCompetence" ? orderFn(avgCompetenceExpr)
      : sortKey === "avgBehavioral" ? orderFn(avgBehavioralExpr)
      : orderFn(rankExpr);

    const rows = await db
      .select({
        rank: rankExpr,
        count: countExpr,
        avgOverall: avgOverallExpr,
        avgCompetence: avgCompetenceExpr,
        avgBehavioral: avgBehavioralExpr,
        totalGroups: totalGroupsExpr,
      })
      .from(appraisalResultsV2)
      .where(where)
      .groupBy(rankExpr)
      .orderBy(orderExpr)
      .limit(ctx.pageSize)
      .offset((ctx.page - 1) * ctx.pageSize);

    const total = Number(rows[0]?.totalGroups ?? 0);
    return {
      total,
      rows: rows.map((r: (typeof rows)[number]) => ({
        rank: r.rank,
        count: Number(r.count),
        avgOverall: r.avgOverall == null ? null : Number(r.avgOverall),
        avgCompetence: r.avgCompetence == null ? null : Number(r.avgCompetence),
        avgBehavioral: r.avgBehavioral == null ? null : Number(r.avgBehavioral),
      })),
    };
  },
};
