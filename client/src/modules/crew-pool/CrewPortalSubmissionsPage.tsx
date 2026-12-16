import { useEffect, useState } from 'react';
import { format, isValid, parseISO } from 'date-fns';
import { AlertTriangle, Paperclip, Search as SearchIcon } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { usePermissions } from '@/contexts/PermissionsContext';
import { useToast } from '@/hooks/use-toast';
import { CREW_SECTIONS, type CrewSubmissionStatus } from '@shared/v2/crew-app/sections';
import type { CrewSubmissionChange, OfficeCrewSubmission } from '@shared/v2/crew-app/types';
import { crewPortalSubmissionsApi } from './api/crewPortalSubmissionsApi';
import {
  useApproveCrewPortalSubmission,
  useCrewPortalSubmissions,
  useRejectCrewPortalSubmission,
} from './hooks/useCrewPortalSubmissions';

const MENU = 'Crew Portal Submissions';
const ALL_SECTIONS = 'all';
const ACTION_LABELS = { create: 'New entry', update: 'Update', delete: 'Removal' };
const STATUS_LABELS: Record<CrewSubmissionStatus, string> = {
  pending: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn by crew',
};
const STATUSES = Object.keys(STATUS_LABELS) as CrewSubmissionStatus[];
const NOTHING_FOUND: Record<CrewSubmissionStatus, string> = {
  pending: 'Nothing is waiting for approval.',
  approved: 'No approved submissions.',
  rejected: 'No rejected submissions.',
  withdrawn: 'No withdrawn submissions.',
};

function formatTime(value: string): string {
  const date = parseISO(value);
  return isValid(date) ? format(date, 'dd-MMM-yyyy HH:mm') : value;
}

function showValue(value: string | null): string {
  if (!value) return '(empty)';
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? format(parseISO(value), 'dd-MMM-yyyy') : value;
}

function Change({ change, action }: { change: CrewSubmissionChange; action: OfficeCrewSubmission['action'] }) {
  return (
    <div>
      <span className="text-muted-foreground">{change.label}: </span>
      {action === 'update' && <>{showValue(change.from)} → </>}
      <span className={action === 'delete' ? 'text-red-700 line-through' : 'font-medium'}>
        {showValue(action === 'delete' ? change.from : change.to)}
      </span>
      {change.officeValue && (
        <span className="ml-2 text-amber-700">(now {showValue(change.officeValue.value)} in Crew Database)</span>
      )}
    </div>
  );
}

function SubmissionFiles({ row }: { row: OfficeCrewSubmission }) {
  const { toast } = useToast();
  const [openingUuid, setOpeningUuid] = useState<string | null>(null);
  if (!row.files.length) return null;

  const open = async (fileUuid: string) => {
    setOpeningUuid(fileUuid);
    try {
      const url = URL.createObjectURL(await crewPortalSubmissionsApi.file(row.pendingUuid, fileUuid));
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      toast({
        title: 'Cannot open file',
        description: error instanceof Error ? error.message : undefined,
        variant: 'destructive',
      });
    } finally {
      setOpeningUuid(null);
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      {row.files.map((file) => (
        <Button
          key={file.fileUuid}
          size="sm"
          variant="outline"
          className="h-7 max-w-full gap-1.5 text-xs"
          disabled={openingUuid === file.fileUuid}
          onClick={() => open(file.fileUuid)}
          data-testid={`button-file-${file.fileUuid}`}
        >
          <Paperclip className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{file.fileName}</span>
        </Button>
      ))}
    </div>
  );
}

/**
 * Office review of changes crew members send from the mobile app. Nothing they send reaches the
 * crew record until it is approved here.
 */
export default function CrewPortalSubmissionsPage({ showFilters, highlightPendingUuid }: {
  showFilters: boolean;
  highlightPendingUuid: string | null;
}) {
  const { canEdit, permissions } = usePermissions();
  const canReview = permissions.length === 0 || canEdit(MENU);

  const [status, setStatus] = useState<CrewSubmissionStatus>('pending');
  const [section, setSection] = useState(ALL_SECTIONS);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => { setSearch(searchText.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  const { data, isLoading, error, refetch } = useCrewPortalSubmissions({
    status, search, page, section: section === ALL_SECTIONS ? '' : section,
  });
  const approve = useApproveCrewPortalSubmission();
  const reject = useRejectCrewPortalSubmission();
  const isBusy = approve.isPending || reject.isPending;

  const [overwriting, setOverwriting] = useState<OfficeCrewSubmission | null>(null);
  const [rejecting, setRejecting] = useState<OfficeCrewSubmission | null>(null);
  const [reason, setReason] = useState('');

  // Reviewing the last row of the last page leaves that page empty.
  const pageCount = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  useEffect(() => {
    if (data && page > pageCount) setPage(pageCount);
  }, [data, page, pageCount]);

  const startApprove = (row: OfficeCrewSubmission) => {
    if (row.changes.some((change) => change.officeValue)) setOverwriting(row);
    else approve.mutate({ pendingUuid: row.pendingUuid, overwrite: false });
  };
  const confirmReject = () => {
    if (!rejecting) return;
    reject.mutate(
      { pendingUuid: rejecting.pendingUuid, reason: reason.trim() },
      { onSuccess: () => setRejecting(null) },
    );
  };

  return (
    <div className="space-y-4 pb-6" data-testid="page-crew-portal-submissions">
      {showFilters && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#f7fafc] py-3">
          <div className="relative w-full sm:w-56">
            <Input
              className="h-8 pl-10 text-xs"
              placeholder="Search name or crew ID..."
              aria-label="Search name or crew ID"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              data-testid="input-submission-search"
            />
            <SearchIcon className="absolute left-3 top-2 h-4 w-4 text-[#8798ad]" />
          </div>
          <Select value={status} onValueChange={(value) => { setStatus(value as CrewSubmissionStatus); setPage(1); }}>
            <SelectTrigger className="h-8 w-44 text-xs" aria-label="Status" data-testid="select-submission-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUSES.map((value) => <SelectItem key={value} value={value}>{STATUS_LABELS[value]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={section} onValueChange={(value) => { setSection(value); setPage(1); }}>
            <SelectTrigger className="h-8 w-48 text-xs" aria-label="Section" data-testid="select-submission-section">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_SECTIONS}>All sections</SelectItem>
              {Object.entries(CREW_SECTIONS).map(([key, { title }]) => (
                <SelectItem key={key} value={key}>{title}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <p className="text-sm text-muted-foreground">
        Entries crew members have submitted via the crew portal (mobile app). Nothing here is visible
        elsewhere in Crew Database until you approve it.
      </p>

      {isLoading && <p role="status" className="text-sm text-muted-foreground">Loading submissions…</p>}
      {error && (
        <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
          Unable to load submissions. {error.message}
          <Button size="sm" variant="outline" onClick={() => refetch()}>Retry</Button>
        </div>
      )}
      {data?.total === 0 && (
        <p className="text-sm text-muted-foreground" data-testid="text-no-submissions">
          {search || section !== ALL_SECTIONS ? 'No submissions match these filters.' : NOTHING_FOUND[status]}
        </p>
      )}

      {data?.data.map((row) => (
        <Card
          key={row.pendingUuid}
          data-testid={`card-submission-${row.pendingUuid}`}
          className={row.pendingUuid === highlightPendingUuid ? 'ring-2 ring-primary' : undefined}
        >
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">
                {row.crewName}
                {row.empNo && <span className="ml-2 text-xs font-normal text-muted-foreground">({row.empNo})</span>}
              </CardTitle>
              <div className="flex items-center gap-2">
                <Badge variant="secondary">{row.sectionTitle}</Badge>
                <Badge variant="outline">{ACTION_LABELS[row.action]}</Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-0.5 break-words text-sm">
              {row.recordLabel && <div className="font-semibold">{row.recordLabel}</div>}
              {row.changes.map((change) => <Change key={change.label} change={change} action={row.action} />)}
            </div>
            <SubmissionFiles row={row} />
            {row.changes.some((change) => change.officeValue) && (
              <p className="flex items-center gap-1.5 text-xs text-amber-700">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                This record was changed in Crew Database after the crew member sent this.
              </p>
            )}
            {row.rejectionReason && <p className="text-sm">Reason: {row.rejectionReason}</p>}
            <p className="text-xs text-muted-foreground">
              Submitted {formatTime(row.submittedAt)}
              {row.reviewedAt && ` · ${STATUS_LABELS[row.status]} ${formatTime(row.reviewedAt)}`}
              {row.reviewedByName && ` by ${row.reviewedByName}`}
            </p>
            {canReview && row.status === 'pending' && (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  className="bg-green-600 text-white hover:bg-green-700"
                  disabled={isBusy}
                  onClick={() => startApprove(row)}
                  data-testid={`button-approve-${row.pendingUuid}`}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => { setRejecting(row); setReason(''); }}
                  data-testid={`button-reject-${row.pendingUuid}`}
                >
                  Reject
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ))}

      {data && pageCount > 1 && (
        <div className="flex items-center justify-end gap-3 text-sm">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page} of {pageCount}</span>
          <Button size="sm" variant="outline" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}

      <AlertDialog open={!!overwriting} onOpenChange={(open) => { if (!open) setOverwriting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace the newer values?</AlertDialogTitle>
            <AlertDialogDescription>
              This record was changed in Crew Database after the crew member sent this. Approving replaces
              those values with the crew member's.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => overwriting && approve.mutate({ pendingUuid: overwriting.pendingUuid, overwrite: true })}
              data-testid="button-confirm-overwrite"
            >
              Approve and replace
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!rejecting} onOpenChange={(open) => { if (!open) setRejecting(null); }}>
        <DialogContent data-testid="dialog-reject-submission">
          <DialogHeader>
            <DialogTitle>Reject this submission</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            The crew member will see this reason in the app and can submit again.
          </p>
          <Textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Reason for rejecting this entry"
            aria-label="Reason for rejecting this entry"
            maxLength={500}
            rows={4}
            data-testid="input-rejection-reason"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(null)}>Cancel</Button>
            <Button
              disabled={reason.trim().length < 3 || reject.isPending}
              onClick={confirmReject}
              data-testid="button-confirm-reject"
            >
              Confirm rejection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
