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
