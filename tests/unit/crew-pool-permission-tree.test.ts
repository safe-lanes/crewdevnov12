import { describe, expect, it } from "vitest";
import { buildMenuTree as buildCatalogueTree, transformCrewPoolDisplayTree } from "../../client/src/modules/admin/crewPoolPermissionTree";
import type { MenuItemApi, MenuTreeItem } from "../../client/src/modules/admin/crewPoolPermissionTree";

function fixture(): MenuItemApi[] {
  return [
    ["pool", "Crew Pool", null], ["database", "Crew Database", "pool"],
    ["dashboard", "CP Dashboard", "pool"], ["travel", "CP Travel ID Documents", "pool"],
    ["training", "CP Training Certificates", "pool"], ["sea", "CP Sea Service", "pool"],
    ["medical", "CP Medical", "pool"], ["terminated", "Terminated", "pool"],
    ["cp-internal-comments", "Internal Comments", "database"],
    ["cp-internal-actions", "Internal Actions", "database"],
    ["vessel", "Vessel", null], ["other", "Unrelated", "vessel"],
  ].map(([muid, name, parentMenu], id) => ({
    id, muid: muid!, name: name!, parentMenu, displayName: null,
    route: `/fixture/${muid}`, isActive: true, sortOrder: id,
  }));
}
function flatten(nodes: MenuTreeItem[]): MenuTreeItem[] {
  return nodes.flatMap(node => [node, ...flatten(node.children)]);
}
const buildMenuTree = (menus: MenuItemApi[]) => transformCrewPoolDisplayTree(buildCatalogueTree(menus));

describe("Crew Pool permission tree display hierarchy", () => {
  it("orders A through H under Crew Database and leaves Terminated directly under Crew Pool", () => {
    const pool = buildMenuTree(fixture()).find(node => node.muid === "pool")!;
    expect(pool.children.map(node => node.muid)).toEqual(["database", "terminated"]);
    const database = pool.children[0];
    expect(database.children.map(node => node.displayName)).toEqual([
      "A — Dashboard", "B — Personal details", "C — Travel & ID documents",
      "D — Training & certificates", "E — Sea service", "F — Medical",
      "G — Briefing & debriefing", "H — Internal comments",
    ]);
    const internal = database.children[7];
    expect(internal.children.map(node => [node.muid, node.name, node.displayName])).toEqual([
      ["cp-internal-comments", "Internal Comments", "H1 — Comments"],
      ["cp-internal-actions", "Internal Actions", "H2 — Actions"],
    ]);
  });

  it("preserves each original resource key and name exactly once without mutating the catalogue", () => {
    const menus = fixture();
    const original = structuredClone(menus);
    const rows = flatten(buildMenuTree(menus));
    for (const menu of menus) {
      const found = rows.filter(node => node.muid === menu.muid);
      expect(found).toHaveLength(1);
      expect(found[0].name).toBe(menu.name);
    }
    expect(menus).toEqual(original);
    // Display-only rows cannot become grant-bearing menus.
    const extras = rows.filter(node => !menus.some(menu => menu.muid === node.muid));
    expect(extras).toHaveLength(3);
    expect(extras.every(node => !!node.displayOnly)).toBe(true);
  });

  it("does not regroup, relabel or drop an unrelated module", () => {
    const vessel = buildMenuTree(fixture()).find(node => node.muid === "vessel");
    expect(vessel).toEqual({
      muid: "vessel", name: "Vessel", displayName: null, route: "/fixture/vessel",
      children: [{ muid: "other", name: "Unrelated", displayName: null, route: "/fixture/other", children: [] }],
    });
  });

  it("retains unknown Crew Database children and does not invent missing permission resources", () => {
    const menus = fixture().filter(menu => menu.muid !== "training");
    menus.push({ ...menus[0], muid: "future", name: "Future existing row", parentMenu: "database" });
    const rows = flatten(buildMenuTree(menus));
    expect(rows.filter(node => node.muid === "future")).toHaveLength(1);
    expect(rows.some(node => node.name === "CP Training Certificates")).toBe(false);
  });
});
