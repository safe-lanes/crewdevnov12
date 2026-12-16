import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/use-toast';
import { syncSailProfile } from '@/lib/sailApi';
import { crewPortalSubmissionsApi, type SubmissionFilters } from '../api/crewPortalSubmissionsApi';

const QUERY_KEY = ['crew-app-review'];

export function useCrewPortalSubmissions(filters: SubmissionFilters) {
  return useQuery({
    queryKey: [...QUERY_KEY, filters],
    queryFn: () => crewPortalSubmissionsApi.list(filters),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

export function useApproveCrewPortalSubmission() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: ({ pendingUuid, overwrite }: { pendingUuid: string; overwrite: boolean }) =>
      crewPortalSubmissionsApi.approve(pendingUuid, overwrite),
    onSuccess: ({ crewUuid, profile }) => {
      toast({ title: 'Approved', description: 'The crew record has been updated.' });
      // Crew Info keeps the same login details in step when the office edits an email.
      void syncSailProfile(crewUuid, profile);
      queryClient.invalidateQueries({
        predicate: ({ queryKey }) => String(queryKey[0]).startsWith('/api/v2/crew-pool'),
      });
    },
    onError: (error) => {
      toast({ title: 'Not approved', description: error.message, variant: 'destructive' });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
  });
}

export function useRejectCrewPortalSubmission() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: ({ pendingUuid, reason }: { pendingUuid: string; reason: string }) =>
      crewPortalSubmissionsApi.reject(pendingUuid, reason),
    onSuccess: () => toast({ title: 'Rejected', description: 'The crew member will see your reason in the app.' }),
    onError: (error) => {
      toast({ title: 'Not rejected', description: error.message, variant: 'destructive' });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
  });
}

