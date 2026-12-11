import { describe, expect, it } from "vitest";
import { buildMenuTree as buildCatalogueTree, orderTopLevelModules, transformCrewPoolDisplayTree } from "../../client/src/modules/admin/crewPoolPermissionTree";
import type { MenuItemApi, MenuTreeItem } from "../../client/src/modules/admin/crewPoolPermissionTree";
import { TOP_NAV_MODULES } from "../../client/src/config/topNavModules";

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

  it("orders top-level modules from TOP_NAV_MODULES with Appraisals after Promotions and non-nav rows at the end, preserving keys", () => {
    const raw: MenuItemApi[] = [
      { id: 0, muid: "m-dash", name: "Dashboard", displayName: "Dashboard", route: "/dashboard", parentMenu: null, isActive: true, sortOrder: 0 },
      { id: 1, muid: "m-appr", name: "Crewing", displayName: "Appraisals", route: "/", parentMenu: null, isActive: true, sortOrder: 1 },
      { id: 2, muid: "m-rec", name: "Recruitment", displayName: "Recruitment", route: "/recruitment", parentMenu: null, isActive: true, sortOrder: 2 },
      { id: 3, muid: "m-cp", name: "Crew Pool", displayName: "Crew Pool", route: "/crew-pool", parentMenu: null, isActive: true, sortOrder: 3 },
      { id: 4, muid: "m-ves", name: "Vessel", displayName: "Vessel", route: "/vessel", parentMenu: null, isActive: true, sortOrder: 4 },
      { id: 5, muid: "m-rot", name: "Rotation", displayName: "Rotation", route: "/rotation", parentMenu: null, isActive: true, sortOrder: 5 },
      { id: 6, muid: "m-pro", name: "Promotions", displayName: "Promotions", route: "/promotions", parentMenu: null, isActive: true, sortOrder: 6 },
      { id: 7, muid: "m-extra", name: "Custom Extra", displayName: "Custom Extra", route: "/custom-extra", parentMenu: null, isActive: true, sortOrder: 7 },
      { id: 8, muid: "m-da", name: "Drugs Alcohol", displayName: "Drugs Alcohol", route: "/drugs-alcohol", parentMenu: null, isActive: true, sortOrder: 8 },
      { id: 9, muid: "m-rh", name: "Rest Hours", displayName: "Rest Hours", route: "/rest-hours", parentMenu: null, isActive: true, sortOrder: 9 },
      { id: 10, muid: "m-tr", name: "Training & Ret.", displayName: "Training & Ret.", route: "/training-retention", parentMenu: null, isActive: true, sortOrder: 10 },
      { id: 11, muid: "m-rep", name: "Reports", displayName: "Reports", route: "/reports", parentMenu: null, isActive: true, sortOrder: 11 },
      { id: 12, muid: "m-acc", name: "Account", displayName: "Account", route: "/accounts", parentMenu: null, isActive: true, sortOrder: 12 },
      { id: 13, muid: "m-adm", name: "Admin", displayName: "Admin", route: "/admin", parentMenu: null, isActive: true, sortOrder: 13 },
    ];
    const ordered = orderTopLevelModules(buildCatalogueTree(raw), TOP_NAV_MODULES);
    expect(ordered.map(n => n.displayName)).toEqual([
      "Dashboard", "Recruitment", "Crew Pool", "Vessel", "Rotation", "Promotions",
      "Appraisals", "Drugs Alcohol", "Rest Hours", "Training & Ret.", "Reports", "Account", "Admin",
      "Custom Extra",
    ]);
    expect(ordered.find(n => n.displayName === "Appraisals")?.muid).toBe("m-appr");
    expect(ordered.find(n => n.displayName === "Appraisals")?.route).toBe("/");
  });
});
