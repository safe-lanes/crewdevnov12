import { useCallback, useMemo } from "react";
import { useAvailableRanksV2 } from "@/modules/admin/hooks/useAdminV2";

/** Shared screen lookup: rank code -> current Rank Master label (Rank ID conversion). */
export function useRankLookup() {
  const query = useAvailableRanksV2();
  const byCode = useMemo(() => {
    const map = new Map<string, { rankId: string; name: string; label: string }>();
    for (const rank of (query.data as any[] | undefined) ?? []) {
      if (rank?.rankId) {
        map.set(rank.rankId, { rankId: rank.rankId, name: rank.name, label: rank.label?.trim() ? rank.label : rank.name });
      }
    }
    return map;
  }, [query.data]);
  const labelFor = useCallback(
    (rankId?: string | null, storedText?: string | null) => (rankId ? byCode.get(rankId)?.label : undefined) ?? storedText ?? "",
    [byCode],
  );
  return { byCode, labelFor, isLoading: query.isLoading, error: query.error };
}
