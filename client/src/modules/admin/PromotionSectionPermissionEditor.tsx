import { useId, useState, type ReactElement, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Info } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  PROMOTION_CHECKLIST_ROWS,
  PROMOTION_REVIEW_SECTIONS,
  PROMOTION_SECTION_ACTIONS,
  type PromotionSectionAction,
  type PromotionSectionDenial,
  type PromotionSectionRights,
} from "@shared/promotion-section-permissions";

type Props = {
  reviewSource: PromotionSectionRights;
  checklistModuleView: boolean;
  denies: PromotionSectionDenial[];
  disabled: boolean;
  isShipRole?: boolean;
  reviewOpen?: boolean;
  onReviewOpenChange?: (open: boolean) => void;
  checklistOpen?: boolean;
  onChecklistOpenChange?: (open: boolean) => void;
  onChange: (next: PromotionSectionDenial[]) => void;
};

const grid = "grid grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] items-center border-b border-gray-200";
const checkboxStyle =
  "h-[18px] w-[18px] border-gray-300 data-[state=checked]:bg-[#52baf3] data-[state=checked]:border-[#52baf3] data-[state=indeterminate]:bg-[#52baf3] data-[state=indeterminate]:border-[#52baf3]";

function PermissionHint({ trigger, children }: { trigger: ReactElement; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger
        asChild
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            setOpen(true);
          }
        }}
      >
        {trigger}
      </TooltipTrigger>
      <TooltipContent className="max-w-sm text-xs">{children}</TooltipContent>
    </Tooltip>
  );
}

export function PromotionSectionPermissionEditor({
  reviewSource,
  checklistModuleView,
  denies,
  disabled,
  isShipRole = false,
  reviewOpen: controlledReviewOpen,
  onReviewOpenChange,
  checklistOpen: controlledChecklistOpen,
  onChecklistOpenChange,
  onChange,
}: Props) {
  const [uncontrolledReviewOpen, setUncontrolledReviewOpen] = useState(false);
  const [uncontrolledChecklistOpen, setUncontrolledChecklistOpen] = useState(false);
  const reviewOpen = controlledReviewOpen ?? uncontrolledReviewOpen;
  const checklistOpen = controlledChecklistOpen ?? uncontrolledChecklistOpen;
  const setReviewOpen = (next: boolean) => {
    if (onReviewOpenChange) onReviewOpenChange(next);
    else setUncontrolledReviewOpen(next);
  };
  const setChecklistOpen = (next: boolean) => {
    if (onChecklistOpenChange) onChecklistOpenChange(next);
    else setUncontrolledChecklistOpen(next);
  };

  const reviewListId = useId();
  const checklistListId = useId();

  const isDenied = (resource: string, action: PromotionSectionAction) =>
    denies.some((d) => d.resource === resource && d.action === action);

  const toggleAction = (resource: string, action: PromotionSectionAction, checked: boolean) => {
    const rest = denies.filter((d) => !(d.resource === resource && d.action === action));
    onChange(checked ? rest : [...rest, { resource, action }]);
  };

  const reviewRestrictedCount = new Set(
    denies
      .filter((d) => {
        const sec = PROMOTION_REVIEW_SECTIONS.find((s) => s.key === d.resource);
        if (!sec || !sec.allowedActions.includes(d.action)) return false;
        const shipLocked = sec.shipWriteBlocked && isShipRole && d.action !== "view";
        return !shipLocked && reviewSource[d.action];
      })
      .map((d) => d.resource),
  ).size;

  const checklistViewDenied = isDenied("promotion.checklist", "view");
  const checklistRestrictedCount = new Set(
    denies
      .filter((d) => {
        const row = PROMOTION_CHECKLIST_ROWS.find((c) => c.key === d.resource);
        return Boolean(row && row.allowedActions.includes(d.action) && checklistModuleView);
      })
      .map((d) => d.resource),
  ).size;

  return (
    <TooltipProvider delayDuration={150}>
      {/* Block 1: Promotion Review sections */}
      <div className="bg-sky-50/30" data-testid="promotion-review-section-permissions">
        <div className="flex min-h-10 max-w-full items-center gap-1 overflow-x-auto whitespace-nowrap border-b border-gray-200 py-2 pl-9 text-sm font-medium">
          <button
            type="button"
            aria-expanded={reviewOpen}
            aria-controls={reviewListId}
            onClick={() => setReviewOpen(!reviewOpen)}
            className="flex items-center gap-1 whitespace-nowrap"
            data-testid="toggle-promotion-review-sections"
          >
            {reviewOpen ? <ChevronDown size={16} className="text-gray-500" /> : <ChevronRight size={16} className="text-gray-500" />}
            Promotion Review sections — shared across all statuses
          </button>
          {" "}
          <PermissionHint
            trigger={
              <button
                type="button"
                aria-label="About shared promotion review section permissions"
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-gray-500"
              >
                <Info size={14} />
              </button>
            }
          >
            View inherits from Promotions; Create, Edit and Delete inherit from Promotions All. Untick to remove a right for one section only; denials apply in the form, API and PDF.
          </PermissionHint>
          {reviewRestrictedCount > 0 && (
            <span className="ml-1 text-[10px] font-normal text-gray-600" data-testid="promotion-review-restriction-marker">
              {reviewRestrictedCount} {reviewRestrictedCount === 1 ? "section" : "sections"} restricted
            </span>
          )}
        </div>
        {reviewOpen && (
          <div id={reviewListId}>
            {PROMOTION_REVIEW_SECTIONS.map((section) => {
              const shipLockedWrite = section.shipWriteBlocked && isShipRole;
              const availableActions = PROMOTION_SECTION_ACTIONS.filter(
                (action) =>
                  section.allowedActions.includes(action) &&
                  reviewSource[action] &&
                  !(shipLockedWrite && action !== "view"),
              );
              const deniedActions = availableActions.filter((action) => isDenied(section.key, action));
              const allChecked =
                availableActions.length > 0 &&
                availableActions.every((action) => !isDenied(section.key, action));
              const someChecked =
                !allChecked &&
                availableActions.some((action) => !isDenied(section.key, action));
              const actionNames = deniedActions.map((a) => a[0].toUpperCase() + a.slice(1));
              const deniedSentence =
                actionNames.length === 1
                  ? `Denied action: ${actionNames[0]}.`
                  : actionNames.length > 1
                    ? `Denied actions: ${actionNames.slice(0, -1).join(", ")} and ${actionNames.at(-1)}.`
                    : null;

              return (
                <div
                  key={section.key}
                  className={`${grid} min-h-10`}
                  data-testid={`promotion-section-row-${section.key}`}
                >
                  <div className="flex min-w-0 items-center gap-1 py-1 pl-20 pr-2">
                    <span className="min-w-0 text-xs font-medium leading-4">{section.label}</span>
                    {" "}
                    <PermissionHint
                      trigger={
                        <button
                          type="button"
                          aria-label={`About ${section.label} permissions`}
                          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-gray-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                        >
                          <Info size={14} aria-hidden="true" />
                        </button>
                      }
                    >
                      <div>{section.hint}</div>
                      {shipLockedWrite && (
                        <div className="mt-1">Ship logins cannot edit {section.label}.</div>
                      )}
                      {deniedSentence && <div className="mt-1">{deniedSentence}</div>}
                    </PermissionHint>
                  </div>
                  <div className="flex min-w-0 items-center justify-center py-1">
                    <Checkbox
                      aria-label={`${section.label} all`}
                      disabled={disabled || availableActions.length === 0}
                      checked={allChecked ? true : someChecked ? "indeterminate" : false}
                      className={`${checkboxStyle} ${availableActions.length === 0 ? "bg-gray-100" : ""}`}
                      onCheckedChange={() => {
                        const rest = denies.filter((d) => d.resource !== section.key);
                        if (allChecked) {
                          onChange([...rest, ...availableActions.map((action) => ({ resource: section.key, action }))]);
                        } else {
                          onChange(rest);
                        }
                      }}
                    />
                  </div>
                  {PROMOTION_SECTION_ACTIONS.map((action) => {
                    const supported = section.allowedActions.includes(action);
                    const shipBlocked = shipLockedWrite && action !== "view";
                    const available = supported && reviewSource[action] && !shipBlocked;
                    const denied = isDenied(section.key, action);
                    return (
                      <div key={action} className="flex min-w-0 items-center justify-center py-1">
                        <Checkbox
                          aria-label={`${section.label} ${action}`}
                          data-testid={`checkbox-${section.key}-${action}`}
                          disabled={disabled || !available}
                          checked={available && !denied}
                          className={`${checkboxStyle} ${!available ? "bg-gray-100" : ""}`}
                          onCheckedChange={(checked) => toggleAction(section.key, action, !!checked)}
                        />
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Block 2: Promotion Checklist */}
      <div className="bg-sky-50/30" data-testid="promotion-checklist-permissions">
        <div className="flex min-h-10 max-w-full items-center gap-1 overflow-x-auto whitespace-nowrap border-b border-gray-200 py-2 pl-9 text-sm font-medium">
          <button
            type="button"
            aria-expanded={checklistOpen}
            aria-controls={checklistListId}
            onClick={() => setChecklistOpen(!checklistOpen)}
            className="flex items-center gap-1 whitespace-nowrap"
            data-testid="toggle-promotion-checklist-sections"
          >
            {checklistOpen ? <ChevronDown size={16} className="text-gray-500" /> : <ChevronRight size={16} className="text-gray-500" />}
            Promotion Checklist
          </button>
          {" "}
          <PermissionHint
            trigger={
              <button
                type="button"
                aria-label="About promotion checklist permissions"
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-gray-500"
              >
                <Info size={14} />
              </button>
            }
          >
            Each checklist row inherits from Promotions View. Untick to deny a specific checklist area or action; greyed boxes do not apply to that row.
          </PermissionHint>
          {checklistRestrictedCount > 0 && (
            <span className="ml-1 text-[10px] font-normal text-gray-600" data-testid="promotion-checklist-restriction-marker">
              {checklistRestrictedCount} {checklistRestrictedCount === 1 ? "area" : "areas"} restricted
            </span>
          )}
        </div>
        {checklistOpen && (
          <div id={checklistListId}>
            {PROMOTION_CHECKLIST_ROWS.map((row) => {
              const gatedByChecklistView = row.area !== "checklist" && checklistViewDenied;
              const availableActions = PROMOTION_SECTION_ACTIONS.filter(
                (action) =>
                  row.allowedActions.includes(action) &&
                  checklistModuleView &&
                  !gatedByChecklistView,
              );
              const deniedActions = availableActions.filter((action) => isDenied(row.key, action));
              const allChecked =
                availableActions.length > 0 &&
                availableActions.every((action) => !isDenied(row.key, action));
              const someChecked =
                !allChecked &&
                availableActions.some((action) => !isDenied(row.key, action));
              const actionNames = deniedActions.map((a) => a[0].toUpperCase() + a.slice(1));
              const deniedSentence =
                actionNames.length === 1
                  ? `Denied action: ${actionNames[0]}.`
                  : actionNames.length > 1
                    ? `Denied actions: ${actionNames.slice(0, -1).join(", ")} and ${actionNames.at(-1)}.`
                    : null;

              return (
                <div
                  key={row.key}
                  className={`${grid} min-h-10`}
                  data-testid={`promotion-section-row-${row.key}`}
                >
                  <div className="flex min-w-0 items-center gap-1 py-1 pl-20 pr-2">
                    <span className="min-w-0 text-xs font-medium leading-4">{row.label}</span>
                    {" "}
                    <PermissionHint
                      trigger={
                        <button
                          type="button"
                          aria-label={`About ${row.label} permissions`}
                          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-gray-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                        >
                          <Info size={14} aria-hidden="true" />
                        </button>
                      }
                    >
                      <div>{row.hint}</div>
                      {gatedByChecklistView && (
                        <div className="mt-1">Unavailable while Checklist View is denied.</div>
                      )}
                      {deniedSentence && <div className="mt-1">{deniedSentence}</div>}
                    </PermissionHint>
                  </div>
                  <div className="flex min-w-0 items-center justify-center py-1">
                    <Checkbox
                      aria-label={`${row.label} all`}
                      disabled={disabled || availableActions.length === 0}
                      checked={allChecked ? true : someChecked ? "indeterminate" : false}
                      className={`${checkboxStyle} ${availableActions.length === 0 ? "bg-gray-100" : ""}`}
                      onCheckedChange={() => {
                        const rest = denies.filter((d) => d.resource !== row.key);
                        if (allChecked) {
                          onChange([...rest, ...availableActions.map((action) => ({ resource: row.key, action }))]);
                        } else {
                          onChange(rest);
                        }
                      }}
                    />
                  </div>
                  {PROMOTION_SECTION_ACTIONS.map((action) => {
                    const supported = row.allowedActions.includes(action);
                    const available = supported && checklistModuleView && !gatedByChecklistView;
                    const denied = isDenied(row.key, action);
                    return (
                      <div key={action} className="flex min-w-0 items-center justify-center py-1">
                        <Checkbox
                          aria-label={`${row.label} ${action}`}
                          data-testid={`checkbox-${row.key}-${action}`}
                          disabled={disabled || !available}
                          checked={available && !denied}
                          className={`${checkboxStyle} ${!available ? "bg-gray-100" : ""}`}
                          onCheckedChange={(checked) => toggleAction(row.key, action, !!checked)}
                        />
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
