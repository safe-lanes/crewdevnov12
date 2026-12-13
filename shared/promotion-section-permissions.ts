export const PROMOTION_SECTION_ACTIONS = ["view", "create", "edit", "delete"] as const;
export type PromotionSectionAction = typeof PROMOTION_SECTION_ACTIONS[number];

export const PROMOTION_REVIEW_PARTS = ["A1", "A2", "A3", "A4", "B", "C"] as const;
export type PromotionReviewPartId = typeof PROMOTION_REVIEW_PARTS[number];

export const PROMOTION_CHECKLIST_AREAS = ["checklist", "completed", "comments", "verify"] as const;
export type PromotionChecklistAreaId = typeof PROMOTION_CHECKLIST_AREAS[number];

export interface PromotionReviewSectionDef {
  part: PromotionReviewPartId;
  key: string;
  label: string;
  allowedActions: readonly PromotionSectionAction[];
  shipWriteBlocked: boolean;
  hint: string;
}

export interface PromotionChecklistRowDef {
  area: PromotionChecklistAreaId;
  key: string;
  label: string;
  allowedActions: readonly PromotionSectionAction[];
  hint: string;
}

export const PROMOTION_REVIEW_SECTIONS: readonly PromotionReviewSectionDef[] = [
  {
    part: "A1",
    key: "promotion.part_a1",
    label: "A1 Seafarer's Information",
    allowedActions: ["view"],
    shipWriteBlocked: false,
    hint: "View only. Displays seafarer profile details at the top of Part A. Inherits View from Promotions.",
  },
  {
    part: "A2",
    key: "promotion.part_a2",
    label: "A2 Minimum Promotion Criteria",
    allowedActions: ["view", "create", "edit", "delete"],
    shipWriteBlocked: false,
    hint: "View inherits from Promotions; Create, Edit and Delete inherit from Promotions All. Covers A2 criteria ticks, CES tests and criteria comments.",
  },
  {
    part: "A3",
    key: "promotion.part_a3",
    label: "A3 Identified Training Needs",
    allowedActions: ["view", "create", "edit", "delete"],
    shipWriteBlocked: false,
    hint: "View inherits from Promotions; Create, Edit and Delete inherit from Promotions All. Covers identified training needs and training comments.",
  },
  {
    part: "A4",
    key: "promotion.part_a4",
    label: "A4 Comments & Recommendations",
    allowedActions: ["view", "create", "edit", "delete"],
    shipWriteBlocked: false,
    hint: "View inherits from Promotions; Create, Edit and Delete inherit from Promotions All. Covers Part A reviewer comments and notes.",
  },
  {
    part: "B",
    key: "promotion.part_b",
    label: "Part B Approval",
    allowedActions: ["view", "create", "edit", "delete"],
    shipWriteBlocked: true,
    hint: "View inherits from Promotions; Create, Edit and Delete inherit from Promotions All. Vessel (Ship) logins cannot edit Part B.",
  },
  {
    part: "C",
    key: "promotion.part_c",
    label: "Part C Execution",
    allowedActions: ["view", "edit"],
    shipWriteBlocked: true,
    hint: "View inherits from Promotions; Edit inherits from Promotions All. Create and Delete do not apply. Vessel (Ship) logins cannot edit Part C.",
  },
];

export const PROMOTION_CHECKLIST_ROWS: readonly PromotionChecklistRowDef[] = [
  {
    area: "checklist",
    key: "promotion.checklist",
    label: "Checklist",
    allowedActions: ["view"],
    hint: "Inherits from Promotions View. Allows opening the checklist from the Promotions table or A2.5 and reading Part A.",
  },
  {
    area: "completed",
    key: "promotion.checklist_completed",
    label: "Part B — Completed & attachments",
    allowedActions: ["view", "create", "edit", "delete"],
    hint: "Inherits from Promotions View. View reads ticks and downloads attachments; Create uploads; Edit ticks/unticks Completed; Delete removes attachments.",
  },
  {
    area: "comments",
    key: "promotion.checklist_comments",
    label: "Part B — Comments",
    allowedActions: ["view", "create", "edit", "delete"],
    hint: "Inherits from Promotions View. Create adds comments; Edit and Delete apply only to the signed-in user's own comments.",
  },
  {
    area: "verify",
    key: "promotion.checklist_verify",
    label: "Part B — Verify",
    allowedActions: ["view", "create", "delete"],
    hint: "Inherits from Promotions View. Create verifies a point and enters A4 verifier information; Delete cancels own verification. Edit does not apply.",
  },
];

export const PROMOTION_LEGACY_SECTION_ROUTES = new Set([
  "/promotions/criteria-review",
  "/promotions/approval",
  "/promotions/execution",
]);

export const PROMOTION_LEGACY_SECTION_MENU_NAMES = new Set([
  "pm criteria review",
  "pm approval",
  "pm execution",
]);

export const PROMOTION_ALL_RESOURCE_DEFS = [
  ...PROMOTION_REVIEW_SECTIONS.map((s) => ({
    key: s.key,
    label: s.label,
    allowedActions: s.allowedActions,
  })),
  ...PROMOTION_CHECKLIST_ROWS.map((c) => ({
    key: c.key,
    label: c.label,
    allowedActions: c.allowedActions,
  })),
] as const;

export type PromotionSectionDenial = {
  resource: string;
  action: PromotionSectionAction;
};

export type PromotionSectionRights = Record<PromotionSectionAction, boolean>;
export type PromotionReviewSectionAccessMap = Record<PromotionReviewPartId, PromotionSectionRights>;
export type PromotionChecklistAccessMap = Record<PromotionChecklistAreaId, PromotionSectionRights>;
export type PromotionReviewSectionViewStatus = Record<PromotionReviewPartId, "Allowed" | "Restricted">;
export type PromotionChecklistViewStatus = Record<PromotionChecklistAreaId, "Allowed" | "Restricted">;

export const noPromotionSectionRights = (): PromotionSectionRights => ({
  view: false,
  create: false,
  edit: false,
  delete: false,
});

export function isSupportedPromotionDenial(resource: string, action: string): boolean {
  const def = PROMOTION_ALL_RESOURCE_DEFS.find((d) => d.key === resource);
  return Boolean(def && (def.allowedActions as readonly string[]).includes(action));
}

export function promotionSectionPermissionLabel(resource: string, action: string): string | null {
  const def = PROMOTION_ALL_RESOURCE_DEFS.find((d) => d.key === resource);
  if (!def || !(def.allowedActions as readonly string[]).includes(action)) return null;
  return `${def.label} — ${action[0].toUpperCase()}${action.slice(1)}`;
}

/**
 * Effective rights for a Promotion Review section (A1-A4, Part B, Part C):
 * - View inherits from Promotions module View (moduleView).
 * - Create, Edit, Delete inherit from Promotions All (requires moduleView && allGrants[action]).
 * - Inapplicable actions (e.g., Create/Edit/Delete on A1, Create/Delete on Part C) are always false.
 * - Ship logins are always blocked from Part B and Part C writes.
 */
export function effectivePromotionReviewSectionRights(
  source: {
    moduleView: boolean;
    allCreate: boolean;
    allEdit: boolean;
    allDelete: boolean;
  },
  denies: readonly PromotionSectionDenial[],
  part: PromotionReviewPartId,
  options?: { isShipUser?: boolean },
): PromotionSectionRights {
  const def = PROMOTION_REVIEW_SECTIONS.find((s) => s.part === part);
  if (!def) return noPromotionSectionRights();
  const isDenied = (action: PromotionSectionAction) =>
    denies.some((d) => d.resource === def.key && d.action === action);
  const supports = (action: PromotionSectionAction) => def.allowedActions.includes(action);
  const shipBlocked = def.shipWriteBlocked && options?.isShipUser === true;

  const view = supports("view") && source.moduleView === true && !isDenied("view");
  return {
    view,
    create: !shipBlocked && supports("create") && source.moduleView === true && source.allCreate === true && !isDenied("create"),
    edit: !shipBlocked && supports("edit") && source.moduleView === true && source.allEdit === true && !isDenied("edit"),
    delete: !shipBlocked && supports("delete") && source.moduleView === true && source.allDelete === true && !isDenied("delete"),
  };
}

/**
 * Effective rights for a Promotion Checklist row:
 * - Every applicable action inherits from Promotions module View (moduleView).
 * - Inapplicable actions (e.g., Create/Edit/Delete on Checklist, Edit on Verify) are always false.
 * - Part B rows also require Checklist View to open/use the checklist; their individual View/action flags
 *   reflect both their own denial and the Checklist View gate.
 */
export function effectivePromotionChecklistRights(
  moduleView: boolean,
  denies: readonly PromotionSectionDenial[],
  area: PromotionChecklistAreaId,
): PromotionSectionRights {
  const def = PROMOTION_CHECKLIST_ROWS.find((c) => c.area === area);
  if (!def) return noPromotionSectionRights();
  const isDenied = (resourceKey: string, action: PromotionSectionAction) =>
    denies.some((d) => d.resource === resourceKey && d.action === action);
  const supports = (action: PromotionSectionAction) => def.allowedActions.includes(action);

  const checklistViewAllowed = moduleView === true && !isDenied("promotion.checklist", "view");
  if (!checklistViewAllowed) return noPromotionSectionRights();

  return {
    view: supports("view") && !isDenied(def.key, "view"),
    create: supports("create") && !isDenied(def.key, "create"),
    edit: supports("edit") && !isDenied(def.key, "edit"),
    delete: supports("delete") && !isDenied(def.key, "delete"),
  };
}
