import { z } from "zod";
import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { getDb } from "../../db";
import { crewMembersV2 } from "../../../../shared/v2/crew-pool/schema";
import { promotionReviewsV2, promoExecutionLedgerV2 } from "../../../../shared/v2/promotions/schema";
import { admPromotionHierarchiesV2 } from "../../../../shared/v2/admin/schema";
import { livePromotionHierarchyColumns } from "../../shared/ranks/liveRankColumns";
import { livePromotionReviewColumns } from "../../shared/ranks/liveAppraisalPromotionRankColumns";
import { liveRankSql } from "../../shared/ranks/liveTrainingAccountsRankColumns";
import type { ReportHandler } from "../types";
import type { ReportColumn } from "../../../../shared/v2/reports/types";
import { dateExpr, dateFilter, fullNameExpr, rankFilterExpr } from "./_shared";
import { promotionDestinationsService } from "../../promotions/services/promotionDestinationsService";
import { legacyPromotionSource, promotionRankKey } from "../../../../shared/promotion-destinations";

const nameExpr = fullNameExpr(crewMembersV2.firstName, crewMembersV2.middleName, crewMembersV2.familyName);

// Ranks shown now (Rank ID conversion, Stage 8). Display only: saved names are unchanged.
const promotedRankLive = livePromotionReviewColumns.promotionToRank;
const fromRankLive = liveRankSql(promoExecutionLedgerV2.fromRank, promoExecutionLedgerV2.fromRankCode);

// ============================================================
// promo-approved-ytd : executed (completed) promotions.
// ============================================================
const promoFilters = z
  .object({
    rank: z.string().trim().min(1).optional(),
    dateFrom: dateFilter,
    dateTo: dateFilter,
  })
  .strict();

const promoCols: ReportColumn[] = [
  { key: "empNo", label: "Crew ID", type: "text", width: 110 },
  { key: "name", label: "Crew Name", type: "text" },
  { key: "presentRank", label: "Present Rank", type: "text" },
  { key: "promotedRank", label: "Promoted Rank", type: "text" },
  { key: "promotionDate", label: "Promotion Date", type: "date", width: 140 },
  { key: "vesselName", label: "Promotion Vessel", type: "text" },
  { key: "promotionType", label: "Promotion Type", type: "text", width: 180 },
];

const promoDateExpr = dateExpr(promotionReviewsV2.promotionDate);

// Vessel where the crew member was serving on the promotion date, derived
// from company sea-service periods (written automatically at sign-on).
const vesselNameExpr = sql<string>`(
  SELECT css.vessel_name
  FROM crew_sea_service css
  WHERE css.crew_uuid = ${crewMembersV2.crewUuid}
    AND css.is_deleted = false
    AND LOWER(COALESCE(css.service_type, '')) = 'company'
    AND ${dateExpr(sql`css.from_date`)} IS NOT NULL
    AND ${dateExpr(sql`css.from_date`)} <= ${promoDateExpr}
    AND (${dateExpr(sql`css.to_date`)} IS NULL OR ${dateExpr(sql`css.to_date`)} >= ${promoDateExpr})
  ORDER BY ${dateExpr(sql`css.from_date`)} DESC
  LIMIT 1
)`;

const promotionTypeExpr = sql<string>`CASE LOWER(TRIM(COALESCE(${promotionReviewsV2.promotionTiming}, '')))
  WHEN 'on-board' THEN 'Promoted Onboard'
  WHEN 'prior-joining' THEN 'Promoted Prior Joining'
  ELSE '' END`;

// Fallback for legacy executed promotions that predate the execution ledger:
// derive the pre-promotion rank by walking the promotion hierarchy one step
// below the promoted rank — identical to what the Promotions screen shows.
function previousRankFromHierarchy(toRank: string, hierarchies: { rankPath: unknown }[]): string | null {
  for (const h of hierarchies) {
    let rankPath: string[];
    try {
      rankPath = typeof h.rankPath === "string"
        ? JSON.parse(h.rankPath)
        : (Array.isArray(h.rankPath) ? h.rankPath : []);
    } catch {
      rankPath = [];
    }
    const idx = rankPath.indexOf(toRank);
    if (idx > 0) return rankPath[idx - 1];
    if (idx === 0) return null; // most junior rank — nothing below it
  }
  return null;
}

export const promoExecutedReport: ReportHandler<z.infer<typeof promoFilters>> = {
  reportId: "promo-approved-ytd",
  title: "Promotions Executed",
  columns: promoCols,
  filterSchema: promoFilters,
  async run(filters, ctx) {
    const db = getDb();
    const conds: SQL[] = [
      eq(promotionReviewsV2.isDeleted, false),
      sql`LOWER(TRIM(${promotionReviewsV2.status})) = 'completed'`,
      sql`NULLIF(TRIM(COALESCE(${promotionReviewsV2.promotionDate}, '')), '') IS NOT NULL`,
    ];
    if (filters.rank) conds.push(rankFilterExpr(promotionReviewsV2.promotionToRank, promotedRankLive, filters.rank));
    if (filters.dateFrom) conds.push(sql`${promoDateExpr} >= ${filters.dateFrom}::date`);
    if (filters.dateTo) conds.push(sql`${promoDateExpr} <= ${filters.dateTo}::date`);
    const where = and(...conds);

    const totalRes = await db
      .select({ c: sql<number>`count(*)` })
      .from(promotionReviewsV2)
      .where(where);
    const total = Number(totalRes[0]?.c ?? 0);

    const sortMap: Record<string, PgColumn | SQL> = {
      empNo: promotionReviewsV2.crewMemberId,
      name: crewMembersV2.firstName,
      presentRank: fromRankLive,
      promotedRank: promotedRankLive,
      promotionDate: promoDateExpr,
      vesselName: vesselNameExpr,
      promotionType: promotionTypeExpr,
    };
    const sortKey = ctx.sort?.key ?? "promotionDate";
    const sortDir = ctx.sort ? (ctx.sort.direction === "desc" ? desc : asc) : desc;
    const order = sortDir(sortMap[sortKey] ?? sortMap.promotionDate);

    const rows = await db
      .select({
        empNo: promotionReviewsV2.crewMemberId,
        name: nameExpr,
        presentRank: fromRankLive,
        sourceRank: promotionReviewsV2.sourceRank,
        promotedRank: promotedRankLive,
        promotionDate: promotionReviewsV2.promotionDate,
        vesselName: vesselNameExpr,
        promotionType: promotionTypeExpr,
      })
      .from(promotionReviewsV2)
      .leftJoin(crewMembersV2, eq(crewMembersV2.empNo, promotionReviewsV2.crewMemberId))
      .leftJoin(
        promoExecutionLedgerV2,
        and(
          eq(promoExecutionLedgerV2.reviewUuid, promotionReviewsV2.reviewUuid),
          eq(promoExecutionLedgerV2.isDeleted, false),
        ),
      )
      .where(where)
      .orderBy(order, asc(promotionReviewsV2.reviewUuid))
      .limit(ctx.pageSize)
      .offset((ctx.page - 1) * ctx.pageSize);

    // Legacy records completed before the execution ledger existed have no
    // ledger row, so from_rank is null. Fill those from the hierarchy.
    const needsFallback = rows.some(
      (r: (typeof rows)[number]) => !(r.presentRank ?? "").trim() && (r.promotedRank ?? "").trim(),
    );
    const hierarchies = needsFallback
      ? await db
          .select({ rankPath: livePromotionHierarchyColumns.rankPath, rankPriorities: livePromotionHierarchyColumns.rankPriorities })
          .from(admPromotionHierarchiesV2)
          .where(eq(admPromotionHierarchiesV2.isDeleted, false))
      : [];
    const configurations = needsFallback ? await promotionDestinationsService.configurations() : [];
    const branchTargets = new Set<string>(configurations.flatMap(c =>
      [c.primaryRank, c.secondaryRank].filter((r): r is string => !!r).map(promotionRankKey)));

    return {
      total,
      rows: rows.map((r: (typeof rows)[number]) => ({
        empNo: r.empNo ?? null,
        name: r.name ?? null,
        presentRank:
          (r.presentRank ?? "").trim() ||
          (r.sourceRank ?? "").trim() ||
          (needsFallback && (r.promotedRank ?? "").trim()
            ? legacyPromotionSource(r.promotedRank!.trim(), hierarchies, branchTargets)
            : null),
        promotedRank: r.promotedRank ?? null,
        promotionDate: r.promotionDate ?? null,
        vesselName: r.vesselName ?? null,
        promotionType: r.promotionType ?? null,
      })),
    };
  },
};
