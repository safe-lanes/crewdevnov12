import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { useToast } from '@/hooks/use-toast';
import { useAppDialog } from '@/hooks/use-app-dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Loader2, Trash2 } from 'lucide-react';

type RankOption = { uuid: string; label: string };
type DestinationMapping = {
  sourceRankUuid: string;
  sourceRank: string;
  primaryRankUuid: string;
  primaryRank: string;
  secondaryRankUuid: string | null;
  secondaryRank: string | null;
};

const DESTINATIONS_KEY = ['/api/v2/admin/promotion-destinations'];

export function PromotionDestinationAdmin() {
  const { toast } = useToast();
  const { ask, dialog } = useAppDialog();
  const [sourceUuid, setSourceUuid] = useState('');
  const [primaryUuid, setPrimaryUuid] = useState('');
  const [secondaryUuid, setSecondaryUuid] = useState('');
  const ranksQuery = useQuery<any[]>({
    queryKey: ['/api/v2/admin/promotion-destination-ranks'],
    queryFn: async () => {
      const response = await apiRequest('GET', '/api/v2/admin/promotion-destination-ranks');
      if (!response.ok) throw new Error('Could not load company rank catalog');
      return response.json();
    },
  });
  const mappingsQuery = useQuery<DestinationMapping[]>({
    queryKey: DESTINATIONS_KEY,
    queryFn: async () => {
      const response = await apiRequest('GET', '/api/v2/admin/promotion-destinations');
      return response.json();
    },
  });

  const ranks = useMemo<RankOption[]>(() => (ranksQuery.data ?? [])
    .map((rank) => ({
      uuid: String(rank.crUuid ?? ''),
      label: String(rank.rank ?? ''),
    }))
    .filter((rank) => rank.uuid && rank.label), [ranksQuery.data]);
  const selectedSource = ranks.find((rank) => rank.uuid === sourceUuid);
  const eligibleTargets = ranks.filter((rank) => rank.uuid !== sourceUuid);

  const saveMutation = useMutation({
    mutationFn: async () => apiRequest('PUT', `/api/v2/admin/promotion-destinations/${encodeURIComponent(sourceUuid)}`, {
      primaryRankUuid: primaryUuid,
      secondaryRankUuid: secondaryUuid || null,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: DESTINATIONS_KEY });
      toast({ title: 'Destinations saved', description: 'The source rank destinations are updated.' });
    },
    onError: (error: Error) => toast({ title: 'Could not save destinations', description: error.message, variant: 'destructive' }),
  });
  const deleteMutation = useMutation({
    mutationFn: async (uuid: string) => apiRequest('DELETE', `/api/v2/admin/promotion-destinations/${encodeURIComponent(uuid)}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: DESTINATIONS_KEY });
      toast({ title: 'Mapping removed', description: 'Legacy hierarchy fallback will apply where configured.' });
    },
    onError: (error: Error) => toast({ title: 'Could not remove mapping', description: error.message, variant: 'destructive' }),
  });

  const chooseSource = (uuid: string) => {
    const saved = mappingsQuery.data?.find((mapping) => mapping.sourceRankUuid === uuid);
    setSourceUuid(uuid);
    setPrimaryUuid(saved?.primaryRankUuid ?? '');
    setSecondaryUuid(saved?.secondaryRankUuid ?? '');
  };

  return (
    <>
    <section className="rounded-lg border border-[#d8e1eb] bg-[#f7f9fc] p-4 space-y-4" data-testid="promotion-destination-admin">
      <div>
        <h3 className="font-semibold text-sm text-[#16569e]">Promotion destinations</h3>
        <p className="text-xs text-gray-600 mt-1">Set one primary destination and an optional alternative for a company rank. This does not change the promotion hierarchy.</p>
      </div>
      {(ranksQuery.isError || mappingsQuery.isError) && (
        <div role="alert" className="text-sm text-red-700">
          Could not load destination data.
          <Button size="sm" variant="link" onClick={() => { ranksQuery.refetch(); mappingsQuery.refetch(); }}>Retry</Button>
        </div>
      )}
      {(ranksQuery.isLoading || mappingsQuery.isLoading) ? (
        <div className="space-y-2" aria-label="Loading destinations">
          <div className="h-9 rounded bg-slate-200 animate-pulse" />
          <div className="h-9 rounded bg-slate-200 animate-pulse" />
        </div>
      ) : ranks.length === 0 ? (
        <p className="text-sm text-gray-600">No company ranks with stable UUIDs are available. Add UUID-backed ranks before configuring destinations.</p>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Source rank</Label>
              <Select value={sourceUuid} onValueChange={chooseSource}>
                <SelectTrigger><SelectValue placeholder="Choose source" /></SelectTrigger>
                <SelectContent>{ranks.map((rank) => <SelectItem key={rank.uuid} value={rank.uuid}>{rank.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Primary destination</Label>
              <Select value={primaryUuid} onValueChange={(value) => {
                setPrimaryUuid(value);
                if (secondaryUuid === value) setSecondaryUuid('');
              }} disabled={!sourceUuid || saveMutation.isPending}>
                <SelectTrigger><SelectValue placeholder="Choose primary" /></SelectTrigger>
                <SelectContent>{eligibleTargets.map((rank) => <SelectItem key={rank.uuid} value={rank.uuid}>{rank.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Secondary destination <span className="font-normal text-gray-500">optional</span></Label>
              <Select value={secondaryUuid || '__none'} onValueChange={(value) => setSecondaryUuid(value === '__none' ? '' : value)} disabled={!sourceUuid}>
                <SelectTrigger><SelectValue placeholder="No secondary" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">No secondary</SelectItem>
                  {eligibleTargets.filter((rank) => rank.uuid !== primaryUuid).map((rank) => <SelectItem key={rank.uuid} value={rank.uuid}>{rank.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => saveMutation.mutate()} disabled={!selectedSource || !primaryUuid || primaryUuid === secondaryUuid || saveMutation.isPending || deleteMutation.isPending || ranksQuery.isError || mappingsQuery.isError}>
              {saveMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save destinations
            </Button>
            <p className="text-xs text-gray-500">Existing reviews are not changed.</p>
          </div>
          <div className="space-y-2">
            {(mappingsQuery.data ?? []).length === 0 ? (
              <p className="rounded border border-dashed p-3 text-sm text-gray-600">No explicit destination mappings. Existing hierarchy fallback remains available.</p>
            ) : (mappingsQuery.data ?? []).map((mapping) => (
              <div key={mapping.sourceRankUuid} className="flex items-center justify-between gap-3 rounded border bg-white px-3 py-2">
                <div className="min-w-0 text-sm">
                  <span className="font-medium">{mapping.sourceRank}</span>
                  <span className="mx-2 text-gray-400">→</span>
                  <span>{mapping.primaryRank}</span>
                  {mapping.secondaryRank && <span className="text-gray-600"> / {mapping.secondaryRank}</span>}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${mapping.sourceRank} mapping`}
                  onClick={async () => {
                    const confirmed = await ask(`Remove the explicit promotion destination mapping for ${mapping.sourceRank}?`, {
                      title: 'Remove destination mapping',
                      actionLabel: 'Remove mapping',
                      cancelLabel: 'Keep mapping',
                    });
                    if (confirmed) deleteMutation.mutate(mapping.sourceRankUuid);
                  }}
                  disabled={deleteMutation.isPending}
                >
                  <Trash2 className="h-4 w-4 text-red-600" />
                </Button>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
    {dialog}
    </>
  );
}
