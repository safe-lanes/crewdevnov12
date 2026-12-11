import { TOP_NAV_MODULES, type TopNavModuleDef } from "@/config/topNavModules";

export interface MenuItemApi {
  id: number;
  muid: string;
  name: string;
  displayName: string | null;
  route: string;
  parentMenu: string | null;
  isActive: boolean;
  sortOrder: number | null;
}

export interface MenuTreeItem {
  muid: string;
  name: string;
  displayName: string | null;
  route?: string;
  children: MenuTreeItem[];
  displayOnly?: "placeholder" | "group" | "briefing" | "personal";
}

export function buildMenuTree(menus: MenuItemApi[]): MenuTreeItem[] {
  const map = new Map<string, MenuTreeItem>();
  const roots: MenuTreeItem[] = [];

  for (const menu of menus) {
    map.set(menu.muid, {
      muid: menu.muid,
      name: menu.name,
      displayName: menu.displayName,
      route: menu.route,
      children: [],
    });
  }

  for (const menu of menus) {
    const node = map.get(menu.muid)!;
    if (menu.parentMenu && map.has(menu.parentMenu)) {
      map.get(menu.parentMenu)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
}

const CREW_POOL_PART_LABELS: Record<string, string> = {
  "cp dashboard": "A — Dashboard",
  "cp travel id documents": "C — Travel & ID documents",
  "cp training certificates": "D — Training & certificates",
  "cp sea service": "E — Sea service",
  "cp medical": "F — Medical",
};

function matches(node: MenuTreeItem, name: string): boolean {
  const normalizedName = name.trim().toLowerCase();
  return node.name.trim().toLowerCase() === normalizedName ||
    node.displayName?.trim().toLowerCase() === normalizedName;
}

function findInBranch(root: MenuTreeItem, predicate: (node: MenuTreeItem) => boolean): MenuTreeItem[] {
  const found: MenuTreeItem[] = [];
  const visit = (node: MenuTreeItem) => {
    if (predicate(node)) found.push(node);
    node.children.forEach(visit);
  };
  visit(root);
  return found;
}

function copyWithChildren(node: MenuTreeItem, children: MenuTreeItem[]): MenuTreeItem {
  return { ...node, children };
}

function displayLabel(node: MenuTreeItem, label: string): MenuTreeItem {
  return { ...node, displayName: label };
}

function placeholder(part: "G", label: string): MenuTreeItem {
  return {
    muid: `display-only:crew-pool:${part}`,
    name: label,
    displayName: `${part} — ${label}`,
    children: [],
    displayOnly: "placeholder",
  };
}

/**
 * Returns a display-only copy of the tree with the Crew Pool form hierarchy.
 * Original menu nodes retain their resource muids and names; this function
 * never edits the input tree or creates permission-backed placeholder nodes.
 */
export function transformCrewPoolDisplayTree(tree: MenuTreeItem[]): MenuTreeItem[] {
  const crewPool = tree.find(node => matches(node, "Crew Pool"));
  if (!crewPool) return tree;

  const crewDatabase = crewPool.children.find(node => matches(node, "Crew Database"));
  if (!crewDatabase) return tree;

  const crewPoolNodes = findInBranch(crewPool, node =>
    Object.keys(CREW_POOL_PART_LABELS).some(name => matches(node, name)),
  );
  const databaseNodes = findInBranch(crewDatabase, node =>
    Object.keys(CREW_POOL_PART_LABELS).some(name => matches(node, name)),
  );
  const partNodes = [...crewPoolNodes, ...databaseNodes].filter(
    (node, index, all) => all.findIndex(other => other.muid === node.muid) === index,
  );
  const internalComments = findInBranch(crewDatabase, node => matches(node, "Internal Comments"));
  const internalActions = findInBranch(crewDatabase, node => matches(node, "Internal Actions"));
  const internalNodes = [...internalComments, ...internalActions];
  const movedMuids = new Set([...partNodes, ...internalNodes].map(node => node.muid));
  const labelsByMuid = new Map(
    partNodes.map(node => [
      node.muid,
      CREW_POOL_PART_LABELS[node.name.trim().toLowerCase()] ??
        CREW_POOL_PART_LABELS[node.displayName?.trim().toLowerCase() ?? ""],
    ]),
  );
  const internalLabels = new Map<string, string>();
  internalComments.forEach(node => internalLabels.set(node.muid, "H1 — Comments"));
  internalActions.forEach(node => internalLabels.set(node.muid, "H2 — Actions"));

  const rewriteBranch = (node: MenuTreeItem): MenuTreeItem => {
    const rewrittenChildren = node.children
      .filter(child => !movedMuids.has(child.muid))
      .map(child => rewriteBranch(child));
    if (node.muid === crewDatabase.muid) {
      const unknownChildren = rewrittenChildren;
      const labelledParts = partNodes.map(part => displayLabel(part, labelsByMuid.get(part.muid)!));
      const comments = internalComments.map(item => displayLabel(item, internalLabels.get(item.muid)!));
      const actions = internalActions.map(item => displayLabel(item, internalLabels.get(item.muid)!));
      const internalGroup: MenuTreeItem = {
        muid: "display-only:crew-pool:H",
        name: "Internal comments",
        displayName: "H — Internal comments",
        children: [...comments, ...actions],
        displayOnly: "group",
      };
      const orderedParts: MenuTreeItem[] = [
        ...labelledParts.filter(item => item.displayName?.startsWith("A —")),
          { muid: "display-only:crew-pool:B", name: "Personal details",
            displayName: "B — Personal details", children: [], displayOnly: "personal" },
        ...labelledParts.filter(item => item.displayName?.startsWith("C —")),
        ...labelledParts.filter(item => item.displayName?.startsWith("D —")),
        ...labelledParts.filter(item => item.displayName?.startsWith("E —")),
        ...labelledParts.filter(item => item.displayName?.startsWith("F —")),
        {...placeholder("G", "Briefing & debriefing"),displayOnly:"briefing"},
        internalGroup,
        ...unknownChildren,
      ];
      return copyWithChildren(node, orderedParts);
    }
    return copyWithChildren(node, rewrittenChildren);
  };

  const rewrittenPoolChildren = crewPool.children
    .filter(child => !movedMuids.has(child.muid))
    .map(child => rewriteBranch(child));
  const rewrittenPool = copyWithChildren(crewPool, rewrittenPoolChildren);
  return tree.map(node => node.muid === crewPool.muid ? rewrittenPool : node);
}

function matchesRouteOrName(node: MenuTreeItem, route: string, fallbackName?: string): boolean {
  const nodeRoute = node.route?.trim().toLowerCase();
  if (nodeRoute && nodeRoute === route) return true;
  return fallbackName ? matches(node, fallbackName) : false;
}

/**
 * Returns a display-only copy of the tree with the Vessel section restructured
 * to mirror the Vessel screen:
 * Vessel
 *   Vessel Database
 *     Crew List
 *       Crew List Appraisal
 *       Handover
 *       Crew List Archived
 *     Training Matrix
 *     Officer Matrix
 *     Planning
 *     Doctor Visits
 *     (...any extra active Vessel children)
 *
 * Original menu nodes retain their resource muids, names, and routes; this
 * function never mutates the input tree or alters stored grants.
 */
export function transformVesselDisplayTree(tree: MenuTreeItem[]): MenuTreeItem[] {
  const vessel = tree.find(node => matchesRouteOrName(node, "/vessel", "Vessel"));
  if (!vessel) return tree;

  const vesselDatabase = vessel.children.find(node =>
    matchesRouteOrName(node, "/vessel/vessel-database", "Vessel Database"),
  );
  if (!vesselDatabase) return tree;

  const allDescendants = findInBranch(vessel, node => node.muid !== vessel.muid);
  const pick = (route: string, fallbackName?: string): MenuTreeItem | undefined =>
    allDescendants.find(node => matchesRouteOrName(node, route, fallbackName));

  const crewList = pick("/vessel/crew-list", "Crew List");
  const crewListAppraisal = pick("/vessel/crew-list/appraisal");
  const handover = pick("/vessel/crew-list/handover", "Handover");
  const crewListArchived = pick("/vessel/crew-list/archived", "Crew List archived");
  const trainingMatrix = pick("/vessel/training-matrix", "Training Matrix");
  const officerMatrix = pick("/vessel/officer-matrix", "Officer Matrix");
  const planning = pick("/vessel/planning", "Planning");
  const doctorVisits = pick("/vessel/onboard-medical", "Onboard Medical");

  const placedMuids = new Set<string>(
    [
      vesselDatabase,
      crewList,
      crewListAppraisal,
      handover,
      crewListArchived,
      trainingMatrix,
      officerMatrix,
      planning,
      doctorVisits,
    ]
      .filter((n): n is MenuTreeItem => Boolean(n))
      .map(n => n.muid),
  );

  const extraChildren = vessel.children.filter(child => !placedMuids.has(child.muid));

  const crewListChildren: MenuTreeItem[] = [];
  if (crewListAppraisal) {
    crewListChildren.push(copyWithChildren(displayLabel(crewListAppraisal, "Crew List Appraisal"), crewListAppraisal.children));
  }
  if (handover) {
    crewListChildren.push(copyWithChildren(handover, handover.children));
  }
  if (crewListArchived) {
    crewListChildren.push(copyWithChildren(displayLabel(crewListArchived, "Crew List Archived"), crewListArchived.children));
  }

  const databaseChildren: MenuTreeItem[] = [];
  if (crewList) {
    const crewListExtras = crewList.children.filter(child => !placedMuids.has(child.muid));
    databaseChildren.push(copyWithChildren(crewList, [...crewListChildren, ...crewListExtras]));
  } else {
    databaseChildren.push(...crewListChildren);
  }
  if (trainingMatrix) databaseChildren.push(copyWithChildren(trainingMatrix, trainingMatrix.children));
  if (officerMatrix) databaseChildren.push(copyWithChildren(officerMatrix, officerMatrix.children));
  if (planning) databaseChildren.push(copyWithChildren(planning, planning.children));
  if (doctorVisits) databaseChildren.push(copyWithChildren(doctorVisits, doctorVisits.children));
  databaseChildren.push(...extraChildren);

  const rewrittenDatabase = copyWithChildren(vesselDatabase, databaseChildren);
  const rewrittenVessel = copyWithChildren(vessel, [rewrittenDatabase]);
  return tree.map(node => node.muid === vessel.muid ? rewrittenVessel : node);
}

/**
 * Orders top-level Access Control modules to match the application's top navigation bar
 * (from the same TOP_NAV_MODULES source). Any module not shown in the top navigation
 * stays at the end in its existing relative order. Display-only: never alters resource
 * keys, routes, names, or stored grants.
 */
export function orderTopLevelModules(
  tree: MenuTreeItem[],
  navModules: readonly TopNavModuleDef[] = TOP_NAV_MODULES,
): MenuTreeItem[] {
  const rankOf = (node: MenuTreeItem): number => {
    const nodeRoute = node.route?.trim().toLowerCase() ?? "";
    const nodeName = node.name.trim().toLowerCase();
    const nodeDisplay = node.displayName?.trim().toLowerCase() ?? "";
    const idx = navModules.findIndex((mod) => {
      const modHref = mod.href.trim().toLowerCase();
      const modMenu = mod.menuName.trim().toLowerCase();
      const modLabel = mod.label.trim().toLowerCase();
      return (
        (nodeRoute !== "" && nodeRoute === modHref) ||
        nodeName === modMenu ||
        nodeDisplay === modLabel
      );
    });
    return idx === -1 ? Number.MAX_SAFE_INTEGER : idx;
  };

  return tree
    .map((node, originalIndex) => ({ node, rank: rankOf(node), originalIndex }))
    .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.originalIndex - b.originalIndex))
    .map((entry) => entry.node);
}
