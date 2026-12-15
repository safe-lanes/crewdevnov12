import { eq, and, inArray, asc, aliasedTable, isNull, sql } from "drizzle-orm";
import { getDb } from "../../db";
import {
  crewSeaService,
  crewSeaServiceAttachments,
} from "../../../../shared/v2/crew-pool/schema";
import { masterVessels, masterVesselTypes } from "../../../../shared/schema";
import type {
  CrewSeaService,
  InsertCrewSeaService,
  CrewSeaServiceAttachment,
  InsertCrewSeaServiceAttachment,
} from "../../../../shared/v2/crew-pool/types";
import { v4 as uuidv4 } from "uuid";
import { liveCrewSeaServiceColumns, liveRankText } from "../../shared/ranks/liveCrewRankColumns";

export type CrewSeaServiceWithAttachments = CrewSeaService & {
  attachments: CrewSeaServiceAttachment[];
};

export class CrewSeaServiceRepository {
  async findByCrewUuid(crewUuid: string): Promise<CrewSeaService[]> {
    const db = getDb();
    return db
      .select(liveCrewSeaServiceColumns)
      .from(crewSeaService)
      .where(
        and(
          eq(crewSeaService.crewUuid, crewUuid),
          eq(crewSeaService.isDeleted, false)
        )
      );
  }

  async findByCrewUuidAndType(
    crewUuid: string,
    serviceType: string
  ): Promise<CrewSeaService[]> {
    const db = getDb();
    return db
      .select(liveCrewSeaServiceColumns)
      .from(crewSeaService)
      .where(
        and(
          eq(crewSeaService.crewUuid, crewUuid),
          eq(crewSeaService.serviceType, serviceType),
          eq(crewSeaService.isDeleted, false)
        )
      );
  }

  async findByCrewUuidWithAttachments(
    crewUuid: string
  ): Promise<CrewSeaServiceWithAttachments[]> {
    const db = getDb();
    // Company rows always read Vessel Type/Deadweight/Engine Type/Owner-Operator
    // from master_vessels, matched by vesselUuid first and by vesselName when
    // vesselUuid didn't resolve (e.g. a bulk-import row for a vessel name that
    // wasn't in master_vessels at import time). The write side (create/update/
    // reconcile/import) is unchanged — only the read direction shifts.
    const masterVesselsByName = aliasedTable(masterVessels, "mv_by_name");
    const servicesWithJoins = await db
      .select({
        id: crewSeaService.id,
        seaUuid: crewSeaService.seaUuid,
        crewUuid: crewSeaService.crewUuid,
        vesselUuid: crewSeaService.vesselUuid,
        resolvedVesselName: masterVessels.vessel,
        vesselName: crewSeaService.vesselName,
        vesselTypeUuid: crewSeaService.vesselTypeUuid,
        resolvedVesselTypeName: masterVesselTypes.vesselType,
        imoNumber: crewSeaService.imoNumber,
        yearBuilt: crewSeaService.yearBuilt,
        serviceType: crewSeaService.serviceType,
        fromDate: crewSeaService.fromDate,
        toDate: crewSeaService.toDate,
        rank: liveRankText.crewSeaServiceRank,
        rankId: crewSeaService.rankId,
        deadweight: crewSeaService.deadweight,
        engineTypePower: crewSeaService.engineTypePower,
        ownerOperator: crewSeaService.ownerOperator,
        masterVesselMatchUuid: sql<string | null>`COALESCE(${masterVessels.vesselUuid}, ${masterVesselsByName.vesselUuid})`,
        resolvedDeadweight: sql<string | null>`COALESCE(${masterVessels.deadWeight}, ${masterVesselsByName.deadWeight})`,
        resolvedEngineTypePower: sql<string | null>`COALESCE(${masterVessels.engineTypePower}, ${masterVesselsByName.engineTypePower})`,
        resolvedOwnerOperator: sql<string | null>`COALESCE(${masterVessels.vesselOwner}, ${masterVesselsByName.vesselOwner})`,
        periodMonths: crewSeaService.periodMonths,
        experienceCategories: crewSeaService.experienceCategories,
        signOffReason: crewSeaService.signOffReason,
        sortOrder: crewSeaService.sortOrder,
        createdAt: crewSeaService.createdAt,
        createdByUuid: crewSeaService.createdByUuid,
        updatedAt: crewSeaService.updatedAt,
        updatedByUuid: crewSeaService.updatedByUuid,
        isDeleted: crewSeaService.isDeleted,
        isSync: crewSeaService.isSync,
      })
      .from(crewSeaService)
      .leftJoin(masterVessels, eq(crewSeaService.vesselUuid, masterVessels.vesselUuid))
      .leftJoin(
        masterVesselsByName,
        and(
          isNull(masterVessels.vesselUuid),
          eq(crewSeaService.vesselName, masterVesselsByName.vessel)
        )
      )
      .leftJoin(masterVesselTypes, eq(crewSeaService.vesselTypeUuid, masterVesselTypes.vtUuid))
      .where(
        and(
          eq(crewSeaService.crewUuid, crewUuid),
          eq(crewSeaService.isDeleted, false)
        )
      )
      .orderBy(asc(crewSeaService.sortOrder), asc(crewSeaService.createdAt));

    if (servicesWithJoins.length === 0) return [];

    const seaUuids = servicesWithJoins.map((s: { seaUuid: string }) => s.seaUuid);
    const attachments = await db
      .select()
      .from(crewSeaServiceAttachments)
      .where(
        and(
          inArray(crewSeaServiceAttachments.seaUuid, seaUuids),
          eq(crewSeaServiceAttachments.isDeleted, false)
        )
      );

    const attMap = new Map<string, CrewSeaServiceAttachment[]>();
    attachments.forEach((att: CrewSeaServiceAttachment) => {
      const existing = attMap.get(att.seaUuid) || [];
      existing.push(att);
      attMap.set(att.seaUuid, existing);
    });

    return servicesWithJoins.map((service: any) => {
      const {
        masterVesselMatchUuid,
        resolvedDeadweight,
        resolvedEngineTypePower,
        resolvedOwnerOperator,
        ...rest
      } = service;
      const masterMatched = rest.serviceType === "company" && masterVesselMatchUuid != null;
      return {
        ...rest,
        deadweight: masterMatched ? (resolvedDeadweight ?? null) : rest.deadweight,
        engineTypePower: masterMatched ? (resolvedEngineTypePower ?? null) : rest.engineTypePower,
        ownerOperator: masterMatched ? (resolvedOwnerOperator ?? null) : rest.ownerOperator,
        attachments: attMap.get(service.seaUuid) || [],
      };
    });
  }

  async findByUuid(seaUuid: string): Promise<CrewSeaService | undefined> {
    const db = getDb();
    const results = await db
      .select(liveCrewSeaServiceColumns)
      .from(crewSeaService)
      .where(
        and(
          eq(crewSeaService.seaUuid, seaUuid),
          eq(crewSeaService.isDeleted, false)
        )
      );
    return results[0];
  }

  async create(
    data: Omit<InsertCrewSeaService, "seaUuid">
  ): Promise<CrewSeaService> {
    const db = getDb();
    const results = await db
      .insert(crewSeaService)
      .values({
        ...data,
        seaUuid: uuidv4(),
      })
      .returning();
    return results[0];
  }

  async update(
    seaUuid: string,
    data: Partial<InsertCrewSeaService>
  ): Promise<CrewSeaService | undefined> {
    const db = getDb();
    const results = await db
      .update(crewSeaService)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(crewSeaService.seaUuid, seaUuid))
      .returning();
    return results[0];
  }

  async softDelete(seaUuid: string): Promise<boolean> {
    const db = getDb();
    await db
      .update(crewSeaServiceAttachments)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(crewSeaServiceAttachments.seaUuid, seaUuid));

    const results = await db
      .update(crewSeaService)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(crewSeaService.seaUuid, seaUuid))
      .returning();
    return results.length > 0;
  }

  async hardDelete(seaUuid: string): Promise<boolean> {
    const db = getDb();
    await db
      .delete(crewSeaServiceAttachments)
      .where(eq(crewSeaServiceAttachments.seaUuid, seaUuid));

    const results = await db
      .delete(crewSeaService)
      .where(eq(crewSeaService.seaUuid, seaUuid))
      .returning();
    return results.length > 0;
  }

  // ============ Attachments ============
  async findAttachmentByUuid(
    attUuid: string
  ): Promise<CrewSeaServiceAttachment | undefined> {
    const db = getDb();
    const results = await db
      .select()
      .from(crewSeaServiceAttachments)
      .where(eq(crewSeaServiceAttachments.attUuid, attUuid));
    return results[0];
  }

  async findAttachmentsBySeaUuid(
    seaUuid: string
  ): Promise<CrewSeaServiceAttachment[]> {
    const db = getDb();
    return db
      .select()
      .from(crewSeaServiceAttachments)
      .where(
        and(
          eq(crewSeaServiceAttachments.seaUuid, seaUuid),
          eq(crewSeaServiceAttachments.isDeleted, false)
        )
      );
  }

  async addAttachment(
    data: Omit<InsertCrewSeaServiceAttachment, "attUuid">
  ): Promise<CrewSeaServiceAttachment> {
    const db = getDb();
    const results = await db
      .insert(crewSeaServiceAttachments)
      .values({
        ...data,
        attUuid: uuidv4(),
      })
      .returning();
    return results[0];
  }

  async softDeleteAttachment(attUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db
      .update(crewSeaServiceAttachments)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(crewSeaServiceAttachments.attUuid, attUuid))
      .returning();
    return results.length > 0;
  }

  async hardDeleteAttachment(attUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db
      .delete(crewSeaServiceAttachments)
      .where(eq(crewSeaServiceAttachments.attUuid, attUuid))
      .returning();
    return results.length > 0;
  }
}
