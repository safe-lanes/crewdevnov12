import { useId, useState, type ReactElement, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Info } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  PART_A_RESOURCE, PART_C_SECTIONS, RECRUITMENT_SECTIONS, SECTION_ACTIONS, TAB_NAMES,
  type SectionDenial, type SectionAction, type SectionRights,
} from "@shared/recruitment-section-permissions";

type Props = { denies: SectionDenial[]; tabs: Record<string, SectionRights>; disabled: boolean; onChange: (next: SectionDenial[]) => void };
const grid = "grid grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] items-center border-b border-gray-200";
const checkboxStyle = "h-[18px] w-[18px] border-gray-300 data-[state=checked]:bg-[#52baf3] data-[state=checked]:border-[#52baf3]";
const missingRight = "This role does not have this right on Recruitment.";
const partAViewExplanation = "Viewing Part A follows this role’s Recruitment rights above. A Part A-only view restriction will be added in a later update.";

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
  const editableDenial = (denial: SectionDenial) => denial.resource === section.key && !(partA && denial.action === "view");
  const hasDenials = denies.some(editableDenial);
  return <div className={`${grid} min-h-10`} data-testid={`section-permission-row-${section.key}`}>
    <div className="min-w-0 py-1 pl-20 pr-2">
      <span className="block text-xs font-medium leading-4">{section.label}</span>
      {hasDenials && <button type="button" disabled={disabled}
        className="block text-left text-[10px] leading-3 text-blue-700 underline disabled:text-gray-400"
        onClick={() => onChange(denies.filter(denial => !editableDenial(denial)))}>Use inherited permissions</button>}
    </div>
    <div aria-hidden="true" />
    {SECTION_ACTIONS.map(action => {
      const inheritedRights = inherited(action);
      const same = inheritedRights.every(tab => tab.allowed === inheritedRights[0].allowed);
      const available = inheritedRights.some(tab => tab.allowed);
      const denied = isDenied(action);
      const pendingView = partA && action === "view";
      const checkbox = <Checkbox aria-label={`${section.label} ${action}`} disabled={disabled || !available || pendingView}
        checked={available && !denied} className={`${checkboxStyle} ${!available || pendingView ? "bg-gray-100" : ""} ${pendingView ? "grayscale" : ""}`}
        onCheckedChange={checked => onChange([...denies.filter(d => !(d.resource === section.key && d.action === action)),
          ...(checked ? [] : [{ resource: section.key, action }])])} />;
      return <div key={action} className="flex min-w-0 flex-col items-center justify-center py-1">
        <div className="flex items-center justify-center gap-1">
          {available && !pendingView ? checkbox : <PermissionHint trigger={<span tabIndex={0} role="group"
            aria-label={`${section.label} ${action} unavailable`} className="inline-flex rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500">{checkbox}</span>}>
            {pendingView ? partAViewExplanation : missingRight}
          </PermissionHint>}
          {!same && <PermissionHint trigger={<button type="button" aria-label={`${section.label} ${action} by tab`}
            className="rounded text-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"><Info size={12} /></button>}>
            {inheritedRights.map(tab => <div key={tab.tab}>{tab.tab}: {denied ? "Denied" : `Inherited: ${tab.allowed ? "Allowed" : "Denied"}`}</div>)}
          </PermissionHint>}
        </div>
        {denied && <span className="text-[10px] leading-3 text-gray-700">{pendingView ? "Not enforced for reads" : "Denied"}</span>}
      </div>;
    })}
  </div>;
}

export function RecruitmentSectionPermissionEditor({ denies, tabs, disabled, onChange }: Props) {
  const [applicationOpen, setApplicationOpen] = useState(true);
  const [partOpen, setPartOpen] = useState(true);
  const [partCOpen, setPartCOpen] = useState(true);
  const applicationId = useId(), partId = useId(), partCId = useId();
  return <TooltipProvider delayDuration={150}>
    <div className="bg-sky-50/30" data-testid="recruitment-section-permissions">
      <button type="button" aria-expanded={applicationOpen} aria-controls={applicationId} onClick={() => setApplicationOpen(!applicationOpen)}
        className="flex min-h-10 items-center gap-1 py-2 pl-9 text-sm font-medium">
        {applicationOpen ? <ChevronDown size={16} className="text-gray-500" /> : <ChevronRight size={16} className="text-gray-500" />}
        Recruitment Application
      </button>
      {applicationOpen && <div id={applicationId}>
        <PermissionRow section={{ key: PART_A_RESOURCE, label: "Part A — Seafarer’s Particulars" }} denies={denies} tabs={tabs} disabled={disabled} onChange={onChange} partA />
        <div>
          <div className="flex min-h-10 items-center gap-2 pl-14">
            <button type="button" aria-expanded={partOpen} aria-controls={partId} onClick={() => setPartOpen(!partOpen)}
              className="flex items-center gap-1 py-2 text-sm font-medium">
              {partOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}Part B — Company Processing
            </button>
            <PermissionHint trigger={<button type="button" aria-label="About Part B section permissions"><Info size={14} /></button>}>
              These sections follow this role’s Recruitment rights above. Untick to remove a right for one section only.
            </PermissionHint>
          </div>
          {partOpen && <div id={partId}>
            {RECRUITMENT_SECTIONS.map(section => <PermissionRow key={section.key} section={section} denies={denies} tabs={tabs} disabled={disabled} onChange={onChange} />)}
          </div>}
        </div>
        <div className="mt-1 border-t border-gray-200">
          <div className="flex min-h-10 items-center gap-2 pl-14">
            <button type="button" aria-expanded={partCOpen} aria-controls={partCId} onClick={() => setPartCOpen(!partCOpen)}
              className="flex items-center gap-1 py-2 text-sm font-medium">
              {partCOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}Part C — Approval
            </button>
            <PermissionHint trigger={<button type="button" aria-label="About Part C section permissions"><Info size={14} /></button>}>
              C1 Create, Edit and Delete manage the approver list only. The assigned person decides with C1 View; administrators do not get permission to make another person’s decision.
            </PermissionHint>
          </div>
          {partCOpen && <div id={partCId}>
            <p className="mb-2 pl-20 pr-3 text-xs text-gray-600">C1 list management is separate from decision authority. C2 and C3 permissions apply only to their own sections.</p>
            {PART_C_SECTIONS.map(section => <PermissionRow key={section.key} section={section} denies={denies} tabs={tabs} disabled={disabled} onChange={onChange} />)}
          </div>}
        </div>
      </div>}
    </div>
  </TooltipProvider>;
}
