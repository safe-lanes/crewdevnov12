import { useState, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2, ChevronUp, ChevronDown, Edit2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAppDialog } from "@/hooks/use-app-dialog";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useCompanyRanks } from "@/hooks/useCompanyRanks";
import type { PromotionHierarchy as PromotionHierarchyDB } from "@shared/schema";
import { promotionRankKey } from "@shared/promotion-destinations";
import { AdditionalPromotionMoves } from "@/components/dialogs/AdditionalPromotionMoves";

// Frontend type with parsed rankPath
interface PromotionHierarchy extends Omit<PromotionHierarchyDB, 'rankPath'> {
  rankPath: string[];
  rankPriorities?: Record<string, "primary" | "secondary">;
  compatibilityError?: string | null;
}

interface PromotionHierarchyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apiBasePath?: string;
}

export function PromotionHierarchyDialog({ open, onOpenChange, apiBasePath = '/api/promotion-hierarchies' }: PromotionHierarchyDialogProps) {
  const { toast } = useToast();
  const { ask, dialog } = useAppDialog();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [groupName, setGroupName] = useState("");
  const [selectedRanks, setSelectedRanks] = useState<string[]>([]);
  const [rankPriorities, setRankPriorities] = useState<Record<string, "primary" | "secondary">>({});
  const [rankToAdd, setRankToAdd] = useState("");

  // Fetch company ranks (only applicable to company)
  const { data: companyRanks = [], isLoading: ranksLoading } = useCompanyRanks();

  // Fetch promotion hierarchies
  const { data: hierarchies, isLoading: hierarchiesLoading, isError: hierarchiesError, refetch: retryHierarchies } = useQuery<PromotionHierarchy[]>({
    queryKey: [apiBasePath],
    enabled: open,
  });
  const hierarchyList = hierarchies ?? [];
  const standaloneMappings = useQuery<Array<{ sourceRank: string }>>({
    queryKey: ["/api/v2/admin/promotion-destinations"],
    enabled: open,
  });
  const unrepresentedSources = (standaloneMappings.data ?? [])
    .filter(mapping => !hierarchyList.some(hierarchy => hierarchy.rankPath.some(rank =>
      promotionRankKey(rank) === promotionRankKey(mapping.sourceRank))))
    .map(mapping => mapping.sourceRank);

  // Create mutation
  const createMutation = useMutation({
    mutationFn: async (data: { groupName: string; rankPath: string[]; rankPriorities: Record<string, "primary" | "secondary"> }) => {
      return await apiRequest('POST', apiBasePath, data);
    },
    onSuccess: async () => {
      await invalidatePromotionQueries();
      toast({
        title: "Success",
        description: "Promotion hierarchy created successfully",
      });
      resetForm(true);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error?.message || "Failed to create promotion hierarchy",
        variant: "destructive",
      });
    },
  });

  // Update mutation
  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: { groupName: string; rankPath: string[]; rankPriorities: Record<string, "primary" | "secondary"> } }) => {
      return await apiRequest('PATCH', `${apiBasePath}/${id}`, data);
    },
    onSuccess: async () => {
      await invalidatePromotionQueries();
      toast({
        title: "Success",
        description: "Promotion hierarchy updated successfully",
      });
      resetForm(true);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error?.message || "Failed to update promotion hierarchy",
        variant: "destructive",
      });
    },
  });

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      return await apiRequest('DELETE', `${apiBasePath}/${id}`);
    },
    onSuccess: async () => {
      await invalidatePromotionQueries();
      toast({
        title: "Success",
        description: "Promotion hierarchy deleted successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error?.message || "Failed to delete promotion hierarchy",
        variant: "destructive",
      });
    },
  });

  const resetForm = (afterSave = false) => {
    if (isLoading && !afterSave) return;
    setEditingId(null);
    setGroupName("");
    setSelectedRanks([]);
    setRankPriorities({});
    setRankToAdd("");
  };

  const handleEdit = (hierarchy: PromotionHierarchy) => {
    if (isLoading || hierarchy.compatibilityError) return;
    setEditingId(hierarchy.id);
    setGroupName(hierarchy.groupName);
    setSelectedRanks(hierarchy.rankPath);
    setRankPriorities(Object.fromEntries(
      hierarchy.rankPath
        .filter((rank) => hierarchy.rankPriorities?.[rank] === "primary" || hierarchy.rankPriorities?.[rank] === "secondary")
        .map((rank) => [rank, hierarchy.rankPriorities![rank]])
    ));
  };

  const handleSave = () => {
    if (isLoading || (editingId !== null && hierarchyList.find((hierarchy) => hierarchy.id === editingId)?.compatibilityError)) return;
    if (!groupName.trim()) {
      toast({
        title: "Validation Error",
        description: "Please enter a group name",
        variant: "destructive",
      });
      return;
    }

    if (selectedRanks.length === 0) {
      toast({
        title: "Validation Error",
        description: "Please add at least one rank to the promotion path",
        variant: "destructive",
      });
      return;
    }

    // Check for duplicate ranks in other hierarchies
    const otherHierarchies = hierarchyList.filter(h => h.id !== editingId);
    const duplicateRanks: string[] = [];
    
    selectedRanks.forEach(rank => {
      const existingHierarchy = otherHierarchies.find(h => h.rankPath.includes(rank));
      if (existingHierarchy) {
        duplicateRanks.push(`${rank} (already in "${existingHierarchy.groupName}")`);
      }
    });

    if (duplicateRanks.length > 0) {
      toast({
        title: "Duplicate Ranks Found",
        description: `The following ranks are already in other hierarchies: ${duplicateRanks.join(', ')}. Each rank can only belong to one promotion path.`,
        variant: "destructive",
      });
      return;
    }

    const data = {
      groupName,
      rankPath: selectedRanks,
      rankPriorities: Object.fromEntries(
        selectedRanks
          .filter((rank) => rankPriorities[rank] === "primary" || rankPriorities[rank] === "secondary")
          .map((rank) => [rank, rankPriorities[rank]])
      ) as Record<string, "primary" | "secondary">,
    };

    if (editingId !== null) {
      updateMutation.mutate({ id: editingId, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const handleAddRank = () => {
    if (isLoading || !rankToAdd || selectedRanks.includes(rankToAdd)) {
      return;
    }
    setSelectedRanks([...selectedRanks, rankToAdd]);
    setRankToAdd("");
  };

  const handlePriorityChange = (rank: string, value: string) => {
    setRankPriorities((current) => {
      const next = { ...current };
      if (value === "__neutral__") {
        delete next[rank];
      } else if (value === "primary" || value === "secondary") {
        next[rank] = value;
      }
      return next;
    });
  };

  const handleRemoveRank = (rank: string) => {
    if (isLoading) return;
    setSelectedRanks(selectedRanks.filter(r => r !== rank));
    setRankPriorities((current) => {
      const next = { ...current };
      delete next[rank];
      return next;
    });
  };

  const handleMoveRank = (index: number, direction: 'up' | 'down') => {
    if (isLoading) return;
    const newRanks = [...selectedRanks];
    // 'up' means move to more senior (higher index in junior→senior array)
    // 'down' means move to more junior (lower index in junior→senior array)
    const targetIndex = direction === 'up' ? index + 1 : index - 1;
    
    if (targetIndex < 0 || targetIndex >= newRanks.length) return;
    
    [newRanks[index], newRanks[targetIndex]] = [newRanks[targetIndex], newRanks[index]];
    setSelectedRanks(newRanks);
  };

  const availableRanks = useMemo(() => {
    return companyRanks
      .filter(rank => !selectedRanks.includes(rank.label))
      .map(rank => rank.label);
  }, [companyRanks, selectedRanks]);

  const isLoading = createMutation.isPending || updateMutation.isPending || deleteMutation.isPending;

  async function invalidatePromotionQueries() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: [apiBasePath] }),
      queryClient.invalidateQueries({ predicate: (query) => {
        const key = String(query.queryKey[0] ?? "");
        return key.startsWith("/api/v2/promotions") || key.startsWith("/api/v2/admin/promotion-destination");
      } }),
    ]);
  }

  const editingCompatibilityError = editingId === null
    ? null
    : hierarchyList.find((hierarchy) => hierarchy.id === editingId)?.compatibilityError ?? null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>Promotion Hierarchy Configuration</DialogTitle>
          <DialogDescription>
            Configure promotion paths for different rank groups. Only ranks marked as "Applicable to Company" can be used.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-6 py-4">
          {standaloneMappings.isError && (
            <p role="alert" className="text-sm text-red-700">
              Existing destination settings could not be checked.
              <Button variant="link" size="sm" onClick={() => standaloneMappings.refetch()}>Retry</Button>
            </p>
          )}
          {!hierarchiesLoading && !hierarchiesError && unrepresentedSources.length > 0 && (
            <p role="alert" className="text-sm text-red-700">
              Existing destinations for {unrepresentedSources.join(", ")} are not represented in a hierarchy.
              Add a compatible hierarchy to manage these choices. Existing settings have not been changed.
            </p>
          )}
          {/* Form Section */}
          <div className="border rounded-lg p-4 space-y-4 bg-gray-50">
            <h3 className="font-semibold text-sm">
              {editingId !== null ? "Edit Hierarchy Group" : "Create New Hierarchy Group"}
            </h3>
            
            <div className="space-y-2">
              <Label htmlFor="groupName">Group Name</Label>
              <Input
                id="groupName"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                disabled={isLoading || !!editingCompatibilityError}
                placeholder="e.g., Deck Officers, Engine Officers, Ratings"
                data-testid="input-hierarchy-group-name"
              />
            </div>

            <div className="space-y-2">
              <Label>Promotion Path (senior at top → junior at bottom)</Label>
              <div className="flex gap-2">
                <Select value={rankToAdd} onValueChange={setRankToAdd} disabled={isLoading || !!editingCompatibilityError}>
                  <SelectTrigger className="flex-1" data-testid="select-rank-to-add">
                    <SelectValue placeholder="Select a rank to add" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableRanks.map((rank) => (
                      <SelectItem key={rank} value={rank}>
                        {rank}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button 
                  onClick={handleAddRank} 
                  disabled={!rankToAdd || isLoading || !!editingCompatibilityError}
                  data-testid="button-add-rank"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Rank Path List - Display in reverse (senior to junior) */}
            {selectedRanks.length > 0 && (
              <div className="space-y-2">
                <Label>Current Path ({selectedRanks.length} ranks)</Label>
                <div className="border rounded-md bg-white divide-y max-h-48 overflow-y-auto">
                  {[...selectedRanks].reverse().map((rank, displayIndex) => {
                    // Calculate the actual index in the original array
                    const actualIndex = selectedRanks.length - 1 - displayIndex;
                    return (
                      <div
                        key={`${rank}-${actualIndex}`}
                        className="flex items-center justify-between p-2 hover:bg-gray-50"
                        data-testid={`rank-item-${displayIndex}`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-gray-500 w-6">{displayIndex + 1}.</span>
                          <span className="text-sm">{rank}</span>
                          <span className="text-xs text-gray-400">
                            {displayIndex === 0 ? '(Most Senior)' : displayIndex === selectedRanks.length - 1 ? '(Entry Level)' : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Select
                            value={rankPriorities[rank] ?? "__neutral__"}
                            onValueChange={(value) => handlePriorityChange(rank, value)}
                            disabled={isLoading || !!editingCompatibilityError}
                          >
                            <SelectTrigger className="h-8 w-[132px]" aria-label={`${rank} promotion priority`}>
                              <SelectValue placeholder="Select" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__neutral__">Select</SelectItem>
                              <SelectItem value="primary">Primary</SelectItem>
                              <SelectItem value="secondary">Secondary</SelectItem>
                            </SelectContent>
                          </Select>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleMoveRank(actualIndex, 'up')}
                            disabled={actualIndex === selectedRanks.length - 1 || isLoading || !!editingCompatibilityError}
                            data-testid={`button-move-up-${displayIndex}`}
                            title="Move to more senior position"
                          >
                            <ChevronUp className="h-3 w-3" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleMoveRank(actualIndex, 'down')}
                            disabled={actualIndex === 0 || isLoading || !!editingCompatibilityError}
                            data-testid={`button-move-down-${displayIndex}`}
                            title="Move to more junior position"
                          >
                            <ChevronDown className="h-3 w-3" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleRemoveRank(rank)}
                            disabled={isLoading || !!editingCompatibilityError}
                            data-testid={`button-remove-${displayIndex}`}
                          >
                            <Trash2 className="h-3 w-3 text-red-500" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {editingCompatibilityError && (
              <p className="text-sm text-red-700" role="alert">
                {editingCompatibilityError} Resolve the hierarchy compatibility issue before editing or saving this group.
              </p>
            )}

            <div className="flex gap-2">
              <Button
                onClick={handleSave}
                disabled={isLoading || !!editingCompatibilityError}
                className="bg-[#16569e] hover:bg-[#0f4078]"
                data-testid="button-save-hierarchy"
              >
                {editingId !== null ? "Update" : "Create"} Hierarchy
              </Button>
              {editingId !== null && (
                <Button
                  onClick={() => resetForm()}
                  variant="outline"
                  disabled={isLoading}
                  data-testid="button-cancel-edit"
                >
                  Cancel Edit
                </Button>
              )}
            </div>
          </div>

          {/* Existing Hierarchies List */}
          <div className="space-y-2">
            <h3 className="font-semibold text-sm">Existing Promotion Hierarchies</h3>
            {hierarchiesLoading ? (
              <p className="text-sm text-gray-500">Loading hierarchies...</p>
            ) : hierarchiesError ? (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
                Promotion hierarchies could not be loaded. Check your connection or permissions, then retry.
                <Button variant="link" size="sm" className="ml-1 h-auto p-0 text-red-800" onClick={() => retryHierarchies()}>Retry</Button>
              </div>
            ) : hierarchyList.length === 0 ? (
              <p className="text-sm text-gray-500">No hierarchies configured yet.</p>
            ) : (
              <div className="space-y-2">
                {hierarchyList.map((hierarchy) => (
                  <div
                    key={hierarchy.id}
                    className="border rounded-lg p-3 bg-white"
                    data-testid={`hierarchy-${hierarchy.id}`}
                  >
                    <div className="flex items-start justify-between mb-2">
                      <div>
                        <h4 className="font-medium text-sm">{hierarchy.groupName}</h4>
                        <p className="text-xs text-gray-500 mt-1">
                          {hierarchy.rankPath.length} ranks in path
                        </p>
                      </div>
                      <div className="flex gap-1">
                        {hierarchy.compatibilityError && (
                          <p className="max-w-sm pr-2 text-xs text-red-700" role="alert">
                            {hierarchy.compatibilityError} Resolve this before changing or deleting the hierarchy.
                          </p>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleEdit(hierarchy)}
                          disabled={isLoading || !!hierarchy.compatibilityError}
                          data-testid={`button-edit-hierarchy-${hierarchy.id}`}
                        >
                          <Edit2 className="h-3 w-3" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          type="button"
                          onClick={async () => {
                            if (isLoading || hierarchy.compatibilityError) return;
                            const confirmed = await ask(`Delete "${hierarchy.groupName}" hierarchy?`, {
                              title: "Delete hierarchy",
                              actionLabel: "Delete hierarchy",
                              cancelLabel: "Keep hierarchy",
                            });
                            if (!confirmed) return;
                            deleteMutation.mutate(hierarchy.id);
                          }}
                          disabled={isLoading || !!hierarchy.compatibilityError}
                          data-testid={`button-delete-hierarchy-${hierarchy.id}`}
                        >
                          <Trash2 className="h-3 w-3 text-red-500" />
                        </Button>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-gray-600 flex-wrap">
                      {(() => {
                        const groups: Array<{ primary: string; secondary?: string; canPair: boolean }> = [];
                        hierarchy.rankPath.forEach((rank) => {
                          const priority = hierarchy.rankPriorities?.[rank];
                          const previousGroup = groups[groups.length - 1];
                          if (priority === "secondary" && previousGroup?.canPair && !previousGroup.secondary) {
                            previousGroup.secondary = rank;
                          } else {
                            groups.push({ primary: rank, canPair: priority !== "secondary" });
                          }
                        });
                        return (
                          <>
                            {groups.map((group, index) => (
                              <span key={`${group.primary}-${index}`} className="inline-flex items-center gap-1">
                                {index > 0 && <span className="mx-1">→</span>}
                                <span className="inline-flex items-center gap-1">
                                  {group.primary}
                                  {group.secondary && <span className="rounded bg-gray-100 px-1 py-0.5 text-[10px] normal-case tracking-normal text-gray-600">Primary</span>}
                                </span>
                                {group.secondary && (
                                  <>
                                    <span className="mx-0.5">/</span>
                                    <span className="inline-flex items-center gap-1">
                                      {group.secondary}
                                      <span className="rounded bg-gray-100 px-1 py-0.5 text-[10px] normal-case tracking-normal text-gray-600">Secondary</span>
                                    </span>
                                  </>
                                )}
                              </span>
                            ))}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <AdditionalPromotionMoves open={open} />
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              resetForm();
              onOpenChange(false);
            }}
            data-testid="button-close-dialog"
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
      {dialog}
    </Dialog>
  );
}
