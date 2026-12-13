import { useId, useState, type ReactElement, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Info } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  PART_A_RESOURCE, PART_C_SECTIONS, RECRUITMENT_PERMISSION_ROWS, RECRUITMENT_SECTIONS, SECTION_ACTIONS, TAB_NAMES,
  type SectionDenial, type SectionAction, type SectionRights,
} from "@shared/recruitment-section-permissions";

type Props = {
  denies: SectionDenial[];
  tabs: Record<string, SectionRights>;
  disabled: boolean;
  expandedGroups?: ReadonlySet<string>;
  onToggleGroup?: (groupKey: string) => void;
  onChange: (next: SectionDenial[]) => void;
};
const grid = "grid grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] items-center border-b border-gray-200";
const checkboxStyle = "h-[18px] w-[18px] border-gray-300 data-[state=checked]:bg-[#52baf3] data-[state=checked]:border-[#52baf3]";

function PermissionHint({ trigger, children }: { trigger: ReactElement; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <Tooltip open={open} onOpenChange={setOpen}>
    <TooltipTrigger asChild onClick={event => { event.preventDefault(); event.stopPropagation(); setOpen(true); }}
      onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); setOpen(true); } }}>
      {trigger}
    </TooltipTrigger>
    <TooltipContent className="max-w-sm text-xs">{children}</TooltipContent>
  </Tooltip>;
}

function PermissionRow({ section, denies, tabs, disabled, onChange, partA = false }: {
  section: { key: string; label: string }; denies: SectionDenial[]; tabs: Record<string, SectionRights>;
  disabled: boolean; onChange: Props["onChange"]; partA?: boolean;
}) {
  const inherited = (action: SectionAction) => TAB_NAMES.map(tab => ({ tab, allowed: !!tabs[tab]?.[action] }));
  const isDenied = (action: SectionAction) => denies.some(d => d.resource === section.key && d.action === action);
  const deniedActions = SECTION_ACTIONS.filter(isDenied);
  const differingActions = SECTION_ACTIONS.flatMap(action => {
    const rights = inherited(action);
    const differs = rights.some(tab => tab.allowed !== rights[0].allowed);
    return differs && !isDenied(action) ? [{ action, rights }] : [];
  });
  const actionNames = deniedActions.map(action => action[0].toUpperCase() + action.slice(1));
  const deniedSentence = actionNames.length === 1
    ? `Denied action: ${actionNames[0]}.`
    : `Denied actions: ${actionNames.slice(0, -1).join(", ")} and ${actionNames.at(-1)}.`;
  return <div className={`${grid} min-h-10`} data-testid={`section-permission-row-${section.key}`}>
    <div className={`flex min-w-0 items-center gap-1 py-1 pr-2 ${partA ? "pl-20" : "pl-24"}`}>
      <span className="min-w-0 text-xs font-medium leading-4">{section.label}</span>
      {(deniedActions.length > 0 || differingActions.length > 0) &&
        <PermissionHint trigger={<button type="button" aria-label={`About ${section.label} permissions`}
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-gray-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500">
          <Info size={14} aria-hidden="true" />
        </button>}>
          {deniedActions.length > 0 && <div>{deniedSentence}</div>}
          {differingActions.map(({ action, rights }) =>
            <div key={action}>{action[0].toUpperCase() + action.slice(1)}: {rights
              .map(tab => `${tab.tab}: Inherited: ${tab.allowed ? "Allowed" : "Denied"}`).join("; ")}</div>)}
        </PermissionHint>}
    </div>
    <div aria-hidden="true" />
    {SECTION_ACTIONS.map(action => {
      const available = inherited(action).some(tab => tab.allowed);
      const denied = isDenied(action);
      return <div key={action} className="flex min-w-0 items-center justify-center py-1">
        <Checkbox aria-label={`${section.label} ${action}`} disabled={disabled || !available}
          checked={available && !denied} className={`${checkboxStyle} ${!available ? "bg-gray-100" : ""}`}
          onCheckedChange={checked => onChange([...denies.filter(d => !(d.resource === section.key && d.action === action)),
            ...(checked ? [] : [{ resource: section.key, action }])])} />
      </div>;
    })}
  </div>;
}

export function RecruitmentSectionPermissionEditor({ denies, tabs, disabled, expandedGroups, onToggleGroup, onChange }: Props) {
  const [uncontrolledApplicationOpen, setUncontrolledApplicationOpen] = useState(false);
  const [uncontrolledPartOpen, setUncontrolledPartOpen] = useState(false);
  const [uncontrolledPartCOpen, setUncontrolledPartCOpen] = useState(false);
  const applicationOpen = expandedGroups ? expandedGroups.has("recruitment:application") : uncontrolledApplicationOpen;
  const partOpen = expandedGroups ? expandedGroups.has("recruitment:partB") : uncontrolledPartOpen;
  const partCOpen = expandedGroups ? expandedGroups.has("recruitment:partC") : uncontrolledPartCOpen;
  const toggleApplication = () => (onToggleGroup ? onToggleGroup("recruitment:application") : setUncontrolledApplicationOpen(v => !v));
  const togglePartB = () => (onToggleGroup ? onToggleGroup("recruitment:partB") : setUncontrolledPartOpen(v => !v));
  const togglePartC = () => (onToggleGroup ? onToggleGroup("recruitment:partC") : setUncontrolledPartCOpen(v => !v));
  const applicationId = useId(), partId = useId(), partCId = useId();
  const countRestricted = (rows: readonly { key: string }[]) => new Set(denies
    .filter(denial => rows.some(section => section.key === denial.resource) &&
      TAB_NAMES.some(tab => tabs[tab]?.[denial.action]))
    .map(denial => denial.resource)).size;
  const restrictedCount = countRestricted(RECRUITMENT_PERMISSION_ROWS);
  const partBRestrictedCount = countRestricted(RECRUITMENT_SECTIONS);
  const partCRestrictedCount = countRestricted(PART_C_SECTIONS);
  return <TooltipProvider delayDuration={150}>
    <div className="bg-sky-50/30" data-testid="recruitment-section-permissions">
      <div className="flex min-h-10 max-w-full items-center gap-1 overflow-x-auto whitespace-nowrap py-2 pl-9 text-sm font-medium">
        <button type="button" aria-expanded={applicationOpen} aria-controls={applicationId} onClick={toggleApplication}
          className="flex items-center gap-1 whitespace-nowrap">
          {applicationOpen ? <ChevronDown size={16} className="text-gray-500" /> : <ChevronRight size={16} className="text-gray-500" />}
          Application sections — shared across all statuses
        </button>
        {" "}
        <PermissionHint trigger={<button type="button" aria-label="About shared application section permissions"><Info size={14} /></button>}>
          These rights apply to application sections in every candidate status. A denial here applies on every tab and in every export, PDF and report.
        </PermissionHint>
        {restrictedCount > 0 && <span className="ml-1 text-[10px] font-normal text-gray-600" data-testid="recruitment-section-restriction-marker">
          {restrictedCount} {restrictedCount === 1 ? "section" : "sections"} restricted
        </span>}
      </div>
      {applicationOpen && <div id={applicationId}>
        <PermissionRow section={{ key: PART_A_RESOURCE, label: "Part A — Seafarer’s Particulars" }} denies={denies} tabs={tabs} disabled={disabled} onChange={onChange} partA />
        <div>
          <div className="flex min-h-10 items-center gap-2 pl-14">
            <button type="button" aria-expanded={partOpen} aria-controls={partId} onClick={togglePartB}
              className="flex items-center gap-1 py-2 text-sm font-medium">
              {partOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}Part B — Company Processing
            </button>
            <PermissionHint trigger={<button type="button" aria-label="About Part B section permissions"><Info size={14} /></button>}>
              These sections follow this role’s Recruitment rights above. Untick to remove a right for one section only.
            </PermissionHint>
            {partBRestrictedCount > 0 && <span className="ml-1 text-[10px] font-normal text-gray-600" data-testid="recruitment-part-b-restriction-marker">
              {partBRestrictedCount} {partBRestrictedCount === 1 ? "section" : "sections"} restricted
            </span>}
          </div>
          {partOpen && <div id={partId}>
            {RECRUITMENT_SECTIONS.map(section => <PermissionRow key={section.key} section={section} denies={denies} tabs={tabs} disabled={disabled} onChange={onChange} />)}
          </div>}
        </div>
        <div className="mt-1 border-t border-gray-200">
          <div className="flex min-h-10 items-center gap-2 pl-14">
            <button type="button" aria-expanded={partCOpen} aria-controls={partCId} onClick={togglePartC}
              className="flex items-center gap-1 py-2 text-sm font-medium">
              {partCOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}Part C — Approval
            </button>
            <PermissionHint trigger={<button type="button" aria-label="About Part C section permissions"><Info size={14} /></button>}>
              C1 Create, Edit and Delete manage the approver list only. The assigned person decides with C1 View; administrators do not get permission to make another person’s decision.
              {" "}C1 list management is separate from decision authority. C2 and C3 permissions apply only to their own sections.
            </PermissionHint>
            {partCRestrictedCount > 0 && <span className="ml-1 text-[10px] font-normal text-gray-600" data-testid="recruitment-part-c-restriction-marker">
              {partCRestrictedCount} {partCRestrictedCount === 1 ? "section" : "sections"} restricted
            </span>}
          </div>
          {partCOpen && <div id={partCId}>
            {PART_C_SECTIONS.map(section => <PermissionRow key={section.key} section={section} denies={denies} tabs={tabs} disabled={disabled} onChange={onChange} />)}
          </div>}
        </div>
      </div>}
    </div>
  </TooltipProvider>;
}
