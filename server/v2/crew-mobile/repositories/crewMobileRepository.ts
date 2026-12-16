import { and, asc, eq, inArray } from "drizzle-orm";
import type { AnyPgColumn, AnyPgTable } from "drizzle-orm/pg-core";
import { getDb } from "../../db";
import { crewMembersV2, crewVesselTypesApplied } from "../../../../shared/v2/crew-pool/schema";
import { vesselPlanningV2 } from "../../../../shared/v2/vessel/schema";
import {
  masterCountries,
  masterLanguages,
  masterManningAgents,
  masterNationalities,
  masterPorts,
  masterVessels,
  masterVesselTypes,
} from "../../../../shared/schema";
import { liveRankText } from "../../shared/ranks/liveCrewRankColumns";

type Value = string | null | undefined;
export type NameLookup = (value: Value) => string | null;

const UUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Names for saved master-data codes. Older rows hold the name itself instead of a uuid, so an
 * unknown value is returned as saved, except a uuid, which would mean nothing to a reader.
 */
async function loadNames(
  table: AnyPgTable,
  uuidColumn: AnyPgColumn,
  nameColumn: AnyPgColumn,
  values: Value[],
): Promise<NameLookup> {
  // Only uuids are looked up: some of these key columns are of database type uuid and reject text.
  const uuids = Array.from(
    new Set(values.map((value) => value?.trim()).filter((v): v is string => !!v && UUID_PATTERN.test(v))),
  );
  const rows: Array<{ uuid: string; name: string | null }> = uuids.length
    ? await getDb().select({ uuid: uuidColumn, name: nameColumn }).from(table).where(inArray(uuidColumn, uuids))
    : [];
  const names = new Map(rows.map((row) => [row.uuid, row.name]));
  return (value) => {
    const text = value?.trim();
    if (!text) return null;
    return names.get(text) ?? (UUID_PATTERN.test(text) ? null : text);
  };
}

export const crewMobileRepository = {
  countryNames: (values: Value[]) =>
    loadNames(masterCountries, masterCountries.countryUuid, masterCountries.countryName, values),
  languageNames: (values: Value[]) =>
    loadNames(masterLanguages, masterLanguages.langUuid, masterLanguages.languageName, values),
  nationalityNames: (values: Value[]) =>
    loadNames(masterNationalities, masterNationalities.natUuid, masterNationalities.nationality, values),
  vesselTypeNames: (values: Value[]) =>
    loadNames(masterVesselTypes, masterVesselTypes.vtUuid, masterVesselTypes.vesselType, values),
  manningAgentNames: (values: Value[]) =>
    loadNames(masterManningAgents, masterManningAgents.id, masterManningAgents.name, values),
  vesselNames: (values: Value[]) =>
    loadNames(masterVessels, masterVessels.vesselUuid, masterVessels.vessel, values),
  portNames: (values: Value[]) => loadNames(masterPorts, masterPorts.portUuid, masterPorts.name, values),

  async findAppliedVesselTypes(crewUuid: string): Promise<Array<string | null>> {
    const rows: Array<{ vesselTypeUuid: string | null }> = await getDb()
      .select({ vesselTypeUuid: crewVesselTypesApplied.vesselTypeUuid })
      .from(crewVesselTypesApplied)
      .where(and(eq(crewVesselTypesApplied.crewUuid, crewUuid), eq(crewVesselTypesApplied.isDeleted, false)))
      .orderBy(asc(crewVesselTypesApplied.sortOrder));
    return rows.map((row) => row.vesselTypeUuid);
  },

  /** Confirmed plans in which this crew member is the one joining, earliest first. */
  async findConfirmedJoinings(crewUuid: string) {
    return getDb()
      .select({
        rank: vesselPlanningV2.rank,
        status: vesselPlanningV2.joiningStatus,
        joiningPortUuid: vesselPlanningV2.joiningPortUuid,
        joiningDate: vesselPlanningV2.relieverSignOnDate,
        contractMonths: vesselPlanningV2.relieverContractPeriodMonths,
        vessel: masterVessels.vessel,
        imoNumber: masterVessels.imoNumber,
        vesselType: masterVessels.vesselType,
        flag: masterVessels.flag,
        relievedUuid: crewMembersV2.crewUuid,
        relievedFirstName: crewMembersV2.firstName,
        relievedFamilyName: crewMembersV2.familyName,
        relievedRank: liveRankText.crewPresentRank,
      })
      .from(vesselPlanningV2)
      .leftJoin(masterVessels, eq(vesselPlanningV2.vesselUuid, masterVessels.vesselUuid))
      .leftJoin(crewMembersV2, eq(vesselPlanningV2.crewUuid, crewMembersV2.crewUuid))
      .where(
        and(
          eq(vesselPlanningV2.relieverCrewUuid, crewUuid),
          eq(vesselPlanningV2.joiningStatus, "Confirmed"),
          eq(vesselPlanningV2.isRelieverArchived, false),
          eq(vesselPlanningV2.isArchived, false),
          eq(vesselPlanningV2.isDeleted, false),
        ),
      )
      .orderBy(asc(vesselPlanningV2.relieverSignOnDate));
  },
};
