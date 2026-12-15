import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { X, Paperclip, MessageSquare, CheckCircle2, Loader2, Pencil, Info } from 'lucide-react';
import { FileAttachmentDialog, type FileAttachment } from '@/components/FileAttachmentDialog';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { getCrewUserId } from '@/lib/crewUser';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { usePermissions } from '@/contexts/PermissionsContext';
import { z } from 'zod';
import type { PromotionA2Config } from '@shared/schema';
import {
  calculateChecklistProgress,
  canCancelVerification,
  countDistinctAcceptedVerifications,
  isDuplicateVerification,
  isLegacyVerification,
  type ChecklistVerificationRecord,
  type OnboardMatchStatus,
  type OnboardVerifierHolder,
  type VerifierContext,
} from './checklistProgressUtils';
import { extractPromotionErrorMessage } from './promotionErrorUtils';

interface PromotionData {
  crewMemberId: string;
  name: string;
  currentRank: string;
  promotionToRank: string;
  vesselLeave: string;
  dob: string;
  age: string;
  nationality?: string;
}

interface SeaServiceEntry {
  id?: string;
  vessel?: string;
  vesselName?: string;
  vesselType?: string;
  deadweight?: string | number;
  engineType?: string;
  enginePower?: string;
  engineTypePower?: string;
  isActive?: boolean;
  fromDate?: string;
  from?: string;
  toDate?: string;
  to?: string;
  period?: string;
  duration?: string;
  rank?: string;
}

interface ChecklistComment {
  id: string;
  userName: string;
  rank: string;
  text: string;
  date: string;
  verificationId?: string;
  authorUserUuid?: string | null;
  authorLogin?: string | null;
}

type ChecklistVerification = ChecklistVerificationRecord;

interface ChecklistAttachment {
  id: string;
  attUuid?: string;
  fileName: string;
  fileSize: number;
  uploadDate: string;
  type?: string;
  data?: string;
  uploadedAt?: string;
  filePath?: string;
  viewUrl?: string;
}

interface AssessmentPoint {
  id: string;
  number: string;
  text: string;
  completed: boolean;
  verifications: ChecklistVerification[];
  comments: ChecklistComment[];
  attachments: ChecklistAttachment[];
}

interface ChecklistSection {
  id: string;
  number: string;
  title: string;
  assessmentPoints: AssessmentPoint[];
}

interface PromotionChecklistFormProps {
  promotionData: PromotionData;
  onClose: () => void;
  checklistConfig?: PromotionA2Config | null;
  promotionReviewId?: number | null;
  promotionReviewUuid?: string | null;
  existingChecklistData?: string | null;
  existingChecklistVersion?: string | null;
  isLocked?: boolean;
}

function matchesVerificationPlaceholder(comment: ChecklistComment, verificationId: string): boolean {
  if (comment.verificationId === verificationId) return true;
  if ((comment.text ?? '') !== '' || comment.verificationId) return false;
  return (
    comment.id === `vcomment-${verificationId}` ||
    comment.id === `vcomment-${verificationId.replace(/^verify-/, '')}`
  );
}

export const PromotionChecklistForm: React.FC<PromotionChecklistFormProps> = ({
  promotionData,
  onClose,
  checklistConfig,
  promotionReviewId,
  promotionReviewUuid,
  existingChecklistData,
  existingChecklistVersion,
  isLocked = false,
}) => {
  const { toast } = useToast();
  const { promotionChecklist, actorUserUuid } = usePermissions();
  const [isSaving, setIsSaving] = React.useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = React.useState(false);
  const [showUnsavedCloseDialog, setShowUnsavedCloseDialog] = React.useState(false);

  const canViewChecklist = promotionChecklist ? promotionChecklist.checklist.view : true;
  const canViewCompleted = promotionChecklist ? promotionChecklist.completed.view : true;
  const canUploadAttachment = !isLocked && (promotionChecklist ? promotionChecklist.completed.create : true);
  const canEditCompleted = !isLocked && (promotionChecklist ? promotionChecklist.completed.edit : true);
  const canDeleteAttachment = !isLocked && (promotionChecklist ? promotionChecklist.completed.delete : true);
  const canViewComments = promotionChecklist ? promotionChecklist.comments.view : true;
  const canAddComment = !isLocked && (promotionChecklist ? promotionChecklist.comments.create : true);
  const canEditComment = !isLocked && (promotionChecklist ? promotionChecklist.comments.edit : true);
  const canDeleteComment = !isLocked && (promotionChecklist ? promotionChecklist.comments.delete : true);
  const canViewVerify = promotionChecklist ? promotionChecklist.verify.view : true;
  const canVerify = !isLocked && (promotionChecklist ? promotionChecklist.verify.create : true);
  const canCancelVerify = !isLocked && (promotionChecklist ? promotionChecklist.verify.delete : true);
  const canSaveChecklist =
    !isLocked &&
    canViewChecklist &&
    (canEditCompleted ||
      canUploadAttachment ||
      canDeleteAttachment ||
      canAddComment ||
      canEditComment ||
      canDeleteComment ||
      canVerify ||
      canCancelVerify);

  const { data: dashboardData, isLoading: isLoadingCrew, error: crewError } = useQuery<any>({
    queryKey: [`/api/v2/promotions/candidates/${encodeURIComponent(promotionData.crewMemberId)}/context`],
    enabled: !!promotionData.crewMemberId,
  });

  const seafarerData = {
    name: promotionData?.name || 'N/A',
    rank: promotionData?.currentRank || 'N/A',
    promotionRank: promotionData?.promotionToRank || 'N/A',
    vessel: promotionData?.vesselLeave || 'N/A',
    dateOfBirth: dashboardData?.dob || 'N/A',
    age: dashboardData?.age != null ? String(dashboardData.age) : (promotionData?.age || 'N/A'),
    nationality: promotionData?.nationality || 'N/A',
  };

  const seaServiceData = React.useMemo<SeaServiceEntry[]>(() => {
    if (!dashboardData?.seaService) return [];
    return Array.isArray(dashboardData.seaService) ? dashboardData.seaService : [];
  }, [dashboardData]);

  const { data: verifierContext } = useQuery<VerifierContext>({
    queryKey: [`/api/v2/promotions/verifier-context/${promotionReviewUuid}`],
    enabled: Boolean(promotionReviewUuid && canViewChecklist),
  });

  const isShipVerifier = verifierContext?.userType === 'Ship';
  const isOfficeVerifier = verifierContext ? verifierContext.userType === 'Office' : false;

  const storedDesignation = sessionStorage.getItem('crewDesignation');
  const [userName, setUserName] = React.useState<string>('');
  const [selectedHolderAssignUuid, setSelectedHolderAssignUuid] = React.useState<string>('');

  const onboardHolders = React.useMemo<OnboardVerifierHolder[]>(() => {
    if (!verifierContext || verifierContext.userType !== 'Ship') return [];
    if (Array.isArray(verifierContext.onboardHolders)) {
      return verifierContext.onboardHolders;
    }
    if (verifierContext.onboardMatchStatus === 'matched' && verifierContext.verifierAssignmentUuid) {
      return [
        {
          assignUuid: verifierContext.verifierAssignmentUuid,
          crewUuid: verifierContext.verifierCrewUuid || '',
          fullName: verifierContext.onboardVerifierName || '',
        },
      ];
    }
    return [];
  }, [verifierContext]);

  React.useEffect(() => {
    if (!verifierContext) return;
    if (verifierContext.userType === 'Ship') {
      if (onboardHolders.length === 1) {
        setSelectedHolderAssignUuid(onboardHolders[0].assignUuid);
      } else if (onboardHolders.length >= 2) {
        setSelectedHolderAssignUuid((prev) =>
          onboardHolders.some((h) => h.assignUuid === prev) ? prev : '',
        );
      } else {
        setSelectedHolderAssignUuid('');
      }
    } else if (verifierContext.officeName) {
      setSelectedHolderAssignUuid('');
      setUserName(verifierContext.officeName);
    }
  }, [verifierContext, onboardHolders]);

  const selectedHolder = React.useMemo<OnboardVerifierHolder | null>(
    () => onboardHolders.find((h) => h.assignUuid === selectedHolderAssignUuid) ?? null,
    [onboardHolders, selectedHolderAssignUuid],
  );

  const showNameInput = isShipVerifier && canVerify;

  const effectiveVerifierName = React.useMemo(() => {
    if (isOfficeVerifier) {
      return (verifierContext?.officeName || '').trim();
    }
    if (isShipVerifier && onboardHolders.length > 0) {
      return (selectedHolder?.fullName || '').trim();
    }
    return userName.trim();
  }, [isOfficeVerifier, isShipVerifier, onboardHolders.length, selectedHolder?.fullName, verifierContext?.officeName, userName]);

  const hasValidName = Boolean(effectiveVerifierName);

  const effectivePosition =
    verifierContext?.designation ||
    verifierContext?.roleName ||
    storedDesignation ||
    'Unknown Position';

  const getCurrentUser = React.useCallback(() => {
    return {
      name: effectiveVerifierName || 'Unknown User',
      rank: effectivePosition,
      role: verifierContext?.roleName || 'Department Head',
    };
  }, [effectiveVerifierName, effectivePosition, verifierContext?.roleName]);

  const currentUser = getCurrentUser();

  const effectiveTenureKey = React.useMemo(() => {
    if (!verifierContext) return null;
    if (verifierContext.userType === 'Ship') {
      if (onboardHolders.length > 0) {
        return selectedHolder ? selectedHolder.assignUuid : null;
      }
      return verifierContext.verifierTenureKey;
    }
    return verifierContext.verifierTenureKey;
  }, [verifierContext, onboardHolders.length, selectedHolder]);

  const effectiveMatchStatus = React.useMemo<OnboardMatchStatus | null>(() => {
    if (!verifierContext) return null;
    if (verifierContext.userType === 'Ship') {
      return onboardHolders.length > 0 ? 'matched' : 'no_match';
    }
    return 'office';
  }, [verifierContext, onboardHolders.length]);

  const currentVerifyCandidate = React.useMemo(() => {
    if (!verifierContext) return null;
    if (verifierContext.userType === 'Ship' && onboardHolders.length > 0 && !selectedHolder) {
      return null;
    }
    return {
      verifierUserUuid: verifierContext.verifierUserUuid,
      verifierTenureKey: effectiveTenureKey,
      seafarerAssignmentUuid: verifierContext.seafarerAssignmentUuid,
      onboardMatchStatus: effectiveMatchStatus,
    };
  }, [verifierContext, onboardHolders.length, selectedHolder, effectiveTenureKey, effectiveMatchStatus]);

  const cancelActorContext = React.useMemo(() => {
    if (!verifierContext) return null;
    if (verifierContext.userType === 'Ship' && onboardHolders.length > 0) {
      if (!selectedHolder) return null;
      return {
        verifierUserUuid: verifierContext.verifierUserUuid,
        verifierTenureKey: selectedHolder.assignUuid,
      };
    }
    return {
      verifierUserUuid: verifierContext.verifierUserUuid,
      verifierTenureKey: verifierContext.verifierTenureKey,
    };
  }, [verifierContext, onboardHolders.length, selectedHolder]);

  const parsedExistingData = React.useMemo((): ChecklistSection[] | null => {
    if (!existingChecklistData) return null;
    try {
      const parsed = typeof existingChecklistData === 'string' 
        ? JSON.parse(existingChecklistData) 
        : existingChecklistData;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.sections) {
        return Array.isArray(parsed.sections) ? parsed.sections : null;
      }
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      console.error('Failed to parse existing checklist data');
      return null;
    }
  }, [existingChecklistData]);

  const buildSectionsFromData = React.useCallback(
    (savedSections: ChecklistSection[] | null): ChecklistSection[] => {
      if (checklistConfig?.checklistSections?.length) {
        return checklistConfig.checklistSections.map((configSection) => {
          const savedSection = savedSections?.find(s => s.id === configSection.id);
          return {
            id: configSection.id,
            number: configSection.id,
            title: configSection.title,
            assessmentPoints: configSection.assessmentPoints.map((configPoint) => {
              const savedPoint = savedSection?.assessmentPoints?.find(p => p.id === configPoint.id);
              return {
                id: configPoint.id,
                number: configPoint.id,
                text: configPoint.text,
                completed: savedPoint?.completed ?? false,
                verifications: savedPoint?.verifications ?? [],
                comments: savedPoint?.comments ?? [],
                attachments: savedPoint?.attachments ?? [],
              };
            }),
          };
        });
      }
      return [];
    },
    [checklistConfig],
  );

  const initializeSectionsFromConfig = React.useCallback(
    (): ChecklistSection[] => buildSectionsFromData(parsedExistingData),
    [buildSectionsFromData, parsedExistingData],
  );

  const [checklistSections, setChecklistSections] = React.useState<ChecklistSection[]>(initializeSectionsFromConfig);

  const checklistProgress = React.useMemo(() => {
    const requiredPerPoint = checklistConfig?.minChecklistVerifications ?? 0;
    const thresholdPercent = checklistConfig?.minChecklistCompletionPercent ?? 100;
    return calculateChecklistProgress(checklistSections, requiredPerPoint, thresholdPercent);
  }, [checklistSections, checklistConfig?.minChecklistVerifications, checklistConfig?.minChecklistCompletionPercent]);

  const configIdRef = React.useRef<string | null>(null);
  const existingDataRef = React.useRef<string | null>(null);
  const loadedChecklistVersionRef = React.useRef<string | null>(existingChecklistVersion ?? null);
  const currentConfigId = checklistConfig?.checklistSections?.map(s => s.id).join(',') ?? null;
  const currentExistingData = existingChecklistData ?? null;

  React.useEffect(() => {
    const configChanged = configIdRef.current !== currentConfigId;
    const existingDataChanged = existingDataRef.current !== currentExistingData;
    
    if (configChanged || existingDataChanged) {
      configIdRef.current = currentConfigId;
      existingDataRef.current = currentExistingData;
      loadedChecklistVersionRef.current = existingChecklistVersion ?? null;
      const newSections = initializeSectionsFromConfig();
      setChecklistSections(newSections);
      setHasUnsavedChanges(false);
    }
  }, [currentConfigId, currentExistingData, existingChecklistVersion, initializeSectionsFromConfig]);

  const handleRequestClose = React.useCallback(() => {
    if (hasUnsavedChanges && !isLocked) {
      setShowUnsavedCloseDialog(true);
      return;
    }
    onClose();
  }, [hasUnsavedChanges, isLocked, onClose]);

  const [activeCommentBox, setActiveCommentBox] = React.useState<string | null>(null);
  const [commentText, setCommentText] = React.useState<string>('');
  const [attachmentDialog, setAttachmentDialog] = React.useState<{ sectionId: string; pointId: string } | null>(null);
  const [editingCommentId, setEditingCommentId] = React.useState<string | null>(null);
  const [editCommentText, setEditCommentText] = React.useState<string>('');

  const handleSave = async () => {
    if (isLocked) return;
    const reviewIdentifier = promotionReviewUuid || promotionReviewId;
    if (!reviewIdentifier) {
      toast({
        title: 'Cannot save',
        description: 'No promotion review ID found. Please save the promotion review form first.',
        variant: 'destructive',
      });
      return;
    }
    
    setIsSaving(true);
    try {
      const minVerifications = checklistConfig?.minChecklistVerifications ?? 1;
      const minCompletionPercent = checklistConfig?.minChecklistCompletionPercent ?? 100;
      const progressResult = calculateChecklistProgress(checklistSections, minVerifications, minCompletionPercent);
      
      const checklistProgressData = JSON.stringify({
        sections: checklistSections,
        progress: {
          percentage: progressResult.percentage,
          meetsThreshold: progressResult.meetsThreshold,
          completedVerifications: progressResult.completedVerifications,
          totalRequired: progressResult.totalRequired,
          thresholdPercent: minCompletionPercent,
          requiredPerPoint: minVerifications,
        }
      });

      const expectedChecklistVersion = loadedChecklistVersionRef.current ?? existingChecklistVersion ?? undefined;
      const res = await apiRequest('PATCH', `/api/v2/promotions/reviews/${reviewIdentifier}`, {
        checklistProgressData,
        ...(expectedChecklistVersion ? { expectedChecklistVersion } : {}),
        // Destination identity guard: the server refuses checklist evidence saved
        // against a review whose destination changed since this form opened.
        expectedPromotionToRank: promotionData.promotionToRank,
        auditUserUuid: getCrewUserId(),
      });
      const updatedReview = await res.json().catch(() => null);
      const reviewQueryKey = [
        `/api/v2/promotions/reviews/crew/${promotionData.crewMemberId}/rank/${encodeURIComponent(promotionData.promotionToRank)}`,
      ];
      if (updatedReview && typeof updatedReview === 'object') {
        queryClient.setQueryData(reviewQueryKey, updatedReview);
        queryClient.setQueryData(['/api/v2/promotions/reviews'], (prev: any) => {
          if (!Array.isArray(prev)) return prev;
          return prev.map((r: any) =>
            (updatedReview.reviewUuid && r?.reviewUuid === updatedReview.reviewUuid) ||
            (updatedReview.id != null && r?.id === updatedReview.id)
              ? { ...r, ...updatedReview }
              : r
          );
        });
        if (typeof updatedReview.checklistVersion === 'string') {
          loadedChecklistVersionRef.current = updatedReview.checklistVersion;
        }
        if (typeof updatedReview.checklistProgressData === 'string') {
          try {
            const parsedSaved = JSON.parse(updatedReview.checklistProgressData);
            const savedSections = Array.isArray(parsedSaved?.sections)
              ? parsedSaved.sections
              : Array.isArray(parsedSaved)
              ? parsedSaved
              : null;
            if (savedSections) {
              existingDataRef.current = updatedReview.checklistProgressData;
              setChecklistSections(buildSectionsFromData(savedSections));
            }
          } catch {
            // Keep current local sections if response JSON cannot be parsed.
          }
        }
      }
      
      queryClient.invalidateQueries({ queryKey: ['/api/v2/promotions/reviews'] });
      queryClient.invalidateQueries({ queryKey: reviewQueryKey });
      if (promotionReviewUuid) {
        queryClient.invalidateQueries({
          queryKey: [`/api/v2/promotions/verifier-context/${promotionReviewUuid}`],
        });
        queryClient.invalidateQueries({ queryKey: [`/api/v2/promotions/reviews/by-uuid/${promotionReviewUuid}`] });
      }
      setHasUnsavedChanges(false);
      
      toast({
        title: 'Saved',
        description: 'Promotion checklist progress has been saved.',
      });
    } catch (error) {
      console.error('Failed to save checklist progress:', error);
      toast({
        title: 'Save failed',
        description: extractPromotionErrorMessage(error, 'Could not confirm the checklist save. Reopen the review before retrying.'),
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleComplete = (sectionId: string, pointId: string) => {
    if (!canViewCompleted || !canEditCompleted) return;
    const section = checklistSections.find(s => s.id === sectionId);
    const point = section?.assessmentPoints.find(p => p.id === pointId);
    
    if (point?.completed && point.verifications.length > 0) {
      toast({
        title: 'Cannot uncheck',
        description: 'Please cancel all verifications before unchecking this point.',
        variant: 'destructive',
      });
      return;
    }
    
    setChecklistSections(prev => prev.map(section => 
      section.id === sectionId 
        ? {
            ...section,
            assessmentPoints: section.assessmentPoints.map(point =>
              point.id === pointId
                ? { ...point, completed: !point.completed }
                : point
            )
          }
        : section
    ));
    setHasUnsavedChanges(true);
  };

  const toFileAttachment = (att: ChecklistAttachment): FileAttachment => ({
    id: att.id,
    name: att.fileName,
    type: att.type ?? '',
    size: att.fileSize,
    data: att.data ?? '',
    uploadedAt: att.uploadedAt ?? att.uploadDate ?? '',
    attUuid: att.attUuid,
    viewUrl: att.viewUrl,
    ...(att.filePath ? { filePath: att.filePath } : {}),
  } as FileAttachment);

  type FileAttachmentLike = FileAttachment & { uploadDate?: string };
  const toChecklistAttachment = (att: FileAttachmentLike): ChecklistAttachment => {
    const isoParsed = att.uploadedAt ? new Date(att.uploadedAt) : null;
    const isValidIso = !!isoParsed && !Number.isNaN(isoParsed.getTime()) && /\d{4}-\d{2}-\d{2}T/.test(att.uploadedAt ?? '');
    return {
      id: att.id,
      attUuid: (att as any).attUuid,
      fileName: att.name,
      fileSize: att.size,
      uploadDate: isValidIso
        ? (isoParsed as Date).toLocaleDateString()
        : (att.uploadDate ?? att.uploadedAt ?? new Date().toLocaleDateString()),
      type: att.type,
      data: att.data,
      uploadedAt: att.uploadedAt,
      filePath: (att as any).filePath,
      viewUrl: (att as any).viewUrl,
    };
  };

  const handleAttachmentsChange = (sectionId: string, pointId: string, next: FileAttachment[]) => {
    const mapped = next.filter(a => !a.isDeleted).map(toChecklistAttachment);
    setChecklistSections(prev => prev.map(section =>
      section.id === sectionId
        ? {
            ...section,
            assessmentPoints: section.assessmentPoints.map(point =>
              point.id === pointId ? { ...point, attachments: mapped } : point
            )
          }
        : section
    ));
    setHasUnsavedChanges(true);
  };

  const handleSaveEditedComment = (sectionId: string, pointId: string, commentId: string) => {
    const newText = editCommentText.trim();
    if (!newText) {
      setEditingCommentId(null);
      setEditCommentText('');
      return;
    }
    setChecklistSections(prev => prev.map(section =>
      section.id === sectionId
        ? {
            ...section,
            assessmentPoints: section.assessmentPoints.map(point =>
              point.id === pointId
                ? {
                    ...point,
                    comments: point.comments.map(c =>
                      c.id === commentId ? { ...c, text: newText } : c
                    )
                  }
                : point
            )
          }
        : section
    ));
    setHasUnsavedChanges(true);
    setEditingCommentId(null);
    setEditCommentText('');
  };

  const handleToggleCommentBox = (pointId: string) => {
    if (activeCommentBox === pointId) {
      setActiveCommentBox(null);
      setCommentText('');
    } else {
      setActiveCommentBox(pointId);
      setCommentText('');
    }
  };

  const handleAddComment = (sectionId: string, pointId: string) => {
    if (!canAddComment) return;
    if (!commentText.trim()) return;

    const newComment: ChecklistComment = {
      id: `comment-${Date.now()}`,
      userName: currentUser.name,
      rank: currentUser.rank,
      text: commentText,
      date: new Date().toLocaleDateString(),
      authorUserUuid: actorUserUuid,
    };

    setChecklistSections(prev => prev.map(section =>
      section.id === sectionId
        ? {
            ...section,
            assessmentPoints: section.assessmentPoints.map(point =>
              point.id === pointId
                ? { ...point, comments: [...point.comments, newComment] }
                : point
            )
          }
        : section
    ));
    setHasUnsavedChanges(true);

    setCommentText('');
    setActiveCommentBox(null);
  };

  const handleVerify = (sectionId: string, pointId: string) => {
    if (!canVerify) return;
    if (!hasValidName) {
      toast({
        title: 'Name required',
        description: 'Please enter your name in the Verifier Information section before verifying.',
        variant: 'destructive',
      });
      return;
    }
    
    const section = checklistSections.find(s => s.id === sectionId);
    const point = section?.assessmentPoints.find(p => p.id === pointId);
    
    if (canViewCompleted && !point?.completed) {
      toast({
        title: 'Not completed',
        description: 'Please mark this assessment point as completed before verifying.',
        variant: 'destructive',
      });
      return;
    }

    if (point && currentVerifyCandidate && isDuplicateVerification(point.verifications, currentVerifyCandidate)) {
      toast({
        title: 'Already verified',
        description: "You have already verified this assessment point for the seafarer's current assignment.",
        variant: 'destructive',
      });
      return;
    }
    
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mmm = now.toLocaleString('en-GB', { month: 'short' });
    const yyyy = now.getFullYear();
    const formattedDate = `${dd}-${mmm}-${yyyy}`;

    const verificationId = `verify-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const isShip = verifierContext?.userType === 'Ship';
    const hasHolders = isShip && onboardHolders.length > 0;
    const onboardName = hasHolders ? (selectedHolder?.fullName ?? null) : null;
    const typedName = isShip && !hasHolders ? effectiveVerifierName : null;

    const newVerification: ChecklistVerification = {
      id: verificationId,
      verifierName: currentUser.name,
      rank: currentUser.rank,
      date: formattedDate,
      verifierUserUuid: verifierContext?.verifierUserUuid ?? actorUserUuid ?? null,
      verifierLogin: verifierContext?.verifierLogin ?? null,
      verifierUserType: verifierContext?.rawUserType ?? null,
      verifierRoleId: verifierContext?.roleId ?? null,
      verifierRoleName: verifierContext?.roleName ?? null,
      verifierDesignation: verifierContext?.designation ?? null,
      vesselUuid: isShip ? (verifierContext?.vesselUuid ?? null) : null,
      vesselName: isShip ? (verifierContext?.vesselName ?? null) : null,
      seafarerAssignmentUuid: verifierContext?.seafarerAssignmentUuid ?? null,
      verifiedAt: now.toISOString(),
      verifierAssignmentUuid: hasHolders ? (selectedHolder?.assignUuid ?? null) : null,
      verifierCrewUuid: hasHolders ? (selectedHolder?.crewUuid ?? null) : null,
      onboardVerifierName: onboardName,
      typedVerifierName: typedName,
      onboardMatchStatus: effectiveMatchStatus,
      nameDiffersFromOnboard: false,
      verifierTenureKey: effectiveTenureKey,
    };

    const verificationComment: ChecklistComment = {
      id: `vcomment-${verificationId}`,
      userName: currentUser.name,
      rank: currentUser.rank,
      text: '',
      date: formattedDate,
      verificationId,
      authorUserUuid: verifierContext?.verifierUserUuid ?? actorUserUuid ?? null,
    };

    setChecklistSections(prev => prev.map(section =>
      section.id === sectionId
        ? {
            ...section,
            assessmentPoints: section.assessmentPoints.map(point =>
              point.id === pointId
                ? {
                    ...point,
                    verifications: [...point.verifications, newVerification],
                    comments: [...point.comments, verificationComment]
                  }
                : point
            )
          }
        : section
    ));
    setHasUnsavedChanges(true);
  };
  
  const handleCancelVerification = (sectionId: string, pointId: string, verificationId: string) => {
    if (!canCancelVerify) return;
    const section = checklistSections.find(s => s.id === sectionId);
    const point = section?.assessmentPoints.find(p => p.id === pointId);
    const verification = point?.verifications.find(v => v.id === verificationId);
    
    if (!verification) return;

    if (isLegacyVerification(verification)) {
      toast({
        title: 'Cannot cancel',
        description: 'Legacy verifications recorded before login tracking cannot be cancelled.',
        variant: 'destructive',
      });
      return;
    }

    if (!canCancelVerification(verification, cancelActorContext)) {
      toast({
        title: 'Cannot cancel',
        description: 'You can only cancel your own verifications from your current tenure.',
        variant: 'destructive',
      });
      return;
    }
    
    setChecklistSections(prev => prev.map(section =>
      section.id === sectionId
        ? {
            ...section,
            assessmentPoints: section.assessmentPoints.map(p =>
              p.id === pointId
                ? {
                    ...p,
                    verifications: p.verifications.filter(v => v.id !== verificationId),
                    comments: p.comments.filter(c => !matchesVerificationPlaceholder(c, verificationId))
                  }
                : p
            )
          }
        : section
    ));
    setHasUnsavedChanges(true);
    
    toast({
      title: 'Verification cancelled',
      description: 'Your verification has been removed.',
    });
  };

  const handleDeleteComment = (sectionId: string, pointId: string, commentId: string) => {
    if (!canDeleteComment) return;
    setChecklistSections(prev => prev.map(section =>
      section.id === sectionId
        ? {
            ...section,
            assessmentPoints: section.assessmentPoints.map(point =>
              point.id === pointId
                ? { ...point, comments: point.comments.filter(c => c.id !== commentId) }
                : point
            )
          }
        : section
    ));
    setHasUnsavedChanges(true);
  };

  const renderPartA = () => (
    <div className="space-y-4">
      <div className="border border-[#EAEBEF] rounded-lg p-4">
        <h3 className="text-base font-medium text-[#16569e] mb-4">A1. Seafarer's Information</h3>
        
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-6">
            <div>
              <Label className="text-xs text-gray-500">Name</Label>
              <div className="text-sm font-medium mt-1" data-testid="text-seafarer-name">{seafarerData.name}</div>
            </div>
            <div>
              <Label className="text-xs text-gray-500">DOB / Age</Label>
              <div className="text-sm font-medium mt-1" data-testid="text-dob-age">{seafarerData.dateOfBirth} / {seafarerData.age}</div>
            </div>
            <div>
              <Label className="text-xs text-gray-500">Nationality</Label>
              <div className="text-sm font-medium mt-1" data-testid="text-nationality">{seafarerData.nationality}</div>
            </div>
          </div>
          
          <div className="grid grid-cols-3 gap-6">
            <div>
              <Label className="text-xs text-gray-500">Present Rank</Label>
              <div className="text-sm font-medium mt-1" data-testid="text-present-rank">{seafarerData.rank}</div>
            </div>
            <div>
              <Label className="text-xs text-gray-500">Promotion to Rank</Label>
              <div className="text-sm font-medium mt-1" data-testid="text-promotion-rank">{seafarerData.promotionRank}</div>
            </div>
          </div>
        </div>
      </div>

      <div className="border border-[#EAEBEF] rounded-lg p-4">
        <h3 className="text-base font-medium text-[#16569e] mb-4">A2. Details of Sea Service (in Current Rank in the Company)</h3>
        
        {isLoadingCrew ? (
          <div className="text-sm text-gray-500 py-4">Loading sea service data...</div>
        ) : crewError ? (
          <div className="text-sm text-red-500 py-4">Error loading sea service data</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-gray-50">
                  <TableHead className="text-xs font-normal text-gray-500">Vessel Name</TableHead>
                  <TableHead className="text-xs font-normal text-gray-500">Vessel Type</TableHead>
                  <TableHead className="text-xs font-normal text-gray-500">Deadweight</TableHead>
                  <TableHead className="text-xs font-normal text-gray-500">Engine Type/ Power</TableHead>
                  <TableHead className="text-xs font-normal text-gray-500">From</TableHead>
                  <TableHead className="text-xs font-normal text-gray-500">To</TableHead>
                  <TableHead className="text-xs font-normal text-gray-500">Period(M)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {seaServiceData.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-sm text-gray-500 text-center py-4">
                      No sea service records found
                    </TableCell>
                  </TableRow>
                ) : (
                  seaServiceData.map((service: SeaServiceEntry, index: number) => (
                    <TableRow key={service.id || index}>
                      <TableCell className="text-sm" data-testid={`cell-vessel-name-${service.id || index}`}>{service.vessel || service.vesselName || 'N/A'}</TableCell>
                      <TableCell className="text-sm" data-testid={`cell-vessel-type-${service.id || index}`}>{service.vesselType || 'N/A'}</TableCell>
                      <TableCell className="text-sm" data-testid={`cell-deadweight-${service.id || index}`}>{service.deadweight || 'N/A'}</TableCell>
                      <TableCell className="text-sm normal-case" data-testid={`cell-engine-power-${service.id || index}`}>{service.engineTypePower || service.engineType || service.enginePower || 'N/A'}</TableCell>
                      <TableCell className="text-sm" data-testid={`cell-from-${service.id || index}`}>{service.fromDate || service.from || 'N/A'}</TableCell>
                      <TableCell className="text-sm" data-testid={`cell-to-${service.id || index}`}>{service.toDate || service.to || 'N/A'}</TableCell>
                      <TableCell className="text-sm" data-testid={`cell-period-${service.id || index}`}>{service.period || service.duration || 'N/A'}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <div className="border border-[#EAEBEF] rounded-lg p-4">
        <h3 className="text-base font-medium text-[#16569e] mb-4">A3. Checklist Progress</h3>
        
        <div className="space-y-3">
          <div className="text-sm text-gray-600 mb-3">
            Note: No of verifications required for each question: <span className="text-green-600 font-medium">{checklistConfig?.minChecklistVerifications ?? 'N/A'}</span>
          </div>
          
          <div className="flex items-center gap-4">
            <div className="flex-1">
              <div className="w-full bg-gray-200 rounded-full h-3">
                <div 
                  className={`h-3 rounded-full ${checklistProgress.meetsThreshold ? 'bg-green-500' : 'bg-[#EAB308]'}`}
                  style={{ width: `${checklistProgress.percentage}%` }}
                  data-testid="progress-bar-fill"
                ></div>
              </div>
            </div>
            <div className="text-sm font-medium text-gray-700 whitespace-nowrap" data-testid="progress-status-text">
              {checklistProgress.percentage}% ({checklistProgress.completedVerifications}/{checklistProgress.totalRequired} Verifications)
            </div>
          </div>
        </div>
      </div>

      {showNameInput && (
        <div className="border border-[#EAEBEF] rounded-lg p-4" data-testid="section-verifier-information">
          <h3 className="text-base font-medium text-[#16569e] mb-4">A4. Verifier Information</h3>

          <div className="grid grid-cols-3 gap-6">
            <div>
              <Label className="text-xs text-gray-500 inline-flex items-center gap-1">
                <span>
                  Your Name <span className="text-red-500">*</span>
                </span>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      className="text-gray-400 hover:text-gray-600 inline-flex items-center"
                      aria-label="Verifier name information"
                      data-testid="info-verifier-name"
                    >
                      <Info className="h-3.5 w-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs z-[240]">
                    {onboardHolders.length === 1
                      ? `Selected from crew currently signed on as ${effectivePosition} on ${verifierContext?.vesselName || 'this vessel'}.`
                      : onboardHolders.length >= 2
                      ? `Multiple crew members are currently signed on as ${effectivePosition} on ${verifierContext?.vesselName || 'this vessel'}. Select your name from the list.`
                      : `No crew member is currently signed on as ${effectivePosition} on ${verifierContext?.vesselName || 'this vessel'}. Enter your name; this verification will be recorded as no onboard match.`}
                  </TooltipContent>
                </Tooltip>
              </Label>
              {onboardHolders.length > 0 ? (
                <Select
                  value={selectedHolderAssignUuid}
                  onValueChange={setSelectedHolderAssignUuid}
                >
                  <SelectTrigger className="mt-1" data-testid="select-verifier-name">
                    <SelectValue placeholder="Select your name" />
                  </SelectTrigger>
                  <SelectContent className="z-[240]">
                    {onboardHolders.map((holder) => (
                      <SelectItem
                        key={holder.assignUuid}
                        value={holder.assignUuid}
                        data-testid={`option-verifier-${holder.assignUuid}`}
                      >
                        {holder.fullName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="Enter your name"
                  className="mt-1"
                  data-testid="input-verifier-name"
                />
              )}
            </div>
            <div>
              <Label className="text-xs text-gray-500">Position / Rank</Label>
              <div className="text-sm font-medium mt-2" data-testid="text-verifier-rank">
                {effectivePosition}
              </div>
            </div>
            <div>
              <Label className="text-xs text-gray-500">Vessel</Label>
              <div className="text-sm font-medium mt-2" data-testid="text-verifier-vessel">
                {verifierContext?.vesselName || 'N/A'}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const renderPartB = () => (
    <div className="space-y-6">
      {checklistSections.length === 0 ? (
        <div className="text-center py-8 text-gray-500 border border-dashed border-gray-300 rounded-lg">
          <p className="text-sm font-medium">No checklist sections configured</p>
          <p className="text-xs mt-1">Please configure Part B in Admin &gt; Forms Configuration &gt; Promotion Review Form</p>
        </div>
      ) : null}
      {checklistSections.map((section) => (
        <div key={section.id} className="border border-[#EAEBEF] rounded-lg p-4">
          <h3 className="text-base font-medium text-[#16569e] mb-4" data-testid={`section-title-${section.id}`}>
            {section.number}. {section.title}
          </h3>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">S.No</TableHead>
                <TableHead>Assessment Point</TableHead>
                <TableHead className="w-24 text-center">Completed</TableHead>
                <TableHead className="w-32 text-center">Verified<br/>(No of times)</TableHead>
                <TableHead className="w-24 text-center">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {section.assessmentPoints.map((point) => (
                <React.Fragment key={point.id}>
                  <TableRow>
                    <TableCell className="font-medium">{point.number}</TableCell>
                    <TableCell>
                      <div className="space-y-2">
                        <div>{point.text}</div>
                        
                        {!canViewComments && (
                          <div className="text-xs text-gray-500 italic" data-testid={`comments-restricted-${point.id}`}>
                            Comments: Restricted
                          </div>
                        )}
                        {point.comments.map((comment) => {
                          const isVerificationComment = comment.text === '';
                          if (isVerificationComment && !canViewVerify) return null;
                          if (!isVerificationComment && !canViewComments) return null;
                          const associatedVerification = isVerificationComment
                            ? point.verifications.find(v => matchesVerificationPlaceholder(comment, v.id)) ?? null
                            : null;
                          const isLegacyVer = isVerificationComment && isLegacyVerification(associatedVerification);
                          const canCancel = Boolean(
                            isVerificationComment &&
                              associatedVerification &&
                              !isLegacyVer &&
                              canCancelVerify &&
                              canCancelVerification(associatedVerification, cancelActorContext),
                          );
                          // Own-author check for regular comments: strictly matches authenticated actorUserUuid;
                          // pre-Stage-2 comments without authorUserUuid are read-only for everyone.
                          const isOwnComment = Boolean(
                            comment.authorUserUuid &&
                              actorUserUuid &&
                              comment.authorUserUuid === actorUserUuid,
                          );
                          const canEditThisComment = !isVerificationComment && isOwnComment && canEditComment;
                          const canDeleteThisComment = !isVerificationComment && isOwnComment && canDeleteComment;
                          const isEditing = editingCommentId === comment.id;

                          const verPosition =
                            associatedVerification?.verifierDesignation ||
                            associatedVerification?.rank ||
                            comment.rank;
                          const verOrigin = !isLegacyVer
                            ? associatedVerification?.vesselName ||
                              (associatedVerification?.onboardMatchStatus === 'office' ? 'Office' : '')
                            : '';
                          const verInfoTooltip = isLegacyVer
                            ? 'Recorded before login tracking. Counts toward progress and cannot be cancelled.'
                            : associatedVerification?.nameDiffersFromOnboard && associatedVerification?.onboardVerifierName
                            ? `Typed name differs from onboard record (${associatedVerification.onboardVerifierName}).`
                            : associatedVerification?.onboardMatchStatus === 'no_match'
                            ? `No onboard crew record found for ${verPosition} on ${associatedVerification.vesselName || 'this vessel'} at verification time.`
                            : null;

                          return (
                            <div key={comment.id} className="text-sm text-blue-600 italic flex items-start gap-2">
                              <div className="flex-1">
                                {comment.text ? (
                                  isEditing ? (
                                    <div className="space-y-2">
                                      <div>
                                        <span className="font-medium">Comment by:</span> {comment.userName}, {comment.rank}, {comment.date}
                                      </div>
                                      <Textarea
                                        value={editCommentText}
                                        onChange={(e) => setEditCommentText(e.target.value)}
                                        className="w-full not-italic text-gray-900"
                                        rows={2}
                                        autoFocus
                                        data-testid={`textarea-edit-comment-${comment.id}`}
                                      />
                                      <div className="flex gap-2 justify-end">
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          onClick={() => {
                                            setEditingCommentId(null);
                                            setEditCommentText('');
                                          }}
                                          data-testid={`button-cancel-edit-comment-${comment.id}`}
                                        >
                                          Cancel
                                        </Button>
                                        <Button
                                          size="sm"
                                          onClick={() => handleSaveEditedComment(section.id, point.id, comment.id)}
                                          data-testid={`button-save-edit-comment-${comment.id}`}
                                        >
                                          Save
                                        </Button>
                                      </div>
                                    </div>
                                  ) : (
                                    <>
                                      <span className="font-medium">Comment by:</span> {comment.userName}, {comment.rank}, {comment.date}
                                      <br />
                                      <span className="font-medium">Comment:</span> {comment.text}
                                    </>
                                  )
                                ) : (
                                  <span className="inline-flex items-center gap-1" data-testid={`verification-line-${associatedVerification?.id || comment.id}`}>
                                    <span>
                                      <span className="font-medium">Verified by:</span>{' '}
                                      {associatedVerification?.verifierName || comment.userName}, {verPosition}
                                      {verOrigin ? `, ${verOrigin}` : ''}, {associatedVerification?.date || comment.date}
                                    </span>
                                    {verInfoTooltip && (
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <button
                                            type="button"
                                            className="text-blue-500 hover:text-blue-700 not-italic inline-flex items-center"
                                            aria-label="Verification provenance"
                                            data-testid={`info-verification-${associatedVerification?.id || comment.id}`}
                                          >
                                            <Info className="h-3.5 w-3.5" />
                                          </button>
                                        </TooltipTrigger>
                                        <TooltipContent className="max-w-xs not-italic z-[240]">
                                          {verInfoTooltip}
                                        </TooltipContent>
                                      </Tooltip>
                                    )}
                                    {associatedVerification && canCancel && (
                                      <button
                                        type="button"
                                        onClick={() => handleCancelVerification(section.id, point.id, associatedVerification.id)}
                                        className="text-gray-400 hover:text-red-600 not-italic inline-flex items-center"
                                        aria-label="Cancel your verification"
                                        title="Cancel your verification"
                                        data-testid={`button-cancel-verification-${associatedVerification.id}`}
                                      >
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </span>
                                )}
                              </div>
                              {!isVerificationComment && !isEditing && (canEditThisComment || canDeleteThisComment) && (
                                <div className="flex items-start gap-1">
                                  {canEditThisComment && (
                                    <button
                                      onClick={() => {
                                        setEditingCommentId(comment.id);
                                        setEditCommentText(comment.text);
                                      }}
                                      className="text-gray-400 hover:text-blue-600"
                                      title="Edit comment"
                                      data-testid={`button-edit-comment-${comment.id}`}
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </button>
                                  )}
                                  {canDeleteThisComment && (
                                    <button
                                      onClick={() => handleDeleteComment(section.id, point.id, comment.id)}
                                      className="text-gray-400 hover:text-red-600"
                                      title="Delete comment"
                                      data-testid={`button-delete-comment-${comment.id}`}
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </TableCell>
                    <TableCell className="text-center">
                      {!canViewCompleted ? (
                        <span className="text-xs text-gray-500 italic" data-testid={`completed-restricted-${point.id}`}>
                          Restricted
                        </span>
                      ) : (
                        <div 
                          className={`flex items-center justify-center ${canEditCompleted ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            if (canEditCompleted) handleToggleComplete(section.id, point.id);
                          }}
                        >
                          <Checkbox
                            checked={point.completed}
                            disabled={!canEditCompleted}
                            className="pointer-events-none"
                            data-testid={`checkbox-completed-${point.id}`}
                          />
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-center">
                      {!canViewVerify ? (
                        <span className="text-xs text-gray-500 italic" data-testid={`verify-restricted-${point.id}`}>
                          Restricted
                        </span>
                      ) : (() => {
                        // Fall back to 1 when the admin hasn't configured a
                        // minimum — keeps the historical "any verification
                        // turns it green" behavior for un-migrated configs.
                        const minRequired = Math.max(1, checklistConfig?.minChecklistVerifications ?? 1);
                        const count = countDistinctAcceptedVerifications(point.verifications);
                        const badgeClass =
                          count === 0
                            ? 'bg-gray-200 text-gray-700'
                            : count >= minRequired
                            ? 'bg-green-200 text-green-800'
                            : 'bg-yellow-200 text-yellow-800';
                        return (
                          <Badge
                            className={badgeClass}
                            data-testid={`badge-verified-${point.id}`}
                          >
                            {count}
                          </Badge>
                        );
                      })()}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-center gap-2">
                        {canViewCompleted ? (
                          <button
                            onClick={() => setAttachmentDialog({ sectionId: section.id, pointId: point.id })}
                            className="text-gray-500 hover:text-blue-600 relative flex items-center gap-1"
                            title="Manage Attachments"
                            data-testid={`button-attachment-${point.id}`}
                          >
                            <Paperclip className="h-4 w-4" />
                            {point.attachments.length > 0 && (
                              <span
                                className="text-xs text-gray-600"
                                data-testid={`text-attachment-count-${point.id}`}
                              >
                                {point.attachments.length}
                              </span>
                            )}
                          </button>
                        ) : (
                          <span
                            className="text-gray-300 cursor-not-allowed"
                            title="Attachments restricted"
                            data-testid={`button-attachment-restricted-${point.id}`}
                          >
                            <Paperclip className="h-4 w-4" />
                          </span>
                        )}
                        <button
                          onClick={() => canAddComment && handleToggleCommentBox(point.id)}
                          disabled={!canAddComment}
                          className={canAddComment ? 'text-gray-500 hover:text-blue-600' : 'text-gray-300 cursor-not-allowed'}
                          title={canAddComment ? 'Add Comment' : 'Adding comments is restricted'}
                          data-testid={`button-comment-${point.id}`}
                        >
                          <MessageSquare className="h-4 w-4" />
                        </button>
                        {(() => {
                          const alreadyVerified = Boolean(
                            currentVerifyCandidate &&
                              isDuplicateVerification(point.verifications, currentVerifyCandidate),
                          );
                          const verifyDisabled =
                            !canVerify ||
                            !hasValidName ||
                            (canViewCompleted && !point.completed) ||
                            alreadyVerified;
                          return (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  onClick={() => handleVerify(section.id, point.id)}
                                  className={`${
                                    !verifyDisabled
                                      ? 'text-gray-500 hover:text-green-600'
                                      : 'text-gray-300 cursor-not-allowed'
                                  }`}
                                  disabled={verifyDisabled}
                                  data-testid={`button-verify-${point.id}`}
                                >
                                  <CheckCircle2 className="h-4 w-4" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>
                                {!canVerify
                                  ? 'Verification is restricted'
                                  : alreadyVerified
                                  ? 'Already verified for this assignment'
                                  : !hasValidName
                                  ? onboardHolders.length > 0
                                    ? 'Select your name first'
                                    : 'Enter your name first'
                                  : canViewCompleted && !point.completed
                                  ? 'Mark as completed first'
                                  : 'Verify this point'}
                              </TooltipContent>
                            </Tooltip>
                          );
                        })()}
                      </div>
                    </TableCell>
                  </TableRow>
                  
                  {activeCommentBox === point.id && (
                    <TableRow>
                      <TableCell colSpan={5} className="bg-gray-50">
                        <div className="space-y-2">
                          <div className="text-sm font-medium text-gray-700">{currentUser.name}</div>
                          <Textarea
                            value={commentText}
                            onChange={(e) => setCommentText(e.target.value)}
                            placeholder="Add your comment..."
                            className="w-full"
                            rows={3}
                            data-testid={`textarea-comment-${point.id}`}
                          />
                          <div className="flex gap-2 justify-end">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setActiveCommentBox(null);
                                setCommentText('');
                              }}
                              data-testid={`button-cancel-comment-${point.id}`}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => handleAddComment(section.id, point.id)}
                              data-testid={`button-submit-comment-${point.id}`}
                            >
                              Add Comment
                            </Button>
                          </div>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}

                </React.Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      ))}
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[210] p-4">
      <div className="bg-white rounded-lg w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden">
        <div className="sticky top-0 bg-white border-b p-4 flex items-center justify-between z-10">
          <h2 className="text-xl font-semibold text-gray-900">Promotion Checklist</h2>
          <div className="flex items-center gap-3">
            {canSaveChecklist && (
              <Button
                onClick={handleSave}
                className="bg-[#60a5fa] hover:bg-[#3b82f6] text-white"
                data-testid="button-save-checklist"
                disabled={isSaving}
              >
                {isSaving ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Saving...
                  </>
                ) : (
                  'Save'
                )}
              </Button>
            )}
            <button
              onClick={handleRequestClose}
              className="text-gray-400 hover:text-gray-600 transition-colors"
              data-testid="button-close-checklist"
            >
              <X className="h-6 w-6" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 bg-[#f9fafb] space-y-6">
          {isLocked && canViewChecklist && (
            <div
              className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-4 py-3 text-sm"
              data-testid="checklist-locked-banner"
            >
              This promotion review is locked. The checklist is read-only.
            </div>
          )}
          {!canViewChecklist ? (
            <div className="bg-white border border-gray-200 rounded-lg p-6 text-center text-sm text-gray-500 italic" data-testid="checklist-restricted-banner">
              Restricted
            </div>
          ) : (
            <>
              <div className="bg-white border border-gray-200 rounded-lg p-6">
                <div className="border-b pb-4 mb-6">
                  <h3 className="text-lg font-semibold text-[#16569e]">Part A: General</h3>
                  <p className="text-sm text-[#60a5fa] mt-1">This section is read only & provides information on the seafarer and summary of progress</p>
                </div>
                {renderPartA()}
              </div>

              <div className="bg-white border border-gray-200 rounded-lg p-6">
                <div className="border-b pb-4 mb-6">
                  <h3 className="text-lg font-semibold text-[#16569e]">Part B: Promotion Checklist</h3>
                  <p className="text-sm text-[#60a5fa] mt-1">
                    {checklistConfig?.minChecklistVerifications 
                      ? `At least ${checklistConfig.minChecklistVerifications} verification${checklistConfig.minChecklistVerifications !== 1 ? 's' : ''} required for each question`
                      : 'Verifications required as per configuration'
                    }
                  </p>
                </div>
                {renderPartB()}
              </div>
            </>
          )}
        </div>
      </div>

      {attachmentDialog && canViewCompleted && (() => {
        const section = checklistSections.find(s => s.id === attachmentDialog.sectionId);
        const point = section?.assessmentPoints.find(p => p.id === attachmentDialog.pointId);
        const fileAttachments = (point?.attachments ?? []).map(toFileAttachment);
        const truncatedName = point?.text && point.text.length > 80
          ? `${point.text.slice(0, 80)}…`
          : point?.text;
        return (
          <FileAttachmentDialog
            open={true}
            onOpenChange={(open) => {
              if (!open) setAttachmentDialog(null);
            }}
            attachments={fileAttachments}
            onAttachmentsChange={(next) =>
              handleAttachmentsChange(attachmentDialog.sectionId, attachmentDialog.pointId, next)
            }
            title="Manage Attachments"
            itemName={truncatedName}
            contentClassName="z-[220]"
            canAdd={canUploadAttachment}
            canDelete={canDeleteAttachment}
          />
        );
      })()}

      <AlertDialog open={showUnsavedCloseDialog} onOpenChange={setShowUnsavedCloseDialog}>
        <AlertDialogContent className="z-[230]" data-testid="checklist-unsaved-close-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Unsaved checklist changes</AlertDialogTitle>
            <AlertDialogDescription>
              You have unsaved checklist changes. Are you sure you want to close without saving?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-stay-checklist">Stay</AlertDialogCancel>
            <AlertDialogAction
              data-testid="button-discard-close-checklist"
              onClick={() => {
                setShowUnsavedCloseDialog(false);
                onClose();
              }}
            >
              Close without saving
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
