import { describe, expect, it } from "vitest";
import { buildMenuTree, transformCrewPoolDisplayTree } from "../../client/src/modules/admin/crewPoolPermissionTree";
import {
  CASCADE_ACTIONS, cascadeCell, cascadeForest, cascadeMarker, cascadeResetChanges, editCascade, flattenCascade,
  type CascadeDraft, type MenuPermission,
} from "../../client/src/modules/admin/accessControlCascade";
import { FITNESS_RESOURCE } from "../../shared/crew-medical-permissions";
import { RECRUITMENT_PERMISSION_ROWS, TAB_NAMES } from "../../shared/recruitment-section-permissions";

const names = ["Crew Pool", "Crew Database", "CP Dashboard", "CP Medical", "Internal Comments",
  "Internal Actions", "Terminated", "Recruitment", "In Progress", "Recruited", "Waitlist", "Rejected", "Reports"];
const parents = [null, "Crew Pool", "Crew Pool", "Crew Pool", "Crew Database", "Crew Database",
  "Crew Pool", null, "Recruitment", "Recruitment", "Recruitment", "Recruitment", null];
const tree = transformCrewPoolDisplayTree(buildMenuTree(names.map((name, id) => ({
  id, muid: name, name, displayName: null, route: "", isActive: true, sortOrder: id, parentMenu: parents[id],
}))));
const roots = cascadeForest(tree), options = { vessel: false, operationalFitness: false };
const rights = (value = false): MenuPermission => ({
  canview: value, cancreate: value, canedit: value, candelete: value,
});
const initial = (): CascadeDraft => ({ menus: Object.fromEntries(names.map(name => [name, rights()])),
  recruitment: [], medical: [], briefing: [] });
const edit = (draft: CascadeDraft, id: string, action: typeof CASCADE_ACTIONS[number], value = true, protection = new Set<string>()) =>
  editCascade(roots, draft, options, id, [action], value, protection);

describe("approved Crew Pool and Recruitment editor cascade", () => {
  it("constructs a pure displayed tree with A–H, F1/F2 and actionless headings, excluding every other module", () => {
    const before = JSON.stringify(tree);
    const nodes = flattenCascade(roots);
    expect(nodes.some(n => n.id === "Reports")).toBe(false);
    expect(nodes.filter(n => n.kind === "medical")).toHaveLength(3);
    expect(nodes.filter(n => n.kind === "recruitment")).toHaveLength(12);
    const recruitment = nodes.find(node => node.menuName === "recruitment");
    expect(recruitment?.children.map(child => child.label)).toEqual([
      "Candidate lists this role can open",
      "Application sections — shared across all statuses",
    ]);
    expect(recruitment?.children[0].children.map(child => child.label)).toEqual([
      "In Progress", "Recruited", "Waitlist", "Rejected",
    ]);
    expect(recruitment?.children[1].children.map(child => child.id)).toEqual(RECRUITMENT_PERMISSION_ROWS.map(row => row.key));
    expect(nodes.some(n => n.label === "H — Internal comments" && n.kind === "heading")).toBe(true);
    expect(JSON.stringify(tree)).toBe(before);
  });
  it("does nothing on construction or no-edit role load", () => {
    const input = initial(), before = JSON.stringify(input);
    cascadeForest(tree);
    cascadeMarker(roots[0], roots, input, options, new Set());
    expect(JSON.stringify(input)).toBe(before);
  });
  it("fills nested descendants without expansion state and never synthesises View for Create", () => {
    const { draft } = edit(initial(), "Crew Pool", "create");
    expect(draft.menus["Crew Database"].cancreate).toBe(true);
    expect(draft.menus["Internal Comments"].cancreate).toBe(true);
    expect(draft.menus["CP Medical"].cancreate).toBe(true);
    expect(draft.menus["Terminated"].cancreate).toBe(false);
    expect(Object.values(draft.menus).every(row => !row.canview)).toBe(true);
    expect(Object.keys(draft.menus).some(key => key.startsWith("display-only"))).toBe(false);
  });
  it("unticks only the selected parent and never auto-unticks ancestors", () => {
    let { draft } = edit(initial(), "Crew Pool", "view");
    draft = edit(draft, "Crew Pool", "view", false).draft;
    expect(draft.menus["Crew Database"].canview).toBe(true);
    expect(draft.menus["Crew Pool"].canview).toBe(false);
    draft = edit(draft, "Crew Pool", "view").draft;
    draft = edit(draft, "Crew Database", "view", false).draft;
    expect(draft.menus["Crew Pool"].canview).toBe(true);
  });
  it("protects an individually edited descendant and intermediate parent across re-ticks", () => {
    let result = edit(initial(), "Crew Pool", "view");
    result = edit(result.draft, "Crew Database", "view", false, result.protectedCells);
    result = edit(result.draft, "Internal Comments", "view", false, result.protectedCells);
    result = edit(result.draft, "Crew Pool", "view", true, result.protectedCells);
    expect(result.draft.menus["Crew Database"].canview).toBe(false);
    expect(result.draft.menus["Internal Comments"].canview).toBe(false);
    expect(result.draft.menus["Internal Actions"].canview).toBe(true);
    expect(cascadeMarker(roots[0], roots, result.draft, options, result.protectedCells)).toMatch(/sections changed/);
  });
  it("Select All uses each destination's action mask and preserves disabled stored bits", () => {
    const input = initial();
    input.menus["Terminated"].cancreate = true;
    input.menus["CP Medical"].candelete = true;
    const { draft } = editCascade(roots, input, options, "Crew Pool", CASCADE_ACTIONS, true, new Set());
    expect(draft.menus["Terminated"]).toEqual({ canview: true, canedit: true, cancreate: true, candelete: false });
    expect(draft.menus["CP Medical"].candelete).toBe(true);
    expect(draft.menus["CP Dashboard"].candelete).toBe(false);
    expect(draft.menus["Vessel"]).toEqual(input.menus["Vessel"]);
  });
  it("a single action is not Select All", () => {
    const { draft } = edit(initial(), "Recruitment", "edit");
    expect(draft.menus["In Progress"]).toEqual({ ...rights(), canedit: true });
    expect(draft.menus["Recruitment"].canview).toBe(false);
  });
  for (const action of CASCADE_ACTIONS) it(`Recruitment ${action} ticks never clear ANY section denial`, () => {
    const input = initial();
    input.recruitment = RECRUITMENT_PERMISSION_ROWS.flatMap(row => CASCADE_ACTIONS.map(a => ({ resource: row.key, action: a })));
    const before = JSON.stringify(input.recruitment);
    const result = edit(input, "Recruitment", action).draft;
    expect(JSON.stringify(result.recruitment)).toBe(before);
    expect(Object.entries(input.menus)
      .filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(result.menus[key]))
      .map(([key]) => key).sort()).toEqual(["Recruitment", ...TAB_NAMES].sort());
    const selectAll = editCascade(roots, input, options, "Recruitment", CASCADE_ACTIONS, true, new Set()).draft;
    expect(JSON.stringify(selectAll.recruitment)).toBe(before);
    expect(Object.entries(input.menus)
      .filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(selectAll.menus[key]))
      .map(([key]) => key).sort()).toEqual(["Recruitment", ...TAB_NAMES].sort());
  });
  it("counts only the four candidate lists in the Recruitment parent marker", () => {
    const input = initial();
    input.menus.Recruitment.canview = true;
    input.menus["In Progress"].canview = true;
    input.menus.Recruited.canview = true;
    input.recruitment = [{ resource: RECRUITMENT_PERMISSION_ROWS[0].key, action: "view" }];
    expect(cascadeMarker(roots[1], roots, input, options, new Set())).toBe("2 of 4 lists changed");

    for (const tab of ["In Progress", "Recruited", "Waitlist", "Rejected"]) input.menus[tab].canview = true;
    expect(cascadeMarker(roots[1], roots, input, options, new Set())).toBe("All lists match");
  });
  it("reset previews every cleared Recruitment resource/action, leaves parent unchanged and clears protection", () => {
    let input = editCascade(roots, initial(), options, "Recruitment", CASCADE_ACTIONS, true, new Set()).draft;
    input.recruitment = RECRUITMENT_PERMISSION_ROWS.map(row => ({ resource: row.key, action: "view" }));
    const before = structuredClone(input), protection = new Set([cascadeCell("In Progress", "view")]);
    const result = editCascade(roots, input, options, "Recruitment", CASCADE_ACTIONS, false, protection, true);
    expect(input).toEqual(before); // Preparing confirmation is never an edit.
    expect(result.draft.recruitment).toEqual([]);
    expect(result.draft.menus["Recruitment"]).toEqual(before.menus["Recruitment"]);
    expect(result.protectedCells.size).toBe(0);
    expect(cascadeResetChanges(roots, input, result.draft).filter(row => row.endsWith("view: clear denial"))).toHaveLength(12);
  });
  it("reset preserves unavailable denials rather than granting or normalising them", () => {
    const input = initial();
    input.medical = [{ resource: FITNESS_RESOURCE, action: "delete" }];
    const result = editCascade(roots, input, options, "CP Medical", CASCADE_ACTIONS, false, new Set(), true);
    expect(result.draft.medical).toEqual(input.medical);
    expect(result.draft.menus).toEqual(input.menus);
  });
  it("vessel write caps stay independent and Fitness View follows only CP Medical", () => {
    const input = initial();
    input.medical = [{ resource: FITNESS_RESOURCE, action: "view" }, { resource: FITNESS_RESOURCE, action: "edit" }];
    const result = editCascade(roots, input, { vessel: true, operationalFitness: true },
      "Crew Pool", CASCADE_ACTIONS, true, new Set());
    expect(result.draft.medical).toEqual([{ resource: FITNESS_RESOURCE, action: "edit" }]);
    expect(result.draft.briefing).toEqual([]);
  });
  it("respects view-only and lock destination masks without erasing unsupported historical bits", () => {
    const scoped = [{ ...roots[0], children: [
      { id: "view-only", label: "Training", menuName: "training", kind: "menu" as const, children: [] },
      { id: "lock", label: "Lock", menuName: "rh lock", kind: "menu" as const, children: [] },
    ] }];
    const input = initial();
    input.menus["view-only"] = { ...rights(), cancreate: true };
    input.menus.lock = { ...rights(), canedit: true };
    const result = editCascade(scoped, input, options, "Crew Pool", CASCADE_ACTIONS, true, new Set());
    expect(result.draft.menus["view-only"]).toEqual({ canview: true, cancreate: true, canedit: false, candelete: false });
    expect(result.draft.menus.lock).toEqual({ canview: true, cancreate: true, canedit: true, candelete: false });
  });
  it("retains a customised Medical denial during cascade but lets deliberate reset overwrite it", () => {
    const input = initial();
    input.medical = [{ resource: FITNESS_RESOURCE, action: "view" }];
    const protectedCells = new Set([cascadeCell(FITNESS_RESOURCE, "view")]);
    const result = editCascade(roots, input, options, "Crew Pool", ["view"], true, protectedCells);
    expect(result.draft.medical).toEqual(input.medical);
    const reset = editCascade(roots, result.draft, options, "Crew Pool", CASCADE_ACTIONS, false, result.protectedCells, true);
    expect(reset.draft.medical).toEqual([]);
    expect(reset.protectedCells.has(cascadeCell(FITNESS_RESOURCE, "view"))).toBe(false);
  });
});
