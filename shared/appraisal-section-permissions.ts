export const APPRAISAL_SECTION_ACTIONS = ["view", "create", "edit", "delete"] as const;
export type AppraisalSectionAction = typeof APPRAISAL_SECTION_ACTIONS[number];

export const APPRAISAL_PARTS = ["A", "B", "C", "D", "E", "F", "G"] as const;
export type AppraisalPartId = typeof APPRAISAL_PARTS[number];

export const APPRAISAL_SECTIONS: ReadonlyArray<{
  part: AppraisalPartId;
  key: string;
  label: string;
  legacyMenuName: string;
}> = [
  { part: "A", key: "appraisal.part_a", label: "Part A — Seafarer's Information", legacyMenuName: "AP Seafarer Info" },
  { part: "B", key: "appraisal.part_b", label: "Part B — Information at Start of Appraisal", legacyMenuName: "AP Start Info" },
  { part: "C", key: "appraisal.part_c", label: "Part C — Competence Assessment", legacyMenuName: "AP Competence" },
  { part: "D", key: "appraisal.part_d", label: "Part D — Behavioural Assessment", legacyMenuName: "AP Behavioural" },
  { part: "E", key: "appraisal.part_e", label: "Part E — Training Needs & Development", legacyMenuName: "AP Training Needs" },
  { part: "F", key: "appraisal.part_f", label: "Part F — Summary & Recommendations", legacyMenuName: "AP Summary" },
  { part: "G", key: "appraisal.part_g", label: "Part G — Office Review & Follow-up", legacyMenuName: "AP Office Review" },
];

export const APPRAISAL_LEGACY_SECTION_MENU_NAMES = new Set(
  APPRAISAL_SECTIONS.map((s) => s.legacyMenuName.toLowerCase()),
);

export type AppraisalSectionDenial = {
  resource: string;
  action: AppraisalSectionAction;
};

export type AppraisalSectionRights = Record<AppraisalSectionAction, boolean>;
export type AppraisalPartAccessMap = Record<AppraisalPartId, AppraisalSectionRights>;
export type AppraisalSectionViewStatus = Record<AppraisalPartId, "Allowed" | "Restricted">;

export const noAppraisalSectionRights = (): AppraisalSectionRights => ({
  view: false,
  create: false,
  edit: false,
  delete: false,
});

export function appraisalSectionKey(part: AppraisalPartId): string {
  const entry = APPRAISAL_SECTIONS.find((s) => s.part === part);
  if (!entry) throw new Error(`Unknown Appraisal section: ${part}`);
  return entry.key;
}

export function appraisalSectionPermissionLabel(resource: string, action: string): string | null {
  const section = APPRAISAL_SECTIONS.find((s) => s.key === resource);
  return section && APPRAISAL_SECTION_ACTIONS.includes(action as AppraisalSectionAction)
    ? `${section.label} — ${action[0].toUpperCase()}${action.slice(1)}`
    : null;
}

export function effectiveAppraisalSectionRights(
  parentRights: AppraisalSectionRights,
  denies: readonly AppraisalSectionDenial[],
  part: AppraisalPartId,
  options?: { isShipUser?: boolean },
): AppraisalSectionRights {
  const key = appraisalSectionKey(part);
  const shipPartGWriteBlocked = part === "G" && options?.isShipUser === true;
  return {
    view: parentRights.view === true && !denies.some((d) => d.resource === key && d.action === "view"),
    create: !shipPartGWriteBlocked && parentRights.create === true && !denies.some((d) => d.resource === key && d.action === "create"),
    edit: !shipPartGWriteBlocked && parentRights.edit === true && !denies.some((d) => d.resource === key && d.action === "edit"),
    delete: !shipPartGWriteBlocked && parentRights.delete === true && !denies.some((d) => d.resource === key && d.action === "delete"),
  };
}
