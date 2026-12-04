import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
const fixture = vi.hoisted(() => ({ ranks: [] as any[] }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: fixture.ranks, isLoading: false }) }));
import { useRankNormalization } from "@/hooks/useRankNormalization";
afterEach(cleanup);
describe("Promotion rank-normalization stability", () => {
  it("keeps the criteria dependency stable without changing numbered-rank behavior", () => {
    fixture.ranks = [{ rank: "Bosun", rankId: "R1", isRoleRow: false }];
    const { result, rerender } = renderHook(() => useRankNormalization());
    const normalize = result.current.normalizeRank;
    rerender();
    expect(result.current.normalizeRank).toBe(normalize);
    expect(normalize("Bosun_2")).toBe("Bosun");
    expect(normalize("3rd Officer")).toBe("3rd Officer");
  });
  it("still updates normalization when company role mappings change", () => {
    fixture.ranks = [{ rank: "AB", rankId: "R1", isRoleRow: false }];
    const { result, rerender } = renderHook(() => useRankNormalization());
    const normalize = result.current.normalizeRank;
    fixture.ranks = [...fixture.ranks, { rank: "AB", role: "Deck Rating", isRoleRow: true }];
    rerender();
    expect(result.current.normalizeRank).not.toBe(normalize);
    expect(result.current.normalizeRank("Deck Rating")).toBe("AB");
  });
});
