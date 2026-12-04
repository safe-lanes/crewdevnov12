import { useState } from "react";
import { Info } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  PERSONAL_ACTIONS, PERSONAL_HELP, PERSONAL_LABEL, PERSONAL_RESOURCE,
  type PersonalAction, type PersonalDenial, type PersonalRights,
} from "@shared/crew-personal-permissions";

export function PersonalSectionPermissionEditor({ source, denies, disabled, ready, vessel, onChange, depth = 2 }: {
  source: PersonalRights; denies: PersonalDenial[]; disabled: boolean; ready: boolean;
  vessel: boolean; depth?: number; onChange: (next: PersonalDenial[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const available = (action: PersonalAction) => source[action] &&
    (action === "view" || (!vessel && !denies.some(denial => denial.action === "view")));
  const allowed = (action: PersonalAction) => available(action) &&
    !denies.some(denial => denial.action === action);
  const reason = (action:PersonalAction) => !ready ? "Permissions are loading."
    : disabled ? "You cannot change this role's permissions."
    : !source[action] ? `Unavailable: Crew Database ${action} is not granted.`
    : action!=="view"&&vessel ? "Vessel users cannot write to Crew Database."
    : action!=="view"&&denies.some(d=>d.action==="view") ? "Unavailable while B — Personal details View is denied."
    : allowed(action) ? `Allowed, inherited from Crew Database ${action}.` : "Denied for B — Personal details.";
  const all = PERSONAL_ACTIONS.every(allowed);
  const some = PERSONAL_ACTIONS.some(allowed);
  const change = (actions: readonly PersonalAction[], checked: boolean) => {
    const eligible = actions.filter(available);
    const next = denies.filter(denial => !eligible.includes(denial.action));
    if (!checked) for (const action of eligible) next.push({ resource: PERSONAL_RESOURCE, action });
    onChange(next);
  };

  return <div data-testid="permission-row-personal-section"
    className="grid grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] items-center border-b border-gray-200 bg-gray-50/50 transition-colors hover:bg-blue-50/30"
    style={{ paddingLeft: depth > 0 ? `min(${depth * 24 + 16}px, 12vw)` : "8px" }}>
    <div className="flex min-w-0 items-center gap-1 py-2.5 pr-1 sm:gap-2 sm:pr-2">
      <span className="w-4 shrink-0 sm:w-[20px]" />
      <span className="inline-flex min-w-0 items-center gap-1 break-words text-xs font-medium text-gray-800 sm:text-sm"
        data-testid="text-menu-name-personal-section">
        {PERSONAL_LABEL}{" "}
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" aria-label={`About ${PERSONAL_LABEL} permissions`} aria-describedby="crew-personal-help"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-gray-500 outline-none hover:bg-sky-100 hover:text-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600">
              <Info aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </PopoverTrigger>
          <PopoverContent id="crew-personal-help" role="tooltip" align="start"
            className="w-[min(22rem,85vw)] whitespace-normal break-words border-gray-300 bg-white px-3 py-2 text-[11px] font-normal leading-4 text-gray-700">
            {PERSONAL_HELP}
          </PopoverContent>
        </Popover>
      </span>
    </div>
    <div className="flex items-center justify-center py-2.5">
      <Checkbox aria-label={`Select all ${PERSONAL_LABEL} actions`} checked={ready && (all ? true : some ? "indeterminate" : false)}
        disabled={disabled || !ready || !PERSONAL_ACTIONS.some(available)}
        className="h-[18px] w-[18px] border-gray-300 data-[state=checked]:border-[#52baf3] data-[state=checked]:bg-[#52baf3] data-[state=indeterminate]:border-[#52baf3] data-[state=indeterminate]:bg-[#52baf3]"
        onCheckedChange={checked => change(PERSONAL_ACTIONS, !!checked)} />
    </div>
    {PERSONAL_ACTIONS.map(action => <div key={action} title={reason(action)} className="flex items-center justify-center py-2.5">
      <Checkbox data-testid={`personal-permission-${action}`} aria-label={`${PERSONAL_LABEL} ${action}`}
        checked={ready && allowed(action)} disabled={disabled || !ready || !available(action)}
        className="h-[18px] w-[18px] border-gray-300 data-[state=checked]:border-[#52baf3] data-[state=checked]:bg-[#52baf3]"
        onCheckedChange={checked => change([action], !!checked)} />
    </div>)}
  </div>;
}
