import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { aliasedTable } from "drizzle-orm/alias";
import { getDb } from "../../db";
import {
  crewMembersV2,
  crewSeaService,
} from "../../../../shared/v2/crew-pool/schema";
import {
  masterNationalities,
  masterVessels,
  masterVesselTypes,
} from "../../../../shared/schema";
import { vesselPlanningV2 } from "../../../../shared/v2/vessel/schema";
import { dashboardService } from "../../crew-pool/services/dashboardService";
import {
  companyTrainingsService,
  formsService,
  promotionHierarchiesService,
  rankGroupsService,
  vesselRevisionsService,
} from "../../admin/services";
import {
  isCrewCurrentlyOnboardInVessels,
  PromotionsAccessError,
  type PromotionsActorPermissions,
} from "../accessControl";

export interface PromotionCandidateRow {
  crewUuid: string;
  empNo: string;
  employeeId: string | null;
  firstName: string | null;
  middleName: string | null;
  familyName: string | null;
  age: number | null;
  nationalityName: string | null;
  presentRank: string | null;
  status: string | null;
  vesselUuid: string | null;
  vesselName: string | null;
  seaServiceVesselTypes: string[];
}

export interface PromotionRankGroupConfigResponse {
  configuredRanks: string[];
  ageRequirementsByRank: Record<string, { ageMin?: number; ageMax?: number }>;
  checklistConfigByRank: Record<
    string,
    { minChecklistVerifications: number; minChecklistCompletionPercent: number }
  >;
  rankGroups: Array<{
    rankGroupId: number;
    ranks: string[];
    a2Config: Record<string, any> | null;
  }>;
  pinnedA2Config: Record<string, any> | null;
  isLockForm: boolean;
}

export interface PromotionCandidateContextResponse {
  crewUuid: string;
  empNo: string;
  presentRank: string | null;
  age: number | null;
  dob?: string | null;
  licenses: Array<{
    id?: string | number | null;
    name?: string | null;
    licenseType?: string | null;
    certificateName?: string | null;
    certificateDocument?: string | null;
    entryId?: string | null;
    masterLicenseId?: string | null;
  }>;
  experience: {
    rank: number | null;
    company: number | null;
    tankers: number | null;
  } | null;
  rankExperienceByVesselType: Record<string, number>;
  seaService: Array<{
    id?: string;
    vesselName?: string;
    vesselType?: string;
    deadweight?: string | number;
    engineType?: string;
    enginePower?: string;
    engineTypePower?: string;
    isActive?: boolean;
    fromDate?: string;
    toDate?: string;
    period?: string;
    duration?: string;
    rank?: string;
  }>;
}

const KNOWN_A2_CONFIG_FIELDS = [
  "higherLicenseIds",
  "ageMin",
  "ageMax",
  "experienceMonths",
  "minRecommendations",
  "minChecklistVerifications",
  "minChecklistCompletionPercent",
  "otherCriteria",
  "cesTests",
] as const;

const MONTH_MAP: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
};

export function calculateAgeFromDob(dob: string | null | undefined): number | null {
  if (!dob || dob === "-") return null;
  let birthDate: Date | null = null;
  const trimmed = String(dob).trim();
  const parts = trimmed.split("-");
  if (parts.length === 3 && !Number.isNaN(Number(parts[0]))) {
    const day = parseInt(parts[0], 10);
    const month = MONTH_MAP[parts[1]];
    const year = parseInt(parts[2], 10);
    if (!Number.isNaN(day) && month !== undefined && !Number.isNaN(year)) {
      birthDate = new Date(year, month, day);
    }
  }
  if (!birthDate) {
    birthDate = new Date(trimmed);
  }
  if (!birthDate || Number.isNaN(birthDate.getTime())) {
    return null;
  }
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age;
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (raw == null) return fallback;
  if (typeof raw === "string") {
    if (!raw.trim()) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

function extractKnownA2Config(raw: unknown): Record<string, any> | null {
  const parsed = parseJsonSafe<any>(raw, null);
  if (!parsed || typeof parsed !== "object") return null;
  const candidate = parsed.promotionA2 ?? parsed;
  if (!candidate || typeof candidate !== "object") return null;
  if (KNOWN_A2_CONFIG_FIELDS.some((field) => field in candidate)) {
    return candidate as Record<string, any>;
  }
  return null;
}

function parseRanksList(raw: unknown): string[] {
  const parsed = parseJsonSafe<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((r): r is string => typeof r === "string" && r.trim().length > 0);
}

export const promotionLookupsService = {
  async listCandidates(actor: PromotionsActorPermissions): Promise<PromotionCandidateRow[]> {
    const db = getDb();
    let onboardByCrewUuid: Map<string, { vesselUuid: string; vesselName: string | null }> | null = null;

    if (actor.isShipUser) {
      if (!actor.vesselScope.length) return [];
      const onboardRows = (
        await db.execute(sql`
          SELECT DISTINCT ON (ca.crew_uuid)
            ca.crew_uuid,
            ca.vessel_uuid,
            mv.vessel AS vessel_name
          FROM crew_assignments ca
          LEFT JOIN master_vessels mv ON mv.vessel_uuid = ca.vessel_uuid
          WHERE ca.vessel_uuid IN (${sql.join(actor.vesselScope.map((v) => sql`${v}`), sql`,`)})
            AND COALESCE(ca.is_deleted, false) = false
            AND ca.is_current = true
            AND ca.assignment_type = 'OnBoard'
            AND (ca.sign_off_date IS NULL OR ca.sign_off_date = '')
          ORDER BY ca.crew_uuid, ca.created_at DESC
        `)
      ).rows as Array<{ crew_uuid: string; vessel_uuid: string; vessel_name: string | null }>;

      if (onboardRows.length === 0) return [];
      onboardByCrewUuid = new Map();
      for (const row of onboardRows) {
        onboardByCrewUuid.set(row.crew_uuid, {
          vesselUuid: row.vessel_uuid,
          vesselName: row.vessel_name ?? null,
        });
      }
    }

    const conditions: any[] = [
      eq(crewMembersV2.isDeleted, false),
      isNull(crewMembersV2.archivedAt),
    ];
    if (onboardByCrewUuid) {
      conditions.push(inArray(crewMembersV2.crewUuid, Array.from(onboardByCrewUuid.keys())));
    }

    const rows = await db
      .select({
        crewUuid: crewMembersV2.crewUuid,
        empNo: crewMembersV2.empNo,
        employeeId: crewMembersV2.employeeId,
        firstName: crewMembersV2.firstName,
        middleName: crewMembersV2.middleName,
        familyName: crewMembersV2.familyName,
        dob: crewMembersV2.dob,
        nationalityName: masterNationalities.nationality,
        presentRank: crewMembersV2.presentRank,
        status: crewMembersV2.status,
        vesselUuid: vesselPlanningV2.vesselUuid,
        vesselName: masterVessels.vessel,
      })
      .from(crewMembersV2)
      .leftJoin(masterNationalities, eq(crewMembersV2.nationalityUuid, masterNationalities.natUuid))
      .leftJoin(
        vesselPlanningV2,
        and(
          eq(vesselPlanningV2.crewUuid, crewMembersV2.crewUuid),
          eq(vesselPlanningV2.isDeleted, false),
          eq(vesselPlanningV2.isArchived, false),
        ),
      )
      .leftJoin(masterVessels, eq(vesselPlanningV2.vesselUuid, masterVessels.vesselUuid))
      .where(and(...conditions))
      .orderBy(desc(crewMembersV2.createdAt));

    const uniqueByEmpNo = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const key = row.empNo || row.crewUuid;
      if (!uniqueByEmpNo.has(key)) {
        uniqueByEmpNo.set(key, row);
      }
    }
    const deduped = Array.from(uniqueByEmpNo.values());
    const crewUuids = deduped.map((c) => c.crewUuid).filter(Boolean);

    const seaTypesByCrew = new Map<string, Set<string>>();
    if (crewUuids.length > 0) {
      const mvtByUuid = masterVesselTypes;
      const mvtByName = aliasedTable(masterVesselTypes, "promo_sea_mvt_by_name");
      const seaRows = await db
        .select({
          crewUuid: crewSeaService.crewUuid,
          vesselTypeName: sql<string>`COALESCE(${mvtByUuid.vesselType}, ${mvtByName.vesselType})`,
        })
        .from(crewSeaService)
        .leftJoin(mvtByUuid, eq(crewSeaService.vesselTypeUuid, mvtByUuid.vtUuid))
        .leftJoin(
          mvtByName,
          sql`LOWER(TRIM(${crewSeaService.vesselTypeUuid})) = LOWER(TRIM(${mvtByName.vesselType}))`,
        )
        .where(
          and(
            inArray(crewSeaService.crewUuid, crewUuids),
            eq(crewSeaService.isDeleted, false),
          ),
        );

      for (const s of seaRows) {
        if (!s.crewUuid || !s.vesselTypeName) continue;
        let set = seaTypesByCrew.get(s.crewUuid);
        if (!set) {
          set = new Set<string>();
          seaTypesByCrew.set(s.crewUuid, set);
        }
        set.add(s.vesselTypeName);
      }
    }

    return deduped.map((row) => {
      const onboardInfo = onboardByCrewUuid?.get(row.crewUuid);
      const resolvedVesselUuid = onboardInfo?.vesselUuid ?? row.vesselUuid ?? null;
      const resolvedVesselName = onboardInfo?.vesselName ?? row.vesselName ?? null;
      return {
        crewUuid: row.crewUuid,
        empNo: row.empNo,
        employeeId: row.employeeId ?? null,
        firstName: row.firstName ?? null,
        middleName: row.middleName ?? null,
        familyName: row.familyName ?? null,
        age: calculateAgeFromDob(row.dob),
        nationalityName: row.nationalityName ?? null,
        presentRank: row.presentRank ?? null,
        status: row.status ?? null,
        vesselUuid: resolvedVesselUuid,
        vesselName: resolvedVesselName,
        seaServiceVesselTypes: Array.from(seaTypesByCrew.get(row.crewUuid) ?? []),
      };
    });
  },

  async getRankGroupConfig(pinnedVersionId?: number | null): Promise<PromotionRankGroupConfigResponse> {
    const empty: PromotionRankGroupConfigResponse = {
      configuredRanks: [],
      ageRequirementsByRank: {},
      checklistConfigByRank: {},
      rankGroups: [],
      pinnedA2Config: null,
      isLockForm: false,
    };

    const allForms = await formsService.getAll(false);
    const promotionReviewForm = allForms.find((f) => f.name === "Promotion Review Form");
    if (!promotionReviewForm) return empty;

    const formRankGroups = (await rankGroupsService.getByFormId(promotionReviewForm.id, false)).filter(
      (rg) => !rg.archivedAt,
    );
    const formVersions = await formsService.getVersionsByFormId(promotionReviewForm.id);

    const configuredRankSet = new Set<string>();
    const ageRequirementsByRank: Record<string, { ageMin?: number; ageMax?: number }> = {};
    const checklistConfigByRank: Record<
      string,
      { minChecklistVerifications: number; minChecklistCompletionPercent: number }
    > = {};
    const rankGroups: PromotionRankGroupConfigResponse["rankGroups"] = [];

    for (const rg of formRankGroups) {
      const ranks = parseRanksList(rg.ranks);
      for (const r of ranks) configuredRankSet.add(r);

      // Prefer latest released form version for this rank group, falling back to legacy rg.configuration.
      const released = formVersions.filter(
        (v) => v.rankGroupId === rg.id && v.status === "released" && v.configuration,
      );
      let effectiveA2: Record<string, any> | null = null;
      if (released.length > 0) {
        const latest = released.reduce((max, v) => {
          const vNo = parseInt(String(v.versionNo ?? ""), 10);
          const maxNo = parseInt(String(max.versionNo ?? ""), 10);
          if (!Number.isNaN(vNo) && !Number.isNaN(maxNo) && vNo !== maxNo) {
            return vNo > maxNo ? v : max;
          }
          const vAt = v.releasedAt ? new Date(v.releasedAt).getTime() : 0;
          const maxAt = max.releasedAt ? new Date(max.releasedAt).getTime() : 0;
          return vAt > maxAt ? v : max;
        }, released[0]);
        effectiveA2 = extractKnownA2Config(latest.configuration);
      }
      if (!effectiveA2) {
        effectiveA2 = extractKnownA2Config(rg.configuration);
      }

      rankGroups.push({
        rankGroupId: rg.id,
        ranks,
        a2Config: effectiveA2,
      });

      if (effectiveA2) {
        if (effectiveA2.ageMin || effectiveA2.ageMax) {
          for (const rank of ranks) {
            ageRequirementsByRank[rank] = {
              ...(effectiveA2.ageMin ? { ageMin: Number(effectiveA2.ageMin) } : {}),
              ...(effectiveA2.ageMax ? { ageMax: Number(effectiveA2.ageMax) } : {}),
            };
          }
        }
        const minVer = Number(effectiveA2.minChecklistVerifications);
        const minPct = Number(effectiveA2.minChecklistCompletionPercent);
        const entry = {
          minChecklistVerifications: Number.isFinite(minVer) && minVer > 0 ? minVer : 1,
          minChecklistCompletionPercent: Number.isFinite(minPct) && minPct > 0 ? minPct : 100,
        };
        for (const rank of ranks) {
          checklistConfigByRank[rank] = entry;
        }
      }
    }

    let pinnedA2Config: Record<string, any> | null = null;
    if (pinnedVersionId && Number.isFinite(pinnedVersionId)) {
      const matchingVersion = formVersions.find((v) => v.id === pinnedVersionId);
      if (matchingVersion) {
        pinnedA2Config = extractKnownA2Config(matchingVersion.configuration);
        if (!pinnedA2Config) {
          try {
            const cfg = await formsService.getVersionConfiguration(pinnedVersionId);
            pinnedA2Config = extractKnownA2Config(cfg?.rankGroupConfig);
          } catch {
            pinnedA2Config = null;
          }
        }
      }
    }

    return {
      configuredRanks: Array.from(configuredRankSet),
      ageRequirementsByRank,
      checklistConfigByRank,
      rankGroups,
      pinnedA2Config,
      isLockForm: Boolean((promotionReviewForm as any)?.isLockForm),
    };
  },

  async getCandidateContext(
    actor: PromotionsActorPermissions,
    empNo: string,
  ): Promise<PromotionCandidateContextResponse | null> {
    if (actor.isShipUser) {
      const allowed = await isCrewCurrentlyOnboardInVessels(getDb(), empNo, actor.vesselScope);
      if (!allowed) {
        throw new PromotionsAccessError(
          403,
          "Vessel users can only access promotion data for crew currently onboard their assigned vessel.",
        );
      }
    }

    const db = getDb();
    const crewRows = await db
      .select({
        crewUuid: crewMembersV2.crewUuid,
        empNo: crewMembersV2.empNo,
        presentRank: crewMembersV2.presentRank,
        dob: crewMembersV2.dob,
      })
      .from(crewMembersV2)
      .where(and(eq(crewMembersV2.empNo, empNo), eq(crewMembersV2.isDeleted, false)))
      .limit(1);

    const crew = crewRows[0];
    if (!crew) return null;

    const canViewA1 = actor.sections.A1.view;
    const canViewA2 = actor.sections.A2.view;
    const canViewChecklist = actor.checklist.checklist.view;

    const dashboard =
      canViewA2 || canViewChecklist
        ? await dashboardService.getDashboardSummary(crew.crewUuid)
        : null;

    const licenses =
      canViewA2 && Array.isArray((dashboard as any)?.licenses)
        ? (dashboard as any).licenses.map((lic: any) => ({
            id: lic?.id ?? null,
            name: lic?.name ?? null,
            licenseType: lic?.licenseType ?? null,
            certificateName: lic?.certificateName ?? null,
            certificateDocument: lic?.certificateDocument ?? null,
            entryId: lic?.entryId ?? null,
            masterLicenseId: lic?.masterLicenseId ?? null,
          }))
        : [];

    const experience =
      canViewA2 && dashboard?.experience
        ? {
            rank: dashboard.experience.rank ?? null,
            company: dashboard.experience.company ?? null,
            tankers: dashboard.experience.tankers ?? null,
          }
        : null;

    const rankExperienceByVesselType =
      canViewA2 && dashboard?.rankExperienceByVesselType
        ? dashboard.rankExperienceByVesselType
        : {};

    const seaService =
      canViewChecklist && Array.isArray((dashboard as any)?.seaService)
        ? (dashboard as any).seaService.map((entry: any) => ({
            id: entry?.id,
            vesselName: entry?.vesselName ?? entry?.vessel,
            vesselType: entry?.vesselType,
            deadweight: entry?.deadweight,
            engineType: entry?.engineType,
            enginePower: entry?.enginePower,
            engineTypePower: entry?.engineTypePower,
            isActive: entry?.isActive,
            fromDate: entry?.fromDate ?? entry?.from,
            toDate: entry?.toDate ?? entry?.to,
            period: entry?.period,
            duration: entry?.duration,
            rank: entry?.rank,
          }))
        : [];

    const result: PromotionCandidateContextResponse = {
      crewUuid: crew.crewUuid,
      empNo: crew.empNo,
      presentRank: crew.presentRank ?? null,
      age: calculateAgeFromDob(crew.dob),
      ...(canViewA1 ? { dob: crew.dob ?? null } : {}),
      licenses,
      experience,
      rankExperienceByVesselType,
      seaService,
    };

    return result;
  },

  async getHierarchies() {
    return promotionHierarchiesService.getAll();
  },

  async getCompanyTrainings(): Promise<Array<{ id: number; trainingLabel: string }>> {
    const trainings = await companyTrainingsService.getAll();
    return trainings.map((t) => ({
      id: t.id,
      trainingLabel: t.trainingLabel,
    }));
  },

  async getVesselRanks(
    actor: PromotionsActorPermissions,
    vesselUuid: string,
  ): Promise<Array<{ displayRole: string }>> {
    if (actor.isShipUser && !actor.vesselScope.includes(vesselUuid)) {
      throw new PromotionsAccessError(
        403,
        "You do not have permission to access positions for this vessel.",
      );
    }
    const ranks = await vesselRevisionsService.getRanksByVesselId(vesselUuid);
    return ranks.map((r: any) => ({
      displayRole: String(r?.displayRole ?? ""),
    }));
  },
};
