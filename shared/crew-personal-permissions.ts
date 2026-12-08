export const PERSONAL_RESOURCE = "crew_database.part_b" as const;
export const PERSONAL_LABEL = "B — Personal details";
export const PERSONAL_ACTIONS = ["view", "create", "edit", "delete"] as const;
export type PersonalAction = typeof PERSONAL_ACTIONS[number];
export type PersonalRights = Record<PersonalAction, boolean>;
export type PersonalDenial = { resource: typeof PERSONAL_RESOURCE; action: PersonalAction };
export const noPersonalRights = (): PersonalRights => ({view:false,create:false,edit:false,delete:false});
export function effectivePersonalRights(source:PersonalRights,denies:readonly PersonalDenial[]):PersonalRights {
  return Object.fromEntries(PERSONAL_ACTIONS.map(action=>[action,
    source[action]&&!denies.some(d=>d.action===action)&&
    (action==="view"||!denies.some(d=>d.action==="view"))])) as PersonalRights;
}
export const PERSONAL_HELP = "Identity and crewing fields (given, middle and family names; present rank; photo; nationality; both crew IDs; vessel type; manning agent; crew pool; rank applied for; recruitment date; availability and next availability) keep their existing permissions and are not controlled by this row. This row controls private particulars by narrowing the corresponding Crew Database action; it never grants access. Also shown in Vessel → Crew List, Officer Matrix and Planning. Controlled by those screens' rows.";
export const PERSONAL_CORE_FIELDS = new Set(["dob","gender"]);
export const PERSONAL_DETAIL_FIELDS = new Set(["heightCm","weightKg","bmi","ageInYears",
  "placeOfBirthCity","placeOfBirthCountryUuid","nativeLanguageUuid","foreignLanguages","englishProficiency"]);
export const PERSONAL_LEGACY_FIELDS = new Set(["dateOfBirth","age","gender","placeOfBirthCity",
  "placeOfBirthCountry","heightCm","weightKg","bmi","nativeLanguage","foreignLanguages","englishProficiency",
  "countryOfResidence","nearestAirport","residentialAddressLine1","residentialAddressLine2","contactLandline",
  "mobile","email","maritalStatus","numberOfDependentChildren","fatherName","motherName",
  "spouseFirstName","spouseMiddleName","spouseFamilyName","spouseDateOfBirth","children",
  "nokFirstName","nokMiddleName","nokFamilyName","nokTelephone","nokEmail","nokAddress","nokRelationship"]);
