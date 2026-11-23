export const SECTION_ACTIONS = ["view", "create", "edit", "delete"] as const;
export type SectionAction = typeof SECTION_ACTIONS[number];
export const RECRUITMENT_SECTIONS = [
  "Initial Screening", "Reference Checks", "Security Checks", "Certificates",
  "Tests", "Interviews", "Training Needs", "Shortlisting",
].map((title, index) => ({ number: index + 1, key: `recruitment.part_b.b${index + 1}`, label: `B${index + 1} — ${title}` }));
export type SectionDenial = { resource: string; action: SectionAction };
export const TAB_NAMES = ["In Progress", "Recruited", "Waitlist", "Rejected"] as const;
export type SectionRights = Record<SectionAction, boolean>;
export const noSectionRights = (): SectionRights => ({ view:false, create:false, edit:false, delete:false });
export function sectionResource(section: number) {
  const entry = RECRUITMENT_SECTIONS.find(s => s.number === section);
  if (!entry) throw Error("Unknown Recruitment section");
  return entry.key;
}
export function sectionPermissionLabel(resource: string, action: string) {
  const section = RECRUITMENT_SECTIONS.find(s => s.key === resource);
  return section && SECTION_ACTIONS.includes(action as SectionAction)
    ? `${section.label} — ${action[0].toUpperCase()}${action.slice(1)}` : null;
}
export function effectiveSectionRights(tab: { view:boolean; edit:boolean }, denies: SectionDenial[], section: number): SectionRights {
  return Object.fromEntries(SECTION_ACTIONS.map(action => [action,
    (action === "view" ? tab.view : tab.edit) &&
    !denies.some(d => d.resource === sectionResource(section) && d.action === action),
  ])) as SectionRights;
}
