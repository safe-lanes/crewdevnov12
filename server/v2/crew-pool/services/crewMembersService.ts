import { eq, and, asc, desc, or, ilike, sql, isNull, isNotNull, inArray, aliasedTable } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import { employmentAfterReactivationOn } from "./employmentStatusSql";
import { generateNextCrewEmpNo } from "./crewNumbering";
import { resolveVisaCountryNames } from "./visaCountryNames";
import { getDb } from "../../db";
import { medicalReadColumns, medicalFitnessVisible, medicalClinicalVisible, medicalDoctorVisitsVisible, doctorVisitsReadCondition, anyMedicalReadCondition, medicalAttachmentProjection, medicalReadState } from "../medicalReadScope";
import {
  liveCrewBriefingColumns,
  liveCrewDebriefingColumns,
  liveCrewMemberColumns,
  liveCrewSeaServiceColumns,
  liveRankText,
} from "../../shared/ranks/liveCrewRankColumns";
import { CrewMembersRepository, crewTerminationsRepository } from "../repositories";
import {
  crewMembersV2,
  crewTerminations,
  crewAssignments,
  crewPersonalDetails,
  crewAddresses,
  crewFamilyInfo,
  crewChildren,
  crewNextOfKin,
  crewDocuments,
  crewDocumentsAttachments,
  crewVisas,
  crewVisasAttachments,
  crewEducation,
  crewEducationAttachments,
  crewLicenses,
  crewLicensesAttachments,
  crewTrainingCourses,
  crewTrainingAttachments,
  crewSeaService,
  crewSeaServiceAttachments,
  crewPreJoiningMedicals,
  crewMedicalAttachments,
  crewDoctorVisits,
  crewDoctorVisitsAttachments,
  crewBriefings,
  crewBriefingAttachments,
  crewDebriefings,
  crewDebriefingAttachments,
  crewVesselTypesApplied,
} from "../../../../shared/v2/crew-pool/schema";
import {
  masterNationalities,
  masterVesselTypes,
  masterVessels,
  masterCountries,
  masterLanguages,
} from "../../../../shared/schema";
import { vesselPlanningV2 } from "../../../../shared/v2/vessel/schema";
import type {
  InsertCrewMemberV2,
  CrewMemberV2,
  InsertCrewPersonalDetails,
  InsertCrewAddress,
  InsertCrewFamilyInfo,
  InsertCrewChild,
  InsertCrewNextOfKin,
  CrewPersonalDetails,
  CrewAddress,
  CrewFamilyInfo,
  CrewChild,
  CrewNextOfKin,
} from "../../../../shared/v2/crew-pool/types";

const crewMembersRepository = new CrewMembersRepository();

interface PaginationMeta {
  total: number;
  limit: number;
  offset: number;
  pages: number;
  currentPage: number;
}

interface CrewFullProfile {
  personalAccess: "Allowed" | "Restricted";
  medicalAccess: { fitness: string; clinical: string; doctorVisits: string };
  crew: CrewMemberV2;
  personalDetails: CrewPersonalDetails | null;
  address: CrewAddress | null;
  familyInfo: CrewFamilyInfo | null;
  children: CrewChild[];
  nextOfKin: CrewNextOfKin | null;
  documents: any[] | "Restricted";
  visas: any[] | "Restricted";
  travelIdAccess?: "Allowed" | "Restricted";
  education: any[] | "Restricted";
  licenses: any[] | "Restricted";
  trainingCourses: any[] | "Restricted";
  trainingCertAccess?: "Allowed" | "Restricted";
  seaService: any[] | "Restricted";
  seaServiceAccess?: "Allowed" | "Restricted";
  medicals: any[];
  doctorVisits: any[];
  briefings: any[] | null;
  debriefings: any[] | null;
  briefingAccess: "Allowed" | "Restricted";
}

import {
  resolveMasterDataUuid,
  resolveNationalityUuid,
  resolveVesselTypeUuid,
} from "./masterDataResolver";

// Helper to extract and apply audit user fields
function applyAuditUser<T extends object>(data: T, isCreate = false): T & { createdByUuid?: string | null; updatedByUuid?: string | null } {
  const auditUserUuid = (data as any).auditUserUuid || null;
  const result = { ...data } as any;
  delete result.auditUserUuid;
  
  if (isCreate) {
    result.createdByUuid = auditUserUuid;
  }
  result.updatedByUuid = auditUserUuid;
  
  return result;
}

import {briefingReadCondition,briefingVisible,briefingReadState} from "../briefingReadScope";
import {personalColumns,personalDetailColumns,personalReadCondition,personalVisible,personalReadState} from "../personalReadScope";
import {travelIdReadCondition,travelIdVisible,travelIdReadState} from "../travelIdReadScope";
import {trainingCertReadCondition,trainingCertVisible,trainingCertReadState} from "../trainingCertReadScope";
import {seaServiceReadCondition,seaServiceVisible,seaServiceReadState} from "../seaServiceReadScope";

export const crewMembersService = {
  async getAll(filters?: {
    status?: string;
    isActive?: boolean;
    search?: string;
  }): Promise<CrewMemberV2[]> {
    return crewMembersRepository.findAll(filters);
  },

  async getAllEnriched(filters?: {
    status?: string;
    isActive?: boolean;
    search?: string;
  }): Promise<any[]> {
    const db = getDb();
    const { vesselPlanningV2 } = await import("../../../../shared/v2/vessel/schema");

    const conditions: any[] = [
      eq(crewMembersV2.isDeleted, false),
      isNull(crewMembersV2.archivedAt),
    ];
    if (filters?.status) {
      conditions.push(eq(crewMembersV2.status, filters.status));
    }
    if (filters?.isActive !== undefined) {
      conditions.push(eq(crewMembersV2.isActive, filters.isActive));
    }
    if(filters?.search) {
      const term=`%${filters.search}%`;
      conditions.push(or(ilike(crewMembersV2.firstName,term),ilike(crewMembersV2.familyName,term),
        ilike(crewMembersV2.empNo,term),ilike(crewMembersV2.employeeId,term)));
    }

    const results = await db
      .select({
        id: crewMembersV2.id,
        crewUuid: crewMembersV2.crewUuid,
        empNo: crewMembersV2.empNo,
        employeeId: crewMembersV2.employeeId,
        firstName: crewMembersV2.firstName,
        middleName: crewMembersV2.middleName,
        familyName: crewMembersV2.familyName,
        gender: personalColumns(crewMembersV2).gender,
        dob: personalColumns(crewMembersV2).dob,
        nationalityUuid: crewMembersV2.nationalityUuid,
        nationalityName: masterNationalities.nationality,
        presentRank: liveRankText.crewPresentRank,
        rankAppliedFor: liveRankText.crewRankAppliedFor,
        status: crewMembersV2.status,
        isActive: crewMembersV2.isActive,
        uploadedPhoto: crewMembersV2.uploadedPhoto,
        vesselTypeUuid: crewMembersV2.vesselTypeUuid,
        availability: crewMembersV2.availability,
        nextAvailability: crewMembersV2.nextAvailability,
        vesselUuid: vesselPlanningV2.vesselUuid,
        vesselName: masterVessels.vessel,
        manningAgentName: crewPersonalDetails.manningAgent,
      })
      .from(crewMembersV2)
      .leftJoin(crewPersonalDetails, eq(crewMembersV2.crewUuid, crewPersonalDetails.crewUuid))
      .leftJoin(masterNationalities, eq(crewMembersV2.nationalityUuid, masterNationalities.natUuid))
      .leftJoin(
        vesselPlanningV2,
        and(
          eq(vesselPlanningV2.crewUuid, crewMembersV2.crewUuid),
          eq(vesselPlanningV2.isDeleted, false),
          eq(vesselPlanningV2.isArchived, false),
        )
      )
      .leftJoin(masterVessels, eq(vesselPlanningV2.vesselUuid, masterVessels.vesselUuid))
      .where(and(...conditions))
      .orderBy(desc(crewMembersV2.createdAt));

    const uniqueByEmpNo = new Map<string, any>();
    for (const row of results) {
      const key = row.empNo || row.crewUuid || String(row.id);
      if (!uniqueByEmpNo.has(key)) {
        uniqueByEmpNo.set(key, row);
      }
    }

    const enriched = Array.from(uniqueByEmpNo.values());

    // Attach the distinct vessel type names from each crew member's complete
    // sea service history (Section A2). A sea service record's vessel type
    // reference may hold either a master vessel type UUID or a plain name, so
    // resolve the name via both joins (mirroring dashboardService.getSeaService).
    const crewUuids = enriched
      .map((crew: any) => crew.crewUuid)
      .filter((uuid: unknown): uuid is string => typeof uuid === "string" && uuid.length > 0);

    if (crewUuids.length > 0) {
      const mvtByUuid = masterVesselTypes;
      const mvtByName = aliasedTable(masterVesselTypes, "sea_mvt_by_name");

      const seaTypeRows = await db
        .select({
          crewUuid: crewSeaService.crewUuid,
          vesselTypeName: sql<string>`COALESCE(${mvtByUuid.vesselType}, ${mvtByName.vesselType})`,
        })
        .from(crewSeaService)
        .leftJoin(mvtByUuid, eq(crewSeaService.vesselTypeUuid, mvtByUuid.vtUuid))
        .leftJoin(
          mvtByName,
          and(
            isNull(mvtByUuid.vtUuid),
            eq(crewSeaService.vesselTypeUuid, mvtByName.vesselType)
          )
        )
        .where(
          and(
            inArray(crewSeaService.crewUuid, crewUuids),
            eq(crewSeaService.isDeleted, false),
            eq(crewSeaService.serviceType, "company")
          )
        );

      const typesByCrew = new Map<string, Set<string>>();
      for (const row of seaTypeRows) {
        const name = typeof row.vesselTypeName === "string" ? row.vesselTypeName.trim() : "";
        if (!row.crewUuid || !name) continue;
        let set = typesByCrew.get(row.crewUuid);
        if (!set) {
          set = new Set<string>();
          typesByCrew.set(row.crewUuid, set);
        }
        set.add(name);
      }

      for (const crew of enriched) {
        const set = crew.crewUuid ? typesByCrew.get(crew.crewUuid) : undefined;
        crew.seaServiceVesselTypes = set ? Array.from(set) : [];
      }
    } else {
      for (const crew of enriched) {
        crew.seaServiceVesselTypes = [];
      }
    }

    return enriched;
  },

  async getById(id: number): Promise<CrewMemberV2> {
    const crew = await crewMembersRepository.findById(id);
    if (!crew) {
      throw new Error(`Crew member not found with id: ${id}`);
    }
    return crew;
  },

  async getByUuid(crewUuid: string): Promise<CrewMemberV2> {
    const crew = await crewMembersRepository.findByUuid(crewUuid);
    if (!crew) {
      throw new Error(`Crew member not found: ${crewUuid}`);
    }
    return crew;
  },

  async getByEmpNo(empNo: string): Promise<CrewMemberV2> {
    const crew = await crewMembersRepository.findByEmpNo(empNo);
    if (!crew) {
      throw new Error(`Crew member not found with employee number: ${empNo}`);
    }
    return crew;
  },

  async create(
    data: Omit<InsertCrewMemberV2, "crewUuid"> & { nationality?: string; vesselType?: string; auditUserUuid?: string | null }
  ): Promise<CrewMemberV2> {
    if (!data.firstName) {
      throw new Error("First name is required");
    }
    
    // Auto-generate empNo if not provided
    let empNo = data.empNo;
    if (!empNo) {
      empNo = await this.generateEmpNo();
    }

    const existing = await crewMembersRepository.findByEmpNo(empNo);
    if (existing) {
      throw new Error(
        `Crew member with employee number ${empNo} already exists`
      );
    }

    // Resolve nationality: Accept "Indian" OR "nat-uuid-123"
    const nationalityInput = data.nationalityUuid || data.nationality;
    const nationalityUuid = await resolveMasterDataUuid(nationalityInput, 'nationality');
    if (nationalityInput && !nationalityUuid) {
      throw new Error(
        `Invalid nationality: "${nationalityInput}". ` +
        `Not found in master_nationalities table.`
      );
    }

    // Resolve vessel type: Accept "Container" OR "vt-uuid-123"
    const vesselTypeInput = data.vesselTypeUuid || data.vesselType;
    const vesselTypeUuid = await resolveMasterDataUuid(vesselTypeInput, 'vesselType');
    if (vesselTypeInput && !vesselTypeUuid) {
      throw new Error(
        `Invalid vessel type: "${vesselTypeInput}". ` +
        `Not found in master_vessel_types table.`
      );
    }

    // Remove non-schema fields and replace with resolved UUIDs
    const { nationality, vesselType, ...cleanData } = data as any;
    
    if (cleanData.employeeId !== undefined && (!cleanData.employeeId || cleanData.employeeId.trim() === '')) {
      cleanData.employeeId = null;
    }

    // Apply audit user fields
    const dataWithAudit = applyAuditUser(cleanData, true);

    return crewMembersRepository.create({
      ...dataWithAudit,
      empNo,
      nationalityUuid,
      vesselTypeUuid,
    });
  },
  
  async generateEmpNo(): Promise<string> {
    return generateNextCrewEmpNo();
  },

  async update(
    crewUuid: string,
    data: Partial<InsertCrewMemberV2> & { nationality?: string; vesselType?: string; auditUserUuid?: string | null }
  ): Promise<CrewMemberV2> {
    const existingCrew = await this.getByUuid(crewUuid);

    if (existingCrew.status?.startsWith('Terminated')) {
      delete (data as any).status;
      delete (data as any).isActive;
    }

    if (data.empNo) {
      const existing = await crewMembersRepository.findByEmpNo(data.empNo);
      if (existing && existing.crewUuid !== crewUuid) {
        throw new Error(
          `Employee number ${data.empNo} is already in use by another crew member`
        );
      }
    }

    // Resolve nationality if provided
    const nationalityInput = data.nationalityUuid || (data as any).nationality;
    if (nationalityInput) {
      const nationalityUuid = await resolveMasterDataUuid(nationalityInput, 'nationality');
      if (!nationalityUuid) {
        throw new Error(
          `Invalid nationality: "${nationalityInput}". Not found in master_nationalities table.`
        );
      }
      data.nationalityUuid = nationalityUuid;
    }

    // Resolve vessel type if provided
    const vesselTypeInput = data.vesselTypeUuid || (data as any).vesselType;
    if (vesselTypeInput) {
      const vesselTypeUuid = await resolveMasterDataUuid(vesselTypeInput, 'vesselType');
      if (!vesselTypeUuid) {
        throw new Error(
          `Invalid vessel type: "${vesselTypeInput}". Not found in master_vessel_types table.`
        );
      }
      data.vesselTypeUuid = vesselTypeUuid;
    }

    // Remove non-schema fields and apply audit user
    const { nationality, vesselType, ...cleanData } = data as any;
    const dataWithAudit = applyAuditUser(cleanData, false);

    const updated = await crewMembersRepository.update(crewUuid, dataWithAudit);
    if (!updated) {
      throw new Error(`Failed to update crew member: ${crewUuid}`);
    }
    return updated;
  },

  async updateById(
    id: number,
    data: Partial<InsertCrewMemberV2> & { nationality?: string; vesselType?: string }
  ): Promise<CrewMemberV2> {
    const existing = await this.getById(id);

    if (data.empNo) {
      const empNoCheck = await crewMembersRepository.findByEmpNo(data.empNo);
      if (empNoCheck && empNoCheck.id !== id) {
        throw new Error(
          `Employee number ${data.empNo} is already in use by another crew member`
        );
      }
    }

    // Resolve nationality if provided
    const nationalityInput = data.nationalityUuid || (data as any).nationality;
    if (nationalityInput) {
      const nationalityUuid = await resolveMasterDataUuid(nationalityInput, 'nationality');
      if (!nationalityUuid) {
        throw new Error(
          `Invalid nationality: "${nationalityInput}". Not found in master_nationalities table.`
        );
      }
      data.nationalityUuid = nationalityUuid;
    }

    // Resolve vessel type if provided
    const vesselTypeInput = data.vesselTypeUuid || (data as any).vesselType;
    if (vesselTypeInput) {
      const vesselTypeUuid = await resolveMasterDataUuid(vesselTypeInput, 'vesselType');
      if (!vesselTypeUuid) {
        throw new Error(
          `Invalid vessel type: "${vesselTypeInput}". Not found in master_vessel_types table.`
        );
      }
      data.vesselTypeUuid = vesselTypeUuid;
    }

    // Remove non-schema fields and apply audit user
    const { nationality, vesselType, ...cleanData } = data as any;
    const dataWithAudit = applyAuditUser(cleanData, false);

    const updated = await crewMembersRepository.updateById(id, dataWithAudit);
    if (!updated) {
      throw new Error(`Failed to update crew member with id: ${id}`);
    }
    return updated;
  },

  async archive(crewUuid: string): Promise<void> {
    await this.getByUuid(crewUuid);
    const success = await crewMembersRepository.softDelete(crewUuid);
    if (!success) {
      throw new Error(`Failed to archive crew member: ${crewUuid}`);
    }
  },

  async archiveById(id: number): Promise<void> {
    await this.getById(id);
    const success = await crewMembersRepository.softDeleteById(id);
    if (!success) {
      throw new Error(`Failed to archive crew member with id: ${id}`);
    }
  },

  async unarchive(crewUuid: string): Promise<void> {
    const success = await crewMembersRepository.unarchive(crewUuid);
    if (!success) {
      throw new Error(`Failed to unarchive crew member: ${crewUuid}`);
    }
  },

  async uploadPhoto(
    crewUuid: string,
    photoPath: string
  ): Promise<CrewMemberV2> {
    return this.update(crewUuid, { uploadedPhoto: photoPath });
  },

  async removePhoto(crewUuid: string): Promise<CrewMemberV2> {
    return this.update(crewUuid, { uploadedPhoto: null });
  },

  /**
   * Get all crew with filters, pagination, and joined assignment data
   * MIGRATED FROM: server/routes.ts legacy crew pool logic
   */
  async getAllWithDetails(filters?: {
    rank?: string;
    nationality?: string;
    status?: string;
    search?: string;
    vesselUuid?: string;
    limit?: number;
    offset?: number;
    /**
     * Explicit view filter from the request:
     *  - 'active'  : exclude status='Terminated' (Crew Database tab)
     *  - 'all'     : include everything
     *  - undefined : honour `filters.status` if present, otherwise behave
     *                like 'active' for backwards-compatible Crew Database UI.
     */
    view?: "active" | "all";
    employmentDate?: string;
  }): Promise<{ data: any[]; pagination: PaginationMeta }> {
    const db = getDb();
    const limit = Math.min(filters?.limit || 5000, 5000);
    const offset = filters?.offset || 0;

    const conditions: any[] = [
      eq(crewMembersV2.isDeleted, false),
      isNull(crewMembersV2.archivedAt),
    ];

    if (filters?.rank) {
      // Exact match on the name as shown (current Rank Master label, position suffix kept)
      // or, as before, on the saved name.
      conditions.push(or(
        sql`${liveRankText.crewPresentRank} = ${filters.rank}`,
        eq(crewMembersV2.presentRank, filters.rank),
      ));
    }

    if (filters?.nationality) {
      conditions.push(eq(crewMembersV2.nationalityUuid, filters.nationality));
    }

    if (filters?.status) {
      conditions.push(eq(crewMembersV2.status, filters.status));
    } else if (filters?.view !== "all") {
      // Crew Database view explicitly excludes Terminated crew; the
      // Terminated tab uses getTerminated(). Pass view='all' to opt out.
      conditions.push(
        or(
          isNull(crewMembersV2.status),
          sql`${crewMembersV2.status} <> 'Terminated'`,
        )!,
      );
    }

    if (filters?.search) {
      const searchTerm = `%${filters.search}%`;
      conditions.push(
        or(
          ilike(crewMembersV2.firstName, searchTerm),
          ilike(crewMembersV2.familyName, searchTerm),
          ilike(crewMembersV2.empNo, searchTerm),
          ilike(crewMembersV2.employeeId, searchTerm)
        )
      );
    }

    const [countResult] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(crewMembersV2)
      .where(and(...conditions));

    const total = countResult?.count || 0;

    const latestAssignment = db
      .selectDistinctOn([crewAssignments.crewUuid], {
        crewUuid: crewAssignments.crewUuid,
        vesselUuid: crewAssignments.vesselUuid,
        signOnDate: crewAssignments.signOnDate,
        reliefDue: crewAssignments.reliefDue,
        contractPeriod: crewAssignments.contractPeriod,
      })
      .from(crewAssignments)
      .where(
        and(
          eq(crewAssignments.isCurrent, true),
          eq(crewAssignments.isDeleted, false)
        )
      )
      .orderBy(crewAssignments.crewUuid, desc(crewAssignments.signOnDate), desc(crewAssignments.id))
      .as('latest_assignment');

    const latestVesselPlanning = db
      .selectDistinctOn([vesselPlanningV2.crewUuid], {
        crewUuid: vesselPlanningV2.crewUuid,
        vpVesselUuid: vesselPlanningV2.vesselUuid,
        contractPeriodMonths: vesselPlanningV2.contractPeriodMonths,
        vpSignOnDate: vesselPlanningV2.signOnDate,
        vpReliefDue: vesselPlanningV2.reliefDue,
      })
      .from(vesselPlanningV2)
      .where(
        and(
          eq(vesselPlanningV2.isArchived, false),
          eq(vesselPlanningV2.isDeleted, false),
          isNotNull(vesselPlanningV2.crewUuid),
          eq(vesselPlanningV2.crewStatus, 'primary')
        )
      )
      .orderBy(vesselPlanningV2.crewUuid, desc(vesselPlanningV2.signOnDate), desc(vesselPlanningV2.id))
      .as('latest_vessel_planning');

    const vpVesselNames = aliasedTable(masterVessels, 'vp_vessel_names');

    const crewPage = db
      .select({ id: crewMembersV2.id })
      .from(crewMembersV2)
      .where(and(...conditions))
      .orderBy(desc(crewMembersV2.createdAt), crewMembersV2.id)
      .limit(limit)
      .offset(offset)
      .as('crew_page');

    const results = await db
      .select({
        crew: { ...personalColumns(crewMembersV2), presentRank: liveCrewMemberColumns.presentRank, rankAppliedFor: liveCrewMemberColumns.rankAppliedFor },
        currentVessel: latestAssignment.vesselUuid,
        signOnDate: latestAssignment.signOnDate,
        reliefDue: latestAssignment.reliefDue,
        contractPeriod: latestAssignment.contractPeriod,
        vpVesselUuid: latestVesselPlanning.vpVesselUuid,
        vpContractPeriodMonths: latestVesselPlanning.contractPeriodMonths,
        vpSignOnDate: latestVesselPlanning.vpSignOnDate,
        vpReliefDue: latestVesselPlanning.vpReliefDue,
        ...(filters?.employmentDate ? {
          employedAfterReactivation: employmentAfterReactivationOn(filters.employmentDate, false),
        } : {}),
        vpVesselName: vpVesselNames.vessel,
        nationality: masterNationalities.nationality,
        vesselType: masterVesselTypes.vesselType,
        currentVesselName: masterVessels.vessel,
        manningAgentName: crewPersonalDetails.manningAgent,
        crewPool: crewPersonalDetails.crewPool,
      })
      .from(crewPage)
      .innerJoin(crewMembersV2, eq(crewMembersV2.id, crewPage.id))
      .leftJoin(
        latestAssignment,
        eq(latestAssignment.crewUuid, crewMembersV2.crewUuid)
      )
      .leftJoin(
        latestVesselPlanning,
        eq(latestVesselPlanning.crewUuid, crewMembersV2.crewUuid)
      )
      .leftJoin(
        masterNationalities,
        eq(crewMembersV2.nationalityUuid, masterNationalities.natUuid)
      )
      .leftJoin(
        masterVesselTypes,
        eq(crewMembersV2.vesselTypeUuid, masterVesselTypes.vtUuid)
      )
      .leftJoin(
        masterVessels,
        eq(latestAssignment.vesselUuid, masterVessels.vesselUuid)
      )
      .leftJoin(
        vpVesselNames,
        eq(latestVesselPlanning.vpVesselUuid, vpVesselNames.vesselUuid)
      )
      .leftJoin(crewPersonalDetails, eq(crewMembersV2.crewUuid, crewPersonalDetails.crewUuid))
      .orderBy(desc(crewMembersV2.createdAt), crewMembersV2.id);

    // Get crew UUIDs from results to fetch previous assignments
    const crewUuids = results.map((r: any) => r.crew.crewUuid).filter(Boolean);
    
    // Fetch previous assignments (most recent where isCurrent=false) for all crew
    const previousAssignmentsMap = new Map<string, any>();
    if (crewUuids.length > 0) {
      // Use a subquery approach: for each crew, get their most recent non-current assignment with vessel name
      const prevAssignments = await db
        .select({
          crewUuid: crewAssignments.crewUuid,
          vesselUuid: crewAssignments.vesselUuid,
          vesselName: masterVessels.vessel,
          signOffDate: crewAssignments.signOffDate,
          reason: crewAssignments.reason,
        })
        .from(crewAssignments)
        .leftJoin(
          masterVessels,
          eq(crewAssignments.vesselUuid, masterVessels.vesselUuid)
        )
        .where(
          and(
            inArray(crewAssignments.crewUuid, crewUuids),
            eq(crewAssignments.isCurrent, false),
            eq(crewAssignments.isDeleted, false),
            isNotNull(crewAssignments.signOffDate)
          )
        )
        .orderBy(desc(crewAssignments.signOffDate));
      
      // Group by crewUuid, keep only the most recent (first) for each crew
      for (const prev of prevAssignments) {
        if (!previousAssignmentsMap.has(prev.crewUuid)) {
          previousAssignmentsMap.set(prev.crewUuid, prev);
        }
      }
    }

    const data = results.map((r: any) => {
      const prevAssignment = previousAssignmentsMap.get(r.crew.crewUuid);
      const effectiveContractPeriod = r.vpContractPeriodMonths != null
        ? String(r.vpContractPeriodMonths)
        : r.contractPeriod;
      const effectiveVessel = r.vpVesselUuid || r.currentVessel;
      const effectiveVesselName = r.vpVesselName || r.currentVesselName;
      const effectiveSignOnDate = r.vpSignOnDate || r.signOnDate;
      const effectiveReliefDue = r.vpReliefDue || r.reliefDue;
      return {
        ...r.crew,
        ...(filters?.employmentDate ? { employedAfterReactivation: r.employedAfterReactivation } : {}),
        nationalityUuid: r.crew.nationalityUuid,
        nationality: r.nationality,
        vesselTypeUuid: r.crew.vesselTypeUuid,
        vesselType: r.vesselType,
        presentVessel: effectiveVessel,
        presentVesselName: effectiveVesselName,
        signOnDate: effectiveSignOnDate,
        reliefDue: effectiveReliefDue,
        contractPeriod: effectiveContractPeriod,
        lastVessel: prevAssignment?.vesselName || prevAssignment?.vesselUuid || null,
        signOffDate: prevAssignment?.signOffDate || null,
        reason: prevAssignment?.reason || null,
        manningAgentName: r.manningAgentName || '',
        crewPool: r.crewPool || null,
        status: this.calculateCrewStatus(
          r.crew.isActive !== false,
          !!effectiveVessel,
          r.crew.status ?? null,
        ),
        timeOnBoardMonths: this.calculateTimeOnBoard(effectiveSignOnDate),
      };
    });

    return {
      data,
      pagination: {
        total,
        limit,
        offset,
        pages: Math.ceil(total / limit),
        currentPage: Math.floor(offset / limit) + 1,
      },
    };
  },

  /** Read-only: details the Crew Database list does not carry, for the Export pop-up. */
  async getExportDetails(crewUuids: string[]) {
    if (crewUuids.length === 0) return [];
    const db = getDb();
    const [personalRows, addressRows, vesselTypeRows] = await Promise.all([
      db.select({
          crewUuid: crewPersonalDetails.crewUuid,
          city: crewPersonalDetails.placeOfBirthCity,
          country: masterCountries.countryName,
        })
        .from(crewPersonalDetails)
        .leftJoin(masterCountries, eq(crewPersonalDetails.placeOfBirthCountryUuid, masterCountries.countryUuid))
        .where(and(inArray(crewPersonalDetails.crewUuid, crewUuids), eq(crewPersonalDetails.isDeleted, false)))
        .orderBy(asc(crewPersonalDetails.id)),
      db.select({ crewUuid: crewAddresses.crewUuid, mobile: crewAddresses.mobile, email: crewAddresses.email })
        .from(crewAddresses)
        .where(and(inArray(crewAddresses.crewUuid, crewUuids), eq(crewAddresses.isDeleted, false)))
        .orderBy(asc(crewAddresses.id)),
      db.select({ crewUuid: crewVesselTypesApplied.crewUuid, vesselType: masterVesselTypes.vesselType, savedValue: crewVesselTypesApplied.vesselTypeUuid })
        .from(crewVesselTypesApplied)
        .leftJoin(masterVesselTypes, eq(crewVesselTypesApplied.vesselTypeUuid, masterVesselTypes.vtUuid))
        .where(and(inArray(crewVesselTypesApplied.crewUuid, crewUuids), eq(crewVesselTypesApplied.isDeleted, false)))
        .orderBy(asc(crewVesselTypesApplied.sortOrder), asc(crewVesselTypesApplied.id)),
    ]);
    const personal = new Map<string, { city: string | null; country: string | null }>();
    personalRows.forEach((r: { crewUuid: string; city: string | null; country: string | null }) => { if (!personal.has(r.crewUuid)) personal.set(r.crewUuid, r); });
    const address = new Map<string, { mobile: string | null; email: string | null }>();
    addressRows.forEach((r: { crewUuid: string; mobile: string | null; email: string | null }) => { if (!address.has(r.crewUuid)) address.set(r.crewUuid, r); });
    const vesselTypes = new Map<string, string[]>();
    vesselTypeRows.forEach((r: { crewUuid: string; vesselType: string | null; savedValue: string | null }) => {
      // Same display rule as the crew form: master name, else the saved value.
      const name = r.vesselType || r.savedValue;
      if (!name) return;
      vesselTypes.set(r.crewUuid, [...(vesselTypes.get(r.crewUuid) || []), name]);
    });
    // Place of birth and contact details are Personal (Part B) particulars: the export
    // follows the same rule as the crew form and reports when Part B view is denied.
    const personalAllowed = personalVisible();
    return crewUuids.map(crewUuid => {
      const p = personal.get(crewUuid);
      const a = address.get(crewUuid);
      return {
        crewUuid,
        placeOfBirth: personalAllowed
          ? [p?.city, p?.country].map(v => (v ?? "").trim()).filter(Boolean).join(", ")
          : "Restricted",
        mobile: personalAllowed ? a?.mobile || "" : "Restricted",
        email: personalAllowed ? a?.email || "" : "Restricted",
        vesselTypes: vesselTypes.get(crewUuid) || [],
      };
    });
  },

  /**
   * Calculate crew status based on active flag and vessel assignment
   * Rules:
   * - isActive=false → "Inactive"
   * - isActive=true + vessel assignment → "On Board"
   * - isActive=true + no vessel → "On Leave"
   */
  calculateCrewStatus(
    isActive: boolean,
    hasVesselAssignment: boolean,
    rawStatus?: string | null,
  ): string {
    if (rawStatus === "Terminated") return "Terminated";
    if (!isActive) return "Inactive";
    return hasVesselAssignment ? "On Board" : "On Leave";
  },

  /**
   * Terminate employment for a crew member.
   *  - Inserts an immutable record into crew_terminations (with snapshots of
   *    rank/pool/manning agent for retention reporting).
   *  - Sets crew status='Terminated', isActive=false, and mirrors the latest
   *    termination summary onto crew_members_v2 for fast list rendering.
   *  - archivedAt is intentionally NOT set so the cp-terminated report keeps
   *    working through its existing isActive=false filter.
   */
  async terminateEmployment(
    crewUuid: string,
    payload: {
      terminationDate?: string | null;
      initiatedBy?: string | null;
      reason?: string | null;
      category?: string | null;
      notForHire?: boolean;
      comments?: string | null;
      submittedByUserId?: string | null;
      submittedByName?: string | null;
      submittedByRole?: string | null;
      auditUserUuid?: string | null;
    },
  ): Promise<{ crew: CrewMemberV2; termination: any }> {
    const crew = await this.getByUuid(crewUuid);
    const db = getDb();

    // Snapshot pool / manning agent from personal details (rank lives on crew row)
    const personalRows = await db
      .select({
        crewPool: crewPersonalDetails.crewPool,
        manningAgent: crewPersonalDetails.manningAgent,
      })
      .from(crewPersonalDetails)
      .where(eq(crewPersonalDetails.crewUuid, crewUuid))
      .limit(1);
    const personal = personalRows[0];

    const auditUserUuid = payload.auditUserUuid ?? null;

    return await db.transaction(async (tx: any) => {
      const termination = await crewTerminationsRepository.create(
        {
          crewUuid,
          terminationDate: payload.terminationDate ?? null,
          initiatedBy: payload.initiatedBy ?? null,
          reason: payload.reason ?? null,
          category: payload.category ?? null,
          notForHire: !!payload.notForHire,
          comments: payload.comments ?? null,
          // Submitter identity comes from the trusted authenticated session
          // (JWT). Client-supplied submitter strings are never accepted by
          // the controller, so the values here originate server-side only.
          submittedByUserId: payload.submittedByUserId ?? null,
          submittedByName: payload.submittedByName ?? null,
          submittedByRole: payload.submittedByRole ?? null,
          rankIdSnapshot: crew.presentRank ?? null,
          poolIdSnapshot: personal?.crewPool ?? null,
          manningAgentIdSnapshot: personal?.manningAgent ?? null,
          createdByUuid: auditUserUuid,
          updatedByUuid: auditUserUuid,
        },
        tx,
      );

      const updatedRows = await tx
        .update(crewMembersV2)
        .set({
          status: "Terminated",
          isActive: false,
          lastTerminationDate: payload.terminationDate ?? null,
          lastTerminationReason: payload.reason ?? null,
          lastTerminationCategory: payload.category ?? null,
          terminationInitiatedBy: payload.initiatedBy ?? null,
          notForHire: !!payload.notForHire,
          updatedAt: new Date(),
          updatedByUuid: auditUserUuid,
        })
        .where(eq(crewMembersV2.crewUuid, crewUuid))
        .returning(personalColumns(crewMembersV2));

      return { crew: updatedRows[0], termination };
    });
  },

  /**
   * List terminated crew (status='Terminated') with personal-details / last
   * vessel data so the Terminated tab can mirror Crew Database parity.
   */
  async getTerminated(reactivated = false): Promise<any[]> {
    const db = getDb();

    const rows = await db
      .select({
        ...(reactivated ? { reactivation: sql<any>`(SELECT json_build_object(
          'date', r.reactivation_date, 'by', r.reactivated_by_name, 'reason', r.reason
        ) FROM crew_reactivations r
          WHERE r.is_deleted = false AND r.crew_uuid = ${crewMembersV2.crewUuid}
          ORDER BY r.id DESC LIMIT 1)` } : {}),
        crew: { ...personalColumns(crewMembersV2), presentRank: liveCrewMemberColumns.presentRank, rankAppliedFor: liveCrewMemberColumns.rankAppliedFor },
        nationality: masterNationalities.nationality,
        crewPool: crewPersonalDetails.crewPool,
        manningAgent: crewPersonalDetails.manningAgent,
      })
      .from(crewMembersV2)
      .leftJoin(
        masterNationalities,
        eq(crewMembersV2.nationalityUuid, masterNationalities.natUuid),
      )
      .leftJoin(
        crewPersonalDetails,
        eq(crewMembersV2.crewUuid, crewPersonalDetails.crewUuid),
      )
      .where(
        and(
          eq(crewMembersV2.isDeleted, false),
          reactivated ? and(
            isNull(crewMembersV2.archivedAt),
            sql`(${crewMembersV2.status} IS NULL OR ${crewMembersV2.status} NOT LIKE 'Terminated%')`,
            sql`EXISTS (SELECT 1 FROM crew_reactivations r WHERE r.is_deleted = false AND r.crew_uuid = ${crewMembersV2.crewUuid})`,
          ) : eq(crewMembersV2.status, "Terminated"),
        ),
      )
      .orderBy(desc(crewMembersV2.updatedAt));

    const crewUuids = rows.map((r: any) => r.crew.crewUuid).filter(Boolean);
    const lastAssignments = new Map<string, any>();
    if (crewUuids.length > 0) {
      const prev = await db
        .select({
          crewUuid: crewAssignments.crewUuid,
          vesselUuid: crewAssignments.vesselUuid,
          vesselName: masterVessels.vessel,
          signOffDate: crewAssignments.signOffDate,
        })
        .from(crewAssignments)
        .leftJoin(
          masterVessels,
          eq(crewAssignments.vesselUuid, masterVessels.vesselUuid),
        )
        .where(
          and(
            inArray(crewAssignments.crewUuid, crewUuids),
            eq(crewAssignments.isDeleted, false),
          ),
        )
        .orderBy(desc(crewAssignments.signOffDate));
      for (const p of prev) {
        if (!lastAssignments.has(p.crewUuid)) lastAssignments.set(p.crewUuid, p);
      }
    }

    return rows.map((r: any) => {
      const last = lastAssignments.get(r.crew.crewUuid);
      return {
        ...r.crew,
        nationality: r.nationality,
        crewPool: r.crewPool,
        manningAgent: r.manningAgent,
        lastVessel: last?.vesselName || last?.vesselUuid || null,
        signOffDate: last?.signOffDate || null,
        status: reactivated ? r.crew.status : "Terminated",
        ...(reactivated ? { reactivation: r.reactivation } : {}),
      };
    });
  },

  /**
   * Calculate time on board in months from sign-on date
   */
  calculateTimeOnBoard(signOnDate: Date | string | null): number | null {
    if (!signOnDate) return null;
    try {
      const signOn = new Date(signOnDate);
      const today = new Date();
      const diffTime = today.getTime() - signOn.getTime();
      const diffMonths = diffTime / (1000 * 60 * 60 * 24 * 30.44);
      return Math.round(diffMonths * 10) / 10;
    } catch {
      return null;
    }
  },

  /**
   * Create new crew member with all related data in a transaction
   */
  async createWithRelatedData(data: {
    crew: Omit<InsertCrewMemberV2, "crewUuid">;
    personalDetails?: Omit<InsertCrewPersonalDetails, "cpdUuid" | "crewUuid">;
    address?: Omit<InsertCrewAddress, "addrUuid" | "crewUuid">;
    familyInfo?: Omit<InsertCrewFamilyInfo, "famUuid" | "crewUuid">;
    children?: Omit<InsertCrewChild, "childUuid" | "crewUuid">[];
    nextOfKin?: Omit<InsertCrewNextOfKin, "nokUuid" | "crewUuid">;
  }): Promise<CrewMemberV2> {
    const db = getDb();

    if (!data.crew.empNo) {
      throw new Error("Employee number is required");
    }
    const existing = await crewMembersRepository.findByEmpNo(data.crew.empNo);
    if (existing) {
      throw new Error(
        `Crew member with employee number ${data.crew.empNo} already exists`
      );
    }

    return db.transaction(async (tx: any) => {
      const crewUuid = uuidv4();
      const now = new Date();

      const [crew] = await tx
        .insert(crewMembersV2)
        .values({
          ...data.crew,
          crewUuid,
          createdAt: now,
          updatedAt: now,
        })
        .returning(personalColumns(crewMembersV2));

      if (data.personalDetails) {
        await tx.insert(crewPersonalDetails).values({
          ...data.personalDetails,
          cpdUuid: uuidv4(),
          crewUuid,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (data.address) {
        await tx.insert(crewAddresses).values({
          ...data.address,
          addrUuid: uuidv4(),
          crewUuid,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (data.familyInfo) {
        await tx.insert(crewFamilyInfo).values({
          ...data.familyInfo,
          famUuid: uuidv4(),
          crewUuid,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (data.children && data.children.length > 0) {
        await tx.insert(crewChildren).values(
          data.children.map((child, index) => ({
            ...child,
            childUuid: uuidv4(),
            crewUuid,
            sortOrder: index,
            createdAt: now,
            updatedAt: now,
          }))
        );
      }

      if (data.nextOfKin) {
        await tx.insert(crewNextOfKin).values({
          ...data.nextOfKin,
          nokUuid: uuidv4(),
          crewUuid,
          createdAt: now,
          updatedAt: now,
        });
      }

      return crew;
    });
  },

  /**
   * Update crew member - protect vessel assignment fields from accidental clearing
   * Prevents form submissions from accidentally clearing data when fields aren't included
   */
  async updateWithProtection(
    crewUuid: string,
    data: Partial<InsertCrewMemberV2>,
    options?: { allowVesselClear?: boolean }
  ): Promise<CrewMemberV2> {
    const db = getDb();

    const [existing] = await db
      .select()
      .from(crewMembersV2)
      .where(eq(crewMembersV2.crewUuid, crewUuid))
      .limit(1);

    if (!existing) {
      throw new Error(`Crew member not found: ${crewUuid}`);
    }

    if (data.empNo && data.empNo !== existing.empNo) {
      const empNoCheck = await crewMembersRepository.findByEmpNo(data.empNo);
      if (empNoCheck && empNoCheck.crewUuid !== crewUuid) {
        throw new Error(
          `Employee number ${data.empNo} is already in use by another crew member`
        );
      }
    }

    const updateData: any = { ...data, updatedAt: new Date() };

    // Terminated crew can be reactivated only through the authorized action.
    if (existing.status?.startsWith('Terminated')) {
      delete updateData.status;
      delete updateData.isActive;
    }

    if (!options?.allowVesselClear) {
      const protectedFields = [
        "presentRank",
        "status",
      ] as const;

      for (const field of protectedFields) {
        if (
          (updateData[field] === null || updateData[field] === undefined) &&
          existing[field] !== null &&
          existing[field] !== undefined
        ) {
          delete updateData[field];
        }
      }
    }

    const [updated] = await db
      .update(crewMembersV2)
      .set(updateData)
      .where(eq(crewMembersV2.crewUuid, crewUuid))
      .returning(personalColumns(crewMembersV2));

    return updated;
  },

  /**
   * Get complete crew profile with all related data
   */
  async getFullProfile(crewUuid: string): Promise<CrewFullProfile | null> {
    const db = getDb();

    // Get crew with JOINs to resolve master data names
    const [crewResult] = await db
      .select({
        crew: { ...personalColumns(crewMembersV2), presentRank: liveCrewMemberColumns.presentRank, rankAppliedFor: liveCrewMemberColumns.rankAppliedFor },
        nationality: masterNationalities.nationality,
        vesselType: masterVesselTypes.vesselType,
      })
      .from(crewMembersV2)
      .leftJoin(
        masterNationalities,
        eq(crewMembersV2.nationalityUuid, masterNationalities.natUuid)
      )
      .leftJoin(
        masterVesselTypes,
        eq(crewMembersV2.vesselTypeUuid, masterVesselTypes.vtUuid)
      )
      .where(
        and(
          eq(crewMembersV2.crewUuid, crewUuid),
          eq(crewMembersV2.isDeleted, false)
        )
      )
      .limit(1);

    if (!crewResult) return null;

    // Merge resolved names into crew object
    const crew = {
      ...crewResult.crew,
      nationality: crewResult.nationality,
      vesselType: crewResult.vesselType,
    };

    // Personal details with country and language resolution
    const personalDetailsResults = await db
      .select({
        personalDetails: personalDetailColumns(crewPersonalDetails),
        placeOfBirthCountry: personalVisible()?masterCountries.countryName:sql<string>`'Restricted'`,
        resolvedNativeLanguage: personalVisible()?masterLanguages.languageName:sql<string>`'Restricted'`,
      })
      .from(crewPersonalDetails)
      .leftJoin(
        masterCountries,
        eq(crewPersonalDetails.placeOfBirthCountryUuid, masterCountries.countryUuid)
      )
      .leftJoin(
        masterLanguages,
        eq(crewPersonalDetails.nativeLanguageUuid, masterLanguages.langUuid)
      )
      .where(
        and(
          eq(crewPersonalDetails.crewUuid, crewUuid),
          eq(crewPersonalDetails.isDeleted, false)
        )
      )
      .limit(1);

    // Addresses with country resolution for countryOfResidence
    const addressResults = await db
      .select({
        address: crewAddresses,
        countryOfResidence: masterCountries.countryName,
      })
      .from(crewAddresses)
      .leftJoin(
        masterCountries,
        eq(crewAddresses.countryOfResidenceUuid, masterCountries.countryUuid)
      )
      .where(
        and(
          eq(crewAddresses.crewUuid, crewUuid),
            eq(crewAddresses.isDeleted, false),
            personalReadCondition()
        )
      )
      .limit(1);

    // Sea service with vessel and vessel type resolution. Company rows always
    // read Deadweight/Engine Type/Owner-Operator from master_vessels, matched
    // by vesselUuid first and by vesselName when vesselUuid didn't resolve
    // (e.g. a bulk-import row for a vessel name master_vessels didn't have at
    // import time) — same idiom as crewSeaServiceRepository/dashboardService.
    // The write side is unchanged.
    const seaServiceMasterVesselsByName = aliasedTable(masterVessels, "sea_mv_by_name");
    const seaServiceResults = await db
      .select({
        seaService: liveCrewSeaServiceColumns,
        resolvedVesselName: masterVessels.vessel,
        resolvedVesselTypeName: masterVesselTypes.vesselType,
        masterVesselMatchUuid: sql<string | null>`COALESCE(${masterVessels.vesselUuid}, ${seaServiceMasterVesselsByName.vesselUuid})`,
        resolvedDeadweight: sql<string | null>`COALESCE(${masterVessels.deadWeight}, ${seaServiceMasterVesselsByName.deadWeight})`,
        resolvedEngineTypePower: sql<string | null>`COALESCE(${masterVessels.engineTypePower}, ${seaServiceMasterVesselsByName.engineTypePower})`,
        resolvedOwnerOperator: sql<string | null>`COALESCE(${masterVessels.vesselOwner}, ${seaServiceMasterVesselsByName.vesselOwner})`,
      })
      .from(crewSeaService)
      .leftJoin(
        masterVessels,
        eq(crewSeaService.vesselUuid, masterVessels.vesselUuid)
      )
      .leftJoin(
        seaServiceMasterVesselsByName,
        and(
          isNull(masterVessels.vesselUuid),
          eq(crewSeaService.vesselName, seaServiceMasterVesselsByName.vessel)
        )
      )
      .leftJoin(
        masterVesselTypes,
        eq(crewSeaService.vesselTypeUuid, masterVesselTypes.vtUuid)
      )
      .where(
        and(
          eq(crewSeaService.crewUuid, crewUuid),
          eq(crewSeaService.isDeleted, false),
          seaServiceReadCondition()
        )
      )
      .orderBy(asc(crewSeaService.sortOrder), asc(crewSeaService.createdAt));

    // Batch 1: Family-related queries (4 queries)
    const [familyInfo, children, nextOfKin, documents] = await Promise.all([
      db
        .select()
        .from(crewFamilyInfo)
        .where(
          and(
            eq(crewFamilyInfo.crewUuid, crewUuid),
            eq(crewFamilyInfo.isDeleted, false),
            personalReadCondition()
          )
        )
        .limit(1),
      db
        .select()
        .from(crewChildren)
        .where(
          and(
            eq(crewChildren.crewUuid, crewUuid),
            eq(crewChildren.isDeleted, false),
            personalReadCondition()
          )
        )
        .orderBy(asc(crewChildren.sortOrder), asc(crewChildren.createdAt)),
      db
        .select()
        .from(crewNextOfKin)
        .where(
          and(
            eq(crewNextOfKin.crewUuid, crewUuid),
            eq(crewNextOfKin.isDeleted, false),
            personalReadCondition()
          )
        )
        .limit(1),
      db
        .select()
        .from(crewDocuments)
        .where(
          and(
            eq(crewDocuments.crewUuid, crewUuid),
            eq(crewDocuments.isDeleted, false),
            travelIdReadCondition()
          )
        )
        .orderBy(asc(crewDocuments.sortOrder), asc(crewDocuments.createdAt)),
    ]);

    // Batch 2: Credentials queries (4 queries)
    const [visas, education, licenses, trainingCourses] = await Promise.all([
      db
        .select()
        .from(crewVisas)
        .where(
          and(
            eq(crewVisas.crewUuid, crewUuid),
            eq(crewVisas.isDeleted, false),
            travelIdReadCondition()
          )
        )
        .orderBy(asc(crewVisas.sortOrder), asc(crewVisas.createdAt)),
      db
        .select()
        .from(crewEducation)
        .where(
          and(
            eq(crewEducation.crewUuid, crewUuid),
            eq(crewEducation.isDeleted, false),
            trainingCertReadCondition()
          )
        )
        .orderBy(asc(crewEducation.sortOrder), asc(crewEducation.createdAt)),
      db
        .select()
        .from(crewLicenses)
        .where(
          and(
            eq(crewLicenses.crewUuid, crewUuid),
            eq(crewLicenses.isDeleted, false),
            trainingCertReadCondition()
          )
        )
        .orderBy(asc(crewLicenses.sortOrder), asc(crewLicenses.createdAt)),
      db
        .select()
        .from(crewTrainingCourses)
        .where(
          and(
            eq(crewTrainingCourses.crewUuid, crewUuid),
            eq(crewTrainingCourses.isDeleted, false),
            trainingCertReadCondition()
          )
        )
        .orderBy(asc(crewTrainingCourses.sortOrder), asc(crewTrainingCourses.createdAt)),
    ]);

    // Batch 3: Medical and vessel types queries (3 queries)
    const [medicalsWithVessel, doctorVisits, vesselTypesRaw] = await Promise.all([
      db
        .select({
          medical: { ...medicalReadColumns(), attachments: medicalAttachmentProjection() },
          resolvedVesselName: medicalFitnessVisible() ? masterVessels.vessel : sql`NULL`,
        })
        .from(crewPreJoiningMedicals)
        .leftJoin(
          masterVessels,
          eq(crewPreJoiningMedicals.vesselUuid, masterVessels.vesselUuid)
        )
        .where(
          and(
            eq(crewPreJoiningMedicals.crewUuid, crewUuid),
            eq(crewPreJoiningMedicals.isDeleted, false)
            ,anyMedicalReadCondition()
          )
        )
        .orderBy(asc(crewPreJoiningMedicals.sortOrder), asc(crewPreJoiningMedicals.createdAt)),
      db
        .select()
        .from(crewDoctorVisits)
        .where(
          and(
            eq(crewDoctorVisits.crewUuid, crewUuid),
            eq(crewDoctorVisits.isDeleted, false)
            ,doctorVisitsReadCondition()
          )
        )
        .orderBy(asc(crewDoctorVisits.sortOrder), asc(crewDoctorVisits.createdAt)),
      db
        .select({
          cvta: crewVesselTypesApplied,
          resolvedVesselTypeName: masterVesselTypes.vesselType,
        })
        .from(crewVesselTypesApplied)
        .leftJoin(
          masterVesselTypes,
          eq(crewVesselTypesApplied.vesselTypeUuid, masterVesselTypes.vtUuid)
        )
        .where(
          and(
            eq(crewVesselTypesApplied.crewUuid, crewUuid),
            eq(crewVesselTypesApplied.isDeleted, false)
          )
        ),
    ]);

    // Extract and merge resolved names
    const personalDetailsRow = personalDetailsResults[0];
    const personalDetails = personalDetailsRow ? [{
      ...personalDetailsRow.personalDetails,
      placeOfBirthCountry: personalDetailsRow.placeOfBirthCountry,
      // If UUID resolved to language name, use it; otherwise use original value (might be text name already)
      nativeLanguage: personalDetailsRow.resolvedNativeLanguage || personalDetailsRow.personalDetails.nativeLanguageUuid,
    }] : [];

    const addressRow = addressResults[0];
    const address = addressRow ? [{
      ...addressRow.address,
      countryOfResidence: addressRow.countryOfResidence,
    }] : [];

    // Merge resolved vessel and vessel type names into sea service. Company
    // rows override deadweight/engineTypePower/ownerOperator with the
    // master_vessels-resolved value whenever a master vessel was matched
    // (blank if master doesn't have that field); otherwise the row's own
    // stored value is kept (e.g. a vessel master_vessels can't resolve at all).
    const seaService = seaServiceResults.map((row: any) => {
      const masterMatched = row.seaService.serviceType === "company" && row.masterVesselMatchUuid != null;
      return {
        ...row.seaService,
        resolvedVesselName: row.resolvedVesselName,
        resolvedVesselTypeName: row.resolvedVesselTypeName,
        deadweight: masterMatched ? (row.resolvedDeadweight ?? null) : row.seaService.deadweight,
        engineTypePower: masterMatched ? (row.resolvedEngineTypePower ?? null) : row.seaService.engineTypePower,
        ownerOperator: masterMatched ? (row.resolvedOwnerOperator ?? null) : row.seaService.ownerOperator,
      };
    });

    // Merge resolved vessel names into medicals
    const medicals = medicalsWithVessel.map((row: { medical: any; resolvedVesselName: string | null }) => ({
      ...row.medical,
      vesselName: row.resolvedVesselName || row.medical.vesselName,
    }));

    // Collect UUIDs for attachment queries
    const docUuids = documents.map((d: any) => d.docUuid);
    const visaUuids = visas.map((v: any) => v.visaUuid);
    const eduUuids = education.map((e: any) => e.eduUuid);
    const licUuids = licenses.map((l: any) => l.licUuid);
    const trainUuids = trainingCourses.map((t: any) => t.trainUuid);
    const seaUuids = seaService.map((s: any) => s.seaUuid);
    const medUuids = medicals.map((m: any) => m.medUuid);
    const visitUuids = doctorVisits.map((d: any) => d.visitUuid);

    // Batch 4: Attachment queries for documents, visas, education, licenses (4 queries)
    const [documentAttachments, visaAttachments, educationAttachments, licenseAttachments] = await Promise.all([
      docUuids.length > 0 
        ? db.select().from(crewDocumentsAttachments).where(
            and(
              sql`${crewDocumentsAttachments.docUuid} = ANY(ARRAY[${sql.raw(docUuids.map((u: string) => `'${u}'`).join(','))}]::text[])`,
              eq(crewDocumentsAttachments.isDeleted, false)
            )
          )
        : Promise.resolve([]),
      visaUuids.length > 0
        ? db.select().from(crewVisasAttachments).where(
            and(
              sql`${crewVisasAttachments.visaUuid} = ANY(ARRAY[${sql.raw(visaUuids.map((u: string) => `'${u}'`).join(','))}]::text[])`,
              eq(crewVisasAttachments.isDeleted, false)
            )
          )
        : Promise.resolve([]),
      eduUuids.length > 0
        ? db.select().from(crewEducationAttachments).where(
            and(
              sql`${crewEducationAttachments.eduUuid} = ANY(ARRAY[${sql.raw(eduUuids.map((u: string) => `'${u}'`).join(','))}]::text[])`,
              eq(crewEducationAttachments.isDeleted, false)
            )
          )
        : Promise.resolve([]),
      licUuids.length > 0
        ? db.select().from(crewLicensesAttachments).where(
            and(
              sql`${crewLicensesAttachments.licUuid} = ANY(ARRAY[${sql.raw(licUuids.map((u: string) => `'${u}'`).join(','))}]::text[])`,
              eq(crewLicensesAttachments.isDeleted, false)
            )
          )
        : Promise.resolve([]),
    ]);

    // Batch 5: Attachment queries for training, sea service, medicals, doctor visits (4 queries)
    const [trainingAttachments, seaServiceAttachments, medicalAttachments, doctorVisitAttachments] = await Promise.all([
      trainUuids.length > 0
        ? db.select().from(crewTrainingAttachments).where(
            and(
              sql`${crewTrainingAttachments.trainUuid} = ANY(ARRAY[${sql.raw(trainUuids.map((u: string) => `'${u}'`).join(','))}]::text[])`,
              eq(crewTrainingAttachments.isDeleted, false)
            )
          )
        : Promise.resolve([]),
      seaUuids.length > 0
        ? db.select().from(crewSeaServiceAttachments).where(
            and(
              sql`${crewSeaServiceAttachments.seaUuid} = ANY(ARRAY[${sql.raw(seaUuids.map((u: string) => `'${u}'`).join(','))}]::text[])`,
              eq(crewSeaServiceAttachments.isDeleted, false)
            )
          )
        : Promise.resolve([]),
      medicalClinicalVisible() && medicalFitnessVisible() && medUuids.length > 0
        ? db.select().from(crewMedicalAttachments).where(
            and(
              sql`${crewMedicalAttachments.medUuid} = ANY(ARRAY[${sql.raw(medUuids.map((u: string) => `'${u}'`).join(','))}]::text[])`,
              eq(crewMedicalAttachments.isDeleted, false)
            )
          )
        : Promise.resolve([]),
      visitUuids.length > 0
        ? db.select().from(crewDoctorVisitsAttachments).where(
            and(
              sql`${crewDoctorVisitsAttachments.visitUuid} = ANY(ARRAY[${sql.raw(visitUuids.map((u: string) => `'${u}'`).join(','))}]::text[])`,
              eq(crewDoctorVisitsAttachments.isDeleted, false)
            )
          )
        : Promise.resolve([]),
    ]);

    // Map attachments to documents
    const documentsWithAttachments = documents.map((doc: any) => ({
      ...doc,
      attachments: documentAttachments.filter((att: any) => att.docUuid === doc.docUuid)
    }));

    // Map attachments to visas
    const namedVisas = await resolveVisaCountryNames(visas, db);
    const visasWithAttachments = namedVisas.map((visa: any) => ({
      ...visa,
      attachments: visaAttachments.filter((att: any) => att.visaUuid === visa.visaUuid)
    }));

    // Map attachments to education
    const educationWithAttachments = education.map((edu: any) => ({
      ...edu,
      attachments: educationAttachments.filter((att: any) => att.eduUuid === edu.eduUuid)
    }));

    // Map attachments to licenses
    const licensesWithAttachments = licenses.map((lic: any) => ({
      ...lic,
      attachments: licenseAttachments.filter((att: any) => att.licUuid === lic.licUuid)
    }));

    // Map attachments to training courses
    const trainingWithAttachments = trainingCourses.map((train: any) => ({
      ...train,
      attachments: trainingAttachments.filter((att: any) => att.trainUuid === train.trainUuid)
    }));

    // Map attachments to sea service
    const seaServiceWithAttachments = seaService.map((sea: any) => ({
      ...sea,
      attachments: seaServiceAttachments.filter((att: any) => att.seaUuid === sea.seaUuid)
    }));

    // Map attachments to medicals
    const medicalsWithAttachments = medicals.map((med: any) => ({
      ...med,
      attachments: med.attachments
    }));

    // Map attachments to doctor visits
    const doctorVisitsWithAttachments = doctorVisits.map((visit: any) => ({
      ...visit,
      attachments: doctorVisitAttachments.filter((att: any) => att.visitUuid === visit.visitUuid)
    }));

    // Batch 6: Briefing & De-briefing queries (2 queries, vessel name resolved)
    const [briefingsWithVessel, debriefingsWithVessel] = await Promise.all([
      db
        .select({
          briefing: liveCrewBriefingColumns,
          resolvedVesselName: masterVessels.vessel,
        })
        .from(crewBriefings)
        .leftJoin(masterVessels, eq(crewBriefings.vesselUuid, masterVessels.vesselUuid))
        .where(
          and(
            eq(crewBriefings.crewUuid, crewUuid),
            eq(crewBriefings.isDeleted, false),
            briefingReadCondition()
          )
        )
        .orderBy(asc(crewBriefings.sortOrder), asc(crewBriefings.createdAt)),
      db
        .select({
          debriefing: liveCrewDebriefingColumns,
          resolvedVesselName: masterVessels.vessel,
        })
        .from(crewDebriefings)
        .leftJoin(masterVessels, eq(crewDebriefings.vesselUuid, masterVessels.vesselUuid))
        .where(
          and(
            eq(crewDebriefings.crewUuid, crewUuid),
            eq(crewDebriefings.isDeleted, false),
            briefingReadCondition()
          )
        )
        .orderBy(asc(crewDebriefings.sortOrder), asc(crewDebriefings.createdAt)),
    ]);

    const briefings = briefingsWithVessel.map((row: { briefing: any; resolvedVesselName: string | null }) => ({
      ...row.briefing,
      vesselName: row.resolvedVesselName || row.briefing.vesselName,
    }));
    const debriefings = debriefingsWithVessel.map((row: { debriefing: any; resolvedVesselName: string | null }) => ({
      ...row.debriefing,
      vesselName: row.resolvedVesselName || row.debriefing.vesselName,
    }));

    const briefingUuids = briefings.map((b: any) => b.briefingUuid);
    const debriefingUuids = debriefings.map((d: any) => d.debriefingUuid);

    // Batch 7: Briefing & De-briefing attachment queries (2 queries)
    const [briefingAttachments, debriefingAttachments] = await Promise.all([
      briefingUuids.length > 0
        ? db.select().from(crewBriefingAttachments).where(
            and(
              sql`${crewBriefingAttachments.briefingUuid} = ANY(ARRAY[${sql.raw(briefingUuids.map((u: string) => `'${u}'`).join(','))}]::text[])`,
              eq(crewBriefingAttachments.isDeleted, false)
            )
          )
        : Promise.resolve([]),
      debriefingUuids.length > 0
        ? db.select().from(crewDebriefingAttachments).where(
            and(
              sql`${crewDebriefingAttachments.debriefingUuid} = ANY(ARRAY[${sql.raw(debriefingUuids.map((u: string) => `'${u}'`).join(','))}]::text[])`,
              eq(crewDebriefingAttachments.isDeleted, false)
            )
          )
        : Promise.resolve([]),
    ]);

    const briefingsWithAttachments = briefings.map((briefing: any) => ({
      ...briefing,
      attachments: briefingAttachments.filter((att: any) => att.briefingUuid === briefing.briefingUuid)
    }));
    const debriefingsWithAttachments = debriefings.map((debriefing: any) => ({
      ...debriefing,
      attachments: debriefingAttachments.filter((att: any) => att.debriefingUuid === debriefing.debriefingUuid)
    }));

    // Process vessel types with resolved names
    const vesselTypes = vesselTypesRaw.map((row: { cvta: any; resolvedVesselTypeName: string | null }) => ({
      ...row.cvta,
      resolvedVesselTypeName: row.resolvedVesselTypeName,
    }));

    return {
      crew,
      personalAccess:personalReadState(),
      personalDetails: personalDetails[0] || null,
      address: personalVisible()?address[0] || null:"Restricted" as any,
      familyInfo: personalVisible()?familyInfo[0] || null:"Restricted" as any,
      children: personalVisible()?children:"Restricted" as any,
      nextOfKin: personalVisible()?nextOfKin[0] || null:"Restricted" as any,
      documents: travelIdVisible() ? documentsWithAttachments : "Restricted" as any,
      visas: travelIdVisible() ? visasWithAttachments : "Restricted" as any,
      travelIdAccess: travelIdReadState(),
      education: trainingCertVisible() ? educationWithAttachments : "Restricted" as any,
      licenses: trainingCertVisible() ? licensesWithAttachments : "Restricted" as any,
      trainingCourses: trainingCertVisible() ? trainingWithAttachments : "Restricted" as any,
      trainingCertAccess: trainingCertReadState(),
      seaService: seaServiceVisible() ? seaServiceWithAttachments : "Restricted" as any,
      seaServiceAccess: seaServiceReadState(),
      medicals: medicalsWithAttachments,
      doctorVisits: medicalDoctorVisitsVisible() ? doctorVisitsWithAttachments : null,
      medicalAccess: medicalReadState(),
      briefings: briefingVisible() ? briefingsWithAttachments : null,
      debriefings: briefingVisible() ? debriefingsWithAttachments : null,
      briefingAccess: briefingReadState(),
      vesselTypes,
    };
  },
};
