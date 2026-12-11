import { useId, useState, type ReactElement, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Info } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  APPRAISAL_SECTIONS,
  APPRAISAL_SECTION_ACTIONS,
  type AppraisalSectionAction,
  type AppraisalSectionDenial,
  type AppraisalSectionRights,
} from "@shared/appraisal-section-permissions";

type Props = {
  source: AppraisalSectionRights;
  denies: AppraisalSectionDenial[];
  disabled: boolean;
  isShipRole?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onChange: (next: AppraisalSectionDenial[]) => void;
};

const grid = "grid grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] items-center border-b border-gray-200";
const checkboxStyle = "h-[18px] w-[18px] border-gray-300 data-[state=checked]:bg-[#52baf3] data-[state=checked]:border-[#52baf3] data-[state=indeterminate]:bg-[#52baf3] data-[state=indeterminate]:border-[#52baf3]";

function PermissionHint({ trigger, children }: { trigger: ReactElement; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger
        asChild
        onClick={(event) => { event.preventDefault(); event.stopPropagation(); setOpen(true); }}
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

export function AppraisalSectionPermissionEditor({
  source,
  denies,
  disabled,
  isShipRole = false,
  open: controlledOpen,
  onOpenChange,
  onChange,
}: Props) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (onOpenChange) onOpenChange(next);
    else setUncontrolledOpen(next);
  };
  const sectionListId = useId();

  const restrictedCount = new Set(
    denies
      .filter((d) => APPRAISAL_SECTIONS.some((s) => s.key === d.resource) && source[d.action])
      .map((d) => d.resource),
  ).size;

  const isDenied = (resource: string, action: AppraisalSectionAction) =>
    denies.some((d) => d.resource === resource && d.action === action);

  const toggleAction = (resource: string, action: AppraisalSectionAction, checked: boolean) => {
    const rest = denies.filter((d) => !(d.resource === resource && d.action === action));
    onChange(checked ? rest : [...rest, { resource, action }]);
  };

  return (
    <TooltipProvider delayDuration={150}>
      <div className="bg-sky-50/30" data-testid="appraisal-section-permissions">
        <div className="flex min-h-10 max-w-full items-center gap-1 overflow-x-auto whitespace-nowrap border-b border-gray-200 py-2 pl-9 text-sm font-medium">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={sectionListId}
            onClick={() => setOpen(!open)}
            className="flex items-center gap-1 whitespace-nowrap"
          >
            {open ? <ChevronDown size={16} className="text-gray-500" /> : <ChevronRight size={16} className="text-gray-500" />}
            Appraisal sections — shared across all statuses
          </button>
          {" "}
          <PermissionHint trigger={<button type="button" aria-label="About shared appraisal section permissions"><Info size={14} /></button>}>
            These rights apply to appraisal sections in every status. Untick to remove a right for one section only; denials apply in the form, view popup, API and PDF.
          </PermissionHint>
          {restrictedCount > 0 && (
            <span className="ml-1 text-[10px] font-normal text-gray-600" data-testid="appraisal-section-restriction-marker">
              {restrictedCount} {restrictedCount === 1 ? "section" : "sections"} restricted
            </span>
          )}
        </div>
        {open && (
          <div id={sectionListId}>
            {APPRAISAL_SECTIONS.map((section) => {
              const isPartG = section.part === "G";
              const shipLockedWrite = isPartG && isShipRole;
              const availableActions = APPRAISAL_SECTION_ACTIONS.filter(
                (action) => source[action] && !(shipLockedWrite && action !== "view"),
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
              const showHint = Boolean(deniedSentence) || shipLockedWrite;

              return (
                <div
                  key={section.key}
                  className={`${grid} min-h-10`}
                  data-testid={`appraisal-section-row-${section.key}`}
                >
                  <div className="flex min-w-0 items-center gap-1 py-1 pl-14 pr-2">
                    <span className="min-w-0 text-xs font-medium leading-4">{section.label}</span>
                    {showHint && (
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
                        {shipLockedWrite && (
                          <div>Ship logins cannot edit or submit Part G (Office Review &amp; Follow-up).</div>
                        )}
                        {deniedSentence && <div>{deniedSentence}</div>}
                      </PermissionHint>
                    )}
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
                  {APPRAISAL_SECTION_ACTIONS.map((action) => {
                    const shipBlocked = shipLockedWrite && action !== "view";
                    const available = source[action] && !shipBlocked;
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
    </TooltipProvider>
  );
}
