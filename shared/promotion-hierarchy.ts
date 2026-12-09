import { promotionRankKey } from "./promotion-destinations";

export type RankPriority = "primary" | "secondary";
export type RankPriorities = Record<string, RankPriority>;
export type HierarchyChoice = { rank: string; priority: RankPriority };
export type HierarchyEdge = { source: string; choices: HierarchyChoice[] };
export class HierarchyConfigurationError extends Error {}

export function parseHierarchyPath(value: unknown): string[] {
  let path = value;
  if (typeof path === "string") {
    try { path = JSON.parse(path); } catch { throw new HierarchyConfigurationError("The saved rank path is invalid."); }
  }
  if (!Array.isArray(path) || !path.length || path.some(r => typeof r !== "string" || !r.trim())) {
    throw new HierarchyConfigurationError("Add at least one valid rank to the hierarchy.");
  }
  if (new Set(path.map(promotionRankKey)).size !== path.length) {
    throw new HierarchyConfigurationError("Each company base rank may appear only once in a hierarchy.");
  }
  return path;
}

/** Storage remains junior → senior. A primary and the next secondary are peers. */
export function hierarchyEdges(path: string[], priorities: RankPriorities = {}): HierarchyEdge[] {
  parseHierarchyPath(path);
  if (!priorities || typeof priorities !== "object" || Array.isArray(priorities) ||
      Object.entries(priorities).some(([rank, priority]) =>
        !path.includes(rank) || !["primary", "secondary"].includes(priority))) {
    throw new HierarchyConfigurationError("Rank priorities must match the current hierarchy ranks.");
  }
  const groups: HierarchyChoice[][] = [];
  for (const rank of path) {
    const priority = priorities[rank] ?? "primary";
    if (priority === "primary") groups.push([{ rank, priority }]);
    else {
      const group = groups.at(-1);
      if (!group || group.length !== 1 || groups.length === 1) {
        throw new HierarchyConfigurationError("A Secondary rank must sit directly above a Primary destination with a lower source rank. Only one Secondary is allowed per destination.");
      }
      group.push({ rank, priority });
    }
  }
  return groups.flatMap((group, index) => group.map(({ rank }) => ({
    source: rank, choices: groups[index + 1] ?? [],
  })));
}

type NamedMapping = { source: string; target: string; priority: RankPriority };
const choiceKey = (choices: HierarchyChoice[]) => choices
  .map(c => `${c.priority}:${promotionRankKey(c.rank)}`).sort().join("|");

/** Never discard a legacy explicit mapping just because the editor cannot express it. */
export function inlineHierarchyState(path: string[], stored: RankPriorities | null | undefined, mappings: NamedMapping[]) {
  // Missing choices are neutral sequential steps, not explicit Primary selections.
  const priorities: RankPriorities = { ...(stored ?? {}) };
  const keys = new Set(path.map(promotionRankKey));
  const relevant = mappings.filter(m => keys.has(promotionRankKey(m.source)));
  if (stored == null) {
    for (const row of relevant.filter(m => m.priority === "secondary")) {
      const rank = path.find(r => promotionRankKey(r) === promotionRankKey(row.target));
      if (!rank) throw new HierarchyConfigurationError("An existing destination lies outside this hierarchy.");
      priorities[rank] = "secondary";
      const primary = relevant.find(m => m.priority === "primary" &&
        promotionRankKey(m.source) === promotionRankKey(row.source));
      const primaryRank = primary && path.find(r => promotionRankKey(r) === promotionRankKey(primary.target));
      if (primaryRank) priorities[primaryRank] = "primary";
    }
  }
  const edges = hierarchyEdges(path, stored == null ? priorities : stored);
  for (const edge of edges) {
    const rows = relevant.filter(m => promotionRankKey(m.source) === promotionRankKey(edge.source));
    if (rows.length &&
        choiceKey(rows.map(m => ({ rank: m.target, priority: m.priority }))) !== choiceKey(edge.choices)) {
      throw new HierarchyConfigurationError(`Existing destinations for ${edge.source} cannot be represented by these inline priorities. No configuration was changed.`);
    }
  }
  return priorities;
}

export function assertAcyclicPromotionEdges(edges: [string, string][]) {
  const visited = new Set<string>(), visiting = new Set<string>();
  const visit = (source: string) => {
    if (visiting.has(source)) throw new HierarchyConfigurationError("Promotion destinations cannot form a circular path.");
    if (visited.has(source)) return;
    visiting.add(source);
    for (const [, target] of edges.filter(([from]) => from === source)) visit(target);
    visiting.delete(source);
    visited.add(source);
  };
  for (const [source] of edges) visit(source);
}
