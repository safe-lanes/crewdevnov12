import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowRight, Plus, RotateCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePermissions } from "@/contexts/PermissionsContext";
import { useAppDialog } from "@/hooks/use-app-dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";

const MOVES_URL = "/api/v2/admin/promotion-additional-moves";
const DESTINATIONS_URL = "/api/v2/admin/promotion-destination-ranks";

interface AdditionalPromotionMove {
  moveUuid: string;
  sourceRankUuid: string;
  targetRankUuid: string;
  sourceRank: string;
  targetRank: string;
}

interface DestinationRank {
  crUuid: string;
  rank: string;
  rankId: string;
}

interface AdditionalPromotionMovesProps {
  open: boolean;
}

export function AdditionalPromotionMoves({ open }: AdditionalPromotionMovesProps) {
  const { toast } = useToast();
  const { ask, dialog } = useAppDialog();
  const { canCreate, canDelete } = usePermissions();
  const canManage = canCreate("Rank Admin");
  const canRemove = canDelete("Rank Admin");
  const [sourceUuid, setSourceUuid] = useState("");
  const [targetUuid, setTargetUuid] = useState("");
  const [confirming, setConfirming] = useState(false);

  const movesQuery = useQuery<AdditionalPromotionMove[]>({
    queryKey: [MOVES_URL],
    enabled: open,
  });
  const ranksQuery = useQuery<DestinationRank[]>({
    queryKey: [DESTINATIONS_URL],
    enabled: open,
  });
  const moves = movesQuery.data ?? [];
  const ranks = ranksQuery.data ?? [];
  const sourceByUuid = useMemo(() => new Map(ranks.map((rank) => [rank.crUuid, rank])), [ranks]);
  const targetByUuid = sourceByUuid;

  const addMutation = useMutation({
    mutationFn: async (payload: { sourceRankUuid: string; targetRankUuid: string }) =>
      apiRequest("POST", MOVES_URL, payload),
    onSuccess: async () => {
      await invalidatePromotionData();
      setSourceUuid("");
      setTargetUuid("");
      toast({ title: "Additional move added", description: "The explicit destination is now available for review." });
    },
    onError: (error: Error) => {
      toast({ title: "Could not add move", description: error.message || "Try again without changing your selections.", variant: "destructive" });
    },
  });

  const removeMutation = useMutation({
    mutationFn: async (moveUuid: string) =>
      apiRequest("DELETE", `${MOVES_URL}/${encodeURIComponent(moveUuid)}`),
    onSuccess: async () => {
      await invalidatePromotionData();
      toast({ title: "Additional move removed", description: "The hierarchy controls were not changed." });
    },
    onError: (error: Error) => {
      toast({ title: "Could not remove move", description: error.message || "The move is still configured. Please retry.", variant: "destructive" });
    },
  });

  const pending = addMutation.isPending || removeMutation.isPending || confirming;
  const existingPairs = useMemo(
    () => new Set(moves.map((move) => `${move.sourceRankUuid}:${move.targetRankUuid}`)),
    [moves],
  );
  const targetOptions = useMemo(
    () => ranks.filter((rank) => rank.crUuid !== sourceUuid
      && !existingPairs.has(`${sourceUuid}:${rank.crUuid}`)),
    [ranks, sourceUuid, existingPairs],
  );

  async function invalidatePromotionData() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: [MOVES_URL] }),
      queryClient.invalidateQueries({
        predicate: (query) => String(query.queryKey[0] ?? "").startsWith("/api/v2/promotions"),
      }),
    ]);
  }

  async function addMove() {
    if (pending || !canManage || !sourceUuid || !targetUuid || sourceUuid === targetUuid) return;
    const source = sourceByUuid.get(sourceUuid);
    const target = targetByUuid.get(targetUuid);
    if (!source || !target || existingPairs.has(`${sourceUuid}:${targetUuid}`)) return;
    setConfirming(true);
    try {
      const confirmed = await ask(`Add ${source.rank} → ${target.rank} as an explicit promotion move?`, {
        title: "Confirm additional promotion move",
        actionLabel: "Add move",
        cancelLabel: "Keep editing",
      });
      if (!confirmed) return;
      addMutation.mutate({ sourceRankUuid: sourceUuid, targetRankUuid: targetUuid });
    } finally {
      setConfirming(false);
    }
  }

  async function removeMove(move: AdditionalPromotionMove) {
    if (pending || !canRemove) return;
    setConfirming(true);
    try {
      const confirmed = await ask(`Remove the explicit ${move.sourceRank} → ${move.targetRank} move?`, {
        title: "Confirm move removal",
        actionLabel: "Remove move",
        cancelLabel: "Keep move",
      });
      if (!confirmed) return;
      removeMutation.mutate(move.moveUuid);
    } finally {
      setConfirming(false);
    }
  }

  const ranksError = ranksQuery.isError;
  const movesError = movesQuery.isError;
  const loading = ranksQuery.isLoading || movesQuery.isLoading;
  const retry = () => {
    void ranksQuery.refetch();
    void movesQuery.refetch();
  };

  return (
    <section className="space-y-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4" aria-labelledby="additional-promotion-moves-title">
      <div>
        <h3 id="additional-promotion-moves-title" className="font-semibold text-sm text-slate-900">Additional Promotion Moves</h3>
        <p className="mt-1 text-sm text-slate-600">
          Add specific source-to-destination choices alongside the existing Primary and Secondary hierarchy. Each direction must be defined separately; no reverse move is added automatically.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-slate-500">
          These explicit moves can include a lower rank. They make a destination available to start a promotion review; normal review and approval requirements still apply. They do not change defaults or add a waiting-period rule.
        </p>
      </div>

      {(ranksError || movesError) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          <span>{ranksError ? "Available ranks" : "Additional moves"} could not be loaded. Existing settings have not been changed.</span>
          <Button type="button" variant="outline" size="sm" onClick={retry} disabled={loading}>
            <RotateCw className="mr-2 h-3.5 w-3.5" /> Retry
          </Button>
        </div>
      )}

      {loading ? (
        <div className="space-y-2" aria-label="Loading additional moves">
          <div className="h-9 animate-pulse rounded-md bg-slate-200/80" />
          <div className="h-12 animate-pulse rounded-md bg-slate-200/80" />
        </div>
      ) : !ranksError && !movesError ? (
        <>
          {canManage && (
            <div className="grid gap-3 rounded-md border border-slate-200 bg-white p-3 sm:grid-cols-[1fr_auto_1fr_auto] sm:items-end">
              <div className="space-y-1.5">
                <Label htmlFor="additional-move-source">From rank</Label>
                <Select value={sourceUuid} onValueChange={(value) => { setSourceUuid(value); setTargetUuid(""); }} disabled={pending}>
                  <SelectTrigger id="additional-move-source" aria-label="Choose source rank">
                    <SelectValue placeholder="Choose source" />
                  </SelectTrigger>
                  <SelectContent>
                    {ranks.map((rank) => <SelectItem key={rank.crUuid} value={rank.crUuid}>{rank.rank}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <ArrowRight className="hidden h-4 w-4 text-slate-400 sm:block sm:mb-3" aria-hidden="true" />
              <div className="space-y-1.5">
                <Label htmlFor="additional-move-target">To rank</Label>
                <Select value={targetUuid} onValueChange={setTargetUuid} disabled={pending || !sourceUuid}>
                  <SelectTrigger id="additional-move-target" aria-label="Choose destination rank">
                    <SelectValue placeholder="Choose destination" />
                  </SelectTrigger>
                  <SelectContent>
                    {targetOptions.map((rank) => <SelectItem key={rank.crUuid} value={rank.crUuid}>{rank.rank}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <Button type="button" onClick={addMove} disabled={pending || !sourceUuid || !targetUuid}>
                <Plus className="mr-2 h-4 w-4" /> {addMutation.isPending ? "Adding…" : "Add move"}
              </Button>
            </div>
          )}

          {moves.length === 0 ? (
            <div className="rounded-md border border-dashed border-slate-300 bg-white px-4 py-5 text-center">
              <p className="text-sm font-medium text-slate-700">No additional moves configured</p>
              <p className="mt-1 text-xs text-slate-500">Your current hierarchy and its Primary / Secondary choices remain in effect.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
              {moves.map((move) => (
                <li key={move.moveUuid} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-2 text-sm">
                    <span className="truncate font-medium text-slate-800">{move.sourceRank}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <span className="truncate text-slate-700">{move.targetRank}</span>
                  </div>
                  {canRemove && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${move.sourceRank} to ${move.targetRank}`}
                      onClick={() => void removeMove(move)}
                      disabled={pending}
                    >
                      <Trash2 className="h-4 w-4 text-rose-600" />
                      <span className="sr-only">{removeMutation.isPending ? "Removing" : "Remove"}</span>
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
      {dialog}
    </section>
  );
}
