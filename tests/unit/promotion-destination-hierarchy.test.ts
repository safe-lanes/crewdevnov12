import { describe, expect, it } from "vitest";
import { assertAcyclicPromotionEdges, hierarchyEdges, inlineHierarchyState, parseHierarchyPath } from "../../shared/promotion-hierarchy";
import { legacyPromotionSource } from "../../shared/promotion-destinations";
import { findNextPromotionRank, shouldShowInPromotionsTable } from "../../client/src/modules/promotions/promotionUtils";

describe("Inline hierarchy interpretation", () => {
  it("preserves the all-primary legacy ladder", () => {
    expect(hierarchyEdges(["Junior", "Senior", "Chief"])).toEqual([
      { source: "Junior", choices: [{ rank: "Senior", priority: "primary" }] },
      { source: "Senior", choices: [{ rank: "Chief", priority: "primary" }] },
      { source: "Chief", choices: [] },
    ]);
  });
  it.each([
    ["AB", "Bosun", "Pumpman", "Master"],
    ["4th Engineer", "3rd Engineer", "Electrical Officer", "Chief Engineer"],
  ])("treats generic alternatives as peers and skips siblings on onward progression", (source, primary, secondary, chief) => {
    const edges = hierarchyEdges([source, primary, secondary, chief], { [secondary]: "secondary" });
    expect(edges.find(e => e.source === source)?.choices).toEqual([
      { rank: primary, priority: "primary" }, { rank: secondary, priority: "secondary" },
    ]);
    for (const rank of [primary, secondary]) expect(edges.find(e => e.source === rank)?.choices).toEqual([
      { rank: chief, priority: "primary" },
    ]);
  });
  it("has no onward destination for either most-senior peer", () => {
    const edges = hierarchyEdges(["AB", "Bosun", "Pumpman"], { Pumpman: "secondary" });
    expect(edges.filter(e => e.source !== "AB").map(e => e.choices)).toEqual([[], []]);
    const hierarchy = { rankPath: ["AB", "Bosun", "Pumpman"], rankPriorities: { Pumpman: "secondary" } } as any;
    expect(findNextPromotionRank("AB", [hierarchy]).nextRank).toBe("Bosun");
    expect(shouldShowInPromotionsTable("Bosun", [hierarchy])).toBe(false);
    expect(shouldShowInPromotionsTable("Pumpman", [hierarchy])).toBe(false);
  });
  it.each([
    [["AB", "Bosun"], { AB: "secondary" }],
    [["AB", "Bosun"], { Bosun: "secondary" }],
    [["AB", "Bosun", "Pumpman", "Other"], { Pumpman: "secondary", Other: "secondary" }],
    [["AB", "Bosun"], { Missing: "primary" }],
    [["AB", "Bosun"], { Bosun: "invalid" }],
  ])("rejects invalid or orphan priority groups", (path, priorities) => {
    expect(() => hierarchyEdges(path as string[], priorities as any)).toThrow();
  });
  it.each(["bad json", "{}", "[]", '["AB","AB_2"]', '["AB", null]'])("rejects malformed or duplicate base rank paths: %s", path => {
    expect(() => parseHierarchyPath(path)).toThrow();
  });
  it("hydrates a compatible existing explicit alternative without rewriting it", () => {
    expect(inlineHierarchyState(["AB", "Bosun", "Pumpman"], null, [
      { source: "AB", target: "Bosun", priority: "primary" },
      { source: "AB", target: "Pumpman", priority: "secondary" },
    ])).toEqual({ Bosun: "primary", Pumpman: "secondary" });
  });
  it("retains neutral choices on reopen without changing sequential promotion edges", () => {
    const path = ["AB", "Bosun", "Master"];
    expect(inlineHierarchyState(path, {}, [])).toEqual({});
    expect(inlineHierarchyState(path, null, [])).toEqual({});
    expect(hierarchyEdges(path, {})).toEqual(hierarchyEdges(path, { AB: "primary", Bosun: "primary", Master: "primary" }));
  });
  it.each([
    [{ source: "AB", target: "Outside", priority: "secondary" }],
    [{ source: "AB", target: "Pumpman", priority: "primary" }],
    [{ source: "AB", target: "Bosun", priority: "secondary" }],
  ])("does not silently overwrite incompatible explicit mappings", rows => {
    expect(() => inlineHierarchyState(["AB", "Bosun", "Pumpman"], null, rows as any)).toThrow();
  });
  it("detects cross-hierarchy cycles and allows a shared higher destination", () => {
    expect(() => assertAcyclicPromotionEdges([["A", "B"], ["B", "C"], ["C", "A"]])).toThrow(/circular/);
    expect(() => assertAcyclicPromotionEdges([["A", "C"], ["B", "C"]])).not.toThrow();
  });
  it("preserves all-primary history inference and does not invent branch history", () => {
    expect(legacyPromotionSource("Chief", [{ rankPath: ["Junior", "Chief"], rankPriorities: { Chief: "primary" } }], new Set())).toBe("Junior");
    expect(legacyPromotionSource("Pumpman", [{ rankPath: ["AB", "Bosun", "Pumpman"], rankPriorities: { Pumpman: "secondary" } }], new Set())).toBeNull();
  });
});
