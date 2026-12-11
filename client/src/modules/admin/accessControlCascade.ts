import type { MenuTreeItem } from "./crewPoolPermissionTree";
import { BRIEFING_RESOURCE } from "@shared/crew-briefing-permissions";
import { FITNESS_RESOURCE, MEDICAL_PARTS } from "@shared/crew-medical-permissions";
import { RECRUITMENT_PERMISSION_ROWS, TAB_NAMES } from "@shared/recruitment-section-permissions";
import { PERSONAL_RESOURCE } from "@shared/crew-personal-permissions";

export const CASCADE_ACTIONS = ["view", "create", "edit", "delete"] as const;
export type CascadeAction = typeof CASCADE_ACTIONS[number];
export type MenuPermission = Record<`can${CascadeAction}`, boolean>;
export type CascadeDenial = { resource: string; action: CascadeAction };
export type CascadeDraft = {
  menus: Record<string, MenuPermission>;
  recruitment: CascadeDenial[];
  medical: CascadeDenial[];
  briefing: CascadeDenial[];
  personal?: CascadeDenial[];
};
type DenialGroup = "recruitment" | "medical" | "briefing" | "personal";
export type CascadeNode = {
  id: string;
  label: string;
  kind: "menu" | "heading" | "mirror" | DenialGroup;
  children: CascadeNode[];
  source?: string;
  menuName?: string;
  route?: string;
};
export type CascadeOptions = { vessel: boolean; operationalFitness: boolean };
export const cascadeCell = (id: string, action: CascadeAction) => `${id}:${action}`;
const emptyPermission = (): MenuPermission => ({ canview: false, cancreate: false, canedit: false, candelete: false });
const viewOnlyMenus = new Set([
  "pm criteria review", "pm approval", "pm execution", "ap seafarer info", "ap start info",
  "ap competence", "ap behavioural", "ap training needs", "ap summary", "ap office review",
  "dashboard", "training & ret.", "training", "retention", "kpis", "crew list archived",
]);

/** The DISPLAY tree is authoritative for editor traversal, never catalogue parent links. */
export function cascadeForest(tree: MenuTreeItem[]): CascadeNode[] {
  const pool = tree.find(node => node.name.trim().toLowerCase() === "crew pool");
  const database = pool?.children.find(node => node.name.trim().toLowerCase() === "crew database");
  const convert = (item: MenuTreeItem): CascadeNode => {
    const name = item.name.trim().toLowerCase();
    const node: CascadeNode = {
      id: item.muid, label: item.displayName || item.name,
      kind: item.displayOnly === "placeholder" ? "mirror" : item.displayOnly === "group" ? "heading" :
        item.displayOnly === "briefing" ? "briefing" : item.displayOnly === "personal" ? "personal" : "menu",
      menuName: name, route: item.route?.trim().toLowerCase(), children: item.children.map(convert),
    };
    if (node.kind === "briefing") {
      node.id = BRIEFING_RESOURCE;
      node.source = database?.muid;
    }
    if (node.kind === "personal") {
      node.id = PERSONAL_RESOURCE;
      node.source = database?.muid;
    }
    if (name === "cp medical") {
      node.children.push({
        id: "cascade-heading:f1", label: "F1 — Pre-joining medicals", kind: "heading",
        children: MEDICAL_PARTS.slice(0, 2).map(part => ({
          id: part.key, label: part.label, kind: "medical", source: item.muid, children: [],
        })),
      }, {
        id: MEDICAL_PARTS[2].key, label: MEDICAL_PARTS[2].label, kind: "medical", source: item.muid, children: [],
      });
    }
    if (name === "recruitment") {
      const candidateLists = node.children.filter(child =>
        TAB_NAMES.some(tab => tab.toLowerCase() === child.menuName));
      node.children = [{
        id: "cascade-heading:recruitment-lists",
        label: "Candidate lists this role can open",
        kind: "heading",
        children: candidateLists,
      }, {
        id: "cascade-heading:recruitment-sections",
        label: "Application sections — shared across all statuses",
        kind: "heading",
        children: RECRUITMENT_PERMISSION_ROWS.map(part => ({
          id: part.key, label: part.label, kind: "recruitment", source: item.muid, children: [],
        })),
      }];
    }
    return node;
  };
  return tree.filter(node =>
    ["crew pool", "recruitment", "vessel"].includes(node.name.trim().toLowerCase()) ||
    node.route?.trim().toLowerCase() === "/vessel",
  ).map(convert);
}

export function flattenCascade(nodes: CascadeNode[]): CascadeNode[] {
  return nodes.flatMap(node => [node, ...flattenCascade(node.children)]);
}

export function cascadeAvailable(node: CascadeNode, action: CascadeAction, draft: CascadeDraft,
  roots: CascadeNode[], options: CascadeOptions): boolean {
  if (node.kind === "heading" || node.kind === "mirror") return false;
  if (node.kind === "menu") {
    const name = node.menuName ?? "";
    const route = node.route ?? "";
    if (viewOnlyMenus.has(name) || route === "/vessel/crew-list/archived" || (name === "onboard medical" && !options.vessel)) {
      return action === "view";
    }
    if (route === "/vessel/crew-list/handover" || name === "handover") return action !== "edit";
    if (name === "terminated") return action === "view" || action === "edit";
    if (["cp dashboard", "cp travel id documents", "cp training certificates", "cp sea service", "cp medical"].includes(name)) {
      return action !== "delete";
    }
    // Do not alter unsupported/disabled bits, even if historical storage has them set.
    if (["rh lock", "rh unlock", "da lock / unlock"].includes(name)) return action === "view" || action === "create";
    return true;
  }
  if (node.kind === "recruitment") {
    const parent = flattenCascade(roots).find(item => item.id === node.source);
    return !!(parent && flattenCascade(parent.children).some(child => child.kind === "menu" &&
      TAB_NAMES.some(tab => tab.toLowerCase() === child.menuName) && !!draft.menus[child.id]?.[`can${action}`]));
  }
  const source = !!draft.menus[node.source ?? ""]?.[`can${action}`];
  if (options.vessel && action !== "view") return false;
  if (node.kind === "medical") return source;
  if (node.kind === "personal") return source &&
    (action === "view" || !draft.personal?.some(item => item.action === "view"));
  return source && (action === "view" || !draft.briefing.some(item => item.action === "view"));
}

export function cascadeValue(node: CascadeNode, action: CascadeAction, draft: CascadeDraft,
  roots: CascadeNode[], options: CascadeOptions): boolean {
  if (node.kind === "menu") return !!draft.menus[node.id]?.[`can${action}`];
  if (node.kind === "heading" || node.kind === "mirror") return false;
  const denials = node.kind === "personal" ? (draft.personal ?? []) : draft[node.kind];
  return cascadeAvailable(node, action, draft, roots, options) &&
    !denials.some(item => item.resource === node.id && item.action === action);
}

function writeCell(node: CascadeNode, action: CascadeAction, value: boolean, draft: CascadeDraft) {
  if (node.kind === "menu") {
    draft.menus[node.id] = { ...(draft.menus[node.id] ?? emptyPermission()), [`can${action}`]: value };
  } else if (node.kind !== "heading" && node.kind !== "mirror") {
    const rows = node.kind === "personal" ? (draft.personal ?? []) : draft[node.kind];
    const denied = rows.some(item => item.resource === node.id && item.action === action);
    if (denied === !value) return; // Preserve existing order and byte-for-byte no-op drafts.
    const next = value ? rows.filter(item => !(item.resource === node.id && item.action === action)) :
      [...rows, { resource: node.id, action }];
    if (node.kind === "personal") draft.personal = next;
    else draft[node.kind] = next;
  }
}

/** Pure draft operation. Nothing runs automatically when a role or branch is loaded. */
export function editCascade(roots: CascadeNode[], input: CascadeDraft, options: CascadeOptions,
  id: string, actions: readonly CascadeAction[], checked: boolean, protectedCells: ReadonlySet<string>,
  reset = false): { draft: CascadeDraft; protectedCells: Set<string> } {
  const parent = flattenCascade(roots).find(node => node.id === id);
  if (!parent || parent.kind !== "menu") return { draft: input, protectedCells: new Set(protectedCells) };
  const draft: CascadeDraft = { menus: { ...input.menus }, recruitment: [...input.recruitment],
    medical: [...input.medical], briefing: [...input.briefing], ...(input.personal ? { personal: [...input.personal] } : {}) };
  const protection = new Set(protectedCells);
  const parentValues = Object.fromEntries(CASCADE_ACTIONS.map(action =>
    [action, cascadeValue(parent, action, input, roots, options)])) as Record<CascadeAction, boolean>;
  if (!reset) for (const action of actions) {
    if (!cascadeAvailable(parent, action, draft, roots, options)) continue;
    writeCell(parent, action, checked, draft);
    protection.add(cascadeCell(parent.id, action));
  }
  // Unticking never sweeps descendants. Recruitment ticks never touch denials.
  if (!reset && !checked) return { draft, protectedCells: protection };
  const visit = (nodes: CascadeNode[]) => {
    for (const node of nodes) {
      for (const action of actions) {
        const key = cascadeCell(node.id, action);
        if (reset) protection.delete(key);
        if (!reset && (protection.has(key) || node.kind === "recruitment")) continue;
        if (!cascadeAvailable(node, action, draft, roots, options)) continue;
        writeCell(node, action, reset ? parentValues[action] : true, draft);
      }
      visit(node.children);
    }
  };
  visit(parent.children);
  return { draft, protectedCells: protection };
}

export function cascadeMarker(parent: CascadeNode, roots: CascadeNode[], draft: CascadeDraft,
  options: CascadeOptions, protection: ReadonlySet<string>) {
  const expected = editCascade(roots, draft, options, parent.id, CASCADE_ACTIONS, false, new Set(), true).draft;
  if (parent.menuName === "recruitment") {
    const lists = parent.children.find(child => child.id === "cascade-heading:recruitment-lists")?.children ?? [];
    const changed = lists.filter(branch => flattenCascade([branch]).some(node => CASCADE_ACTIONS.some(action =>
      cascadeAvailable(node, action, expected, roots, options) && (
        protection.has(cascadeCell(node.id, action)) ||
        cascadeValue(node, action, draft, roots, options) !== cascadeValue(node, action, expected, roots, options)
      )))).length;
    return changed ? `${changed} of ${lists.length} lists changed` : "All lists match";
  }
  const changed = parent.children.filter(branch => flattenCascade([branch]).some(node => CASCADE_ACTIONS.some(action =>
    cascadeAvailable(node, action, expected, roots, options) && (
      protection.has(cascadeCell(node.id, action)) ||
      cascadeValue(node, action, draft, roots, options) !== cascadeValue(node, action, expected, roots, options)
    )))).length;
  return changed ? `${changed} of ${parent.children.length} sections changed` : "All sections match";
}

/** Confirm every stored cell reset would change, including each shared Recruitment denial. */
export function cascadeResetChanges(roots: CascadeNode[], draft: CascadeDraft, next: CascadeDraft): string[] {
  return flattenCascade(roots).flatMap(node => CASCADE_ACTIONS.flatMap(action => {
    const before = node.kind === "menu" ? !!draft.menus[node.id]?.[`can${action}`] :
      node.kind === "heading" || node.kind === "mirror" ? false :
        (node.kind === "personal" ? (draft.personal ?? []) : draft[node.kind]).some(item => item.resource === node.id && item.action === action);
    const after = node.kind === "menu" ? !!next.menus[node.id]?.[`can${action}`] :
      node.kind === "heading" || node.kind === "mirror" ? false :
        (node.kind === "personal" ? (next.personal ?? []) : next[node.kind]).some(item => item.resource === node.id && item.action === action);
    return before === after ? [] : [`${node.label} (${node.id}) — ${action}: ${node.kind === "menu"
      ? after ? "select" : "unselect" : after ? "deny" : "clear denial"}`];
  }));
}
