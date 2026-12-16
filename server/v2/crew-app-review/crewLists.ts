import { asc, eq } from "drizzle-orm";
import type { CrewListName, CrewSectionKey } from "../../../shared/v2/crew-app/sections";
import { CREW_SECTIONS } from "../../../shared/v2/crew-app/sections";
import type { CrewForms, CrewListOption } from "../../../shared/v2/crew-app/types";
import { masterCountries, masterLicensesDce, masterNationalities } from "../../../shared/schema";
import { admCompanyTrainingsV2 } from "../../../shared/v2/admin/schema";
import { masterTravelDocumentTypes } from "../../../shared/v2/masters/schema";
import { getDb } from "../db";

const UUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

interface ListRow {
  value: string | null;
  label: string | null;
  isActive?: boolean | null;
  isDeleted?: boolean | null;
  abbr?: string | null;
  requirement?: string | null;
}
export type CrewLists = Record<CrewListName, Map<string, ListRow>>;

/** Master lists behind the form fields. Inactive rows stay in, so that saved codes still get a name. */
export async function loadCrewLists(): Promise<CrewLists> {
  const db = getDb();
  const [countries, nationalities, documentTypes, licenses, courses]: ListRow[][] = await Promise.all([
    db
      .select({ value: masterCountries.countryUuid, label: masterCountries.countryName, isActive: masterCountries.isActive, isDeleted: masterCountries.isDeleted })
      .from(masterCountries).orderBy(asc(masterCountries.countryName)),
    db
      .select({ value: masterNationalities.natUuid, label: masterNationalities.nationality, isDeleted: masterNationalities.isDeleted })
      .from(masterNationalities).orderBy(asc(masterNationalities.nationality)),
    db
      .select({ value: masterTravelDocumentTypes.entryId, label: masterTravelDocumentTypes.name, isActive: masterTravelDocumentTypes.isActive, isDeleted: masterTravelDocumentTypes.isDeleted })
      .from(masterTravelDocumentTypes).orderBy(asc(masterTravelDocumentTypes.name)),
    db
      .select({
        value: masterLicensesDce.entryId, label: masterLicensesDce.name, abbr: masterLicensesDce.shortCode,
        requirement: masterLicensesDce.description, isActive: masterLicensesDce.isActive, isDeleted: masterLicensesDce.isDeleted,
      })
      .from(masterLicensesDce).orderBy(asc(masterLicensesDce.sortOrder)),
    db
      .select({
        value: admCompanyTrainingsV2.companyId, label: admCompanyTrainingsV2.trainingLabel,
        abbr: admCompanyTrainingsV2.abr, requirement: admCompanyTrainingsV2.requirement,
      })
      .from(admCompanyTrainingsV2).where(eq(admCompanyTrainingsV2.isDeleted, false))
      .orderBy(asc(admCompanyTrainingsV2.trainingLabel)),
  ]);

  const index = (rows: ListRow[]) =>
    new Map(rows.filter((row) => row.value && row.label).map((row): [string, ListRow] => [row.value!, row]));
  return {
    countries: index(countries),
    nationalities: index(nationalities),
    documentTypes: index(documentTypes),
    licenses: index(licenses),
    courses: index(courses),
  };
}

const isOffered = (row: ListRow | undefined): row is ListRow => !!row && row.isActive !== false && !row.isDeleted;

export function isListValue(lists: CrewLists, list: CrewListName, value: string): boolean {
  return isOffered(lists[list].get(value));
}

/** What the mobile app needs to draw its forms. */
export function toCrewForms(lists: CrewLists): CrewForms {
  const options = (name: CrewListName): CrewListOption[] =>
    Array.from(lists[name].values()).filter(isOffered).map((row) => ({ value: row.value!, label: row.label!.trim() }));
  return {
    sections: CREW_SECTIONS,
    lists: {
      countries: options("countries"),
      nationalities: options("nationalities"),
      documentTypes: options("documentTypes"),
      licenses: options("licenses"),
      courses: options("courses"),
    },
  };
}

/** Text shown for a saved value: the name behind a code, or the value itself. */
export function displayValue(lists: CrewLists, section: CrewSectionKey, name: string, value: string | null): string | null {
  if (value === null) return null;
  const field = CREW_SECTIONS[section].fields.find((item) => item.name === name);
  if (!field?.list) return value;
  return lists[field.list].get(value)?.label ?? (UUID_PATTERN.test(value) ? "Unknown" : value);
}
