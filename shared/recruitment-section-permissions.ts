export const SECTION_ACTIONS = ["view", "create", "edit", "delete"] as const;
export type SectionAction = typeof SECTION_ACTIONS[number];
export const RECRUITMENT_SECTIONS = [
  "Initial Screening", "Reference Checks", "Security Checks", "Certificates",
  "Tests", "Interviews", "Training Needs", "Shortlisting",
].map((title, index) => ({ number: index + 1, key: `recruitment.part_b.b${index + 1}`, label: `B${index + 1} — ${title}` }));
export const PART_A_RESOURCE = "recruitment.part_a";
export const PART_C_SECTIONS = ["Approval","Suitable For","Recruited & Assigned To"].map((title,index)=>({
  number:9+index,key:`recruitment.part_c.c${index+1}`,label:`C${index+1} — ${title}`,
}));
export const RECRUITMENT_PERMISSION_ROWS = [
  {number:0,key:PART_A_RESOURCE,label:"Part A — Seafarer’s Particulars"},
  ...RECRUITMENT_SECTIONS,
  ...PART_C_SECTIONS,
];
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
  const section = RECRUITMENT_PERMISSION_ROWS.find(s => s.key === resource);
  return section && SECTION_ACTIONS.includes(action as SectionAction)
    ? `${section.label} — ${action[0].toUpperCase()}${action.slice(1)}` : null;
}
export function effectiveSectionRights(tab: SectionRights, denies: SectionDenial[], section: number): SectionRights {
  return Object.fromEntries(SECTION_ACTIONS.map(action => [action,
    tab[action] === true &&
    !denies.some(d => d.resource === sectionResource(section) && d.action === action),
  ])) as SectionRights;
}
export function approverSelectionActions(before: string[], selected: string[]): SectionAction[] {
  const actions: SectionAction[] = [];
  if (selected.some(value => !before.includes(value))) actions.push("create");
  if (before.some(value => !selected.includes(value))) actions.push("delete");
  if (!actions.length && JSON.stringify(before) !== JSON.stringify(selected)) actions.push("edit");
  return actions;
}
