import {useState} from "react";
import {Info} from "lucide-react";
import {Checkbox} from "@/components/ui/checkbox";
import {Popover,PopoverContent,PopoverTrigger} from "@/components/ui/popover";
import {BRIEFING_ACTIONS,BRIEFING_HELP,BRIEFING_LABEL,BRIEFING_RESOURCE,
  type BriefingAction,type BriefingDenial,type BriefingRights} from "@shared/crew-briefing-permissions";

export function BriefingSectionPermissionEditor({source,denies,disabled,ready,vessel,onChange,depth=2}:{
  source:BriefingRights;denies:BriefingDenial[];disabled:boolean;ready:boolean;vessel:boolean;
  depth?:number;
  onChange:(next:BriefingDenial[])=>void;
}) {
  const [open,setOpen]=useState(false);
  const viewDenied=denies.some(d=>d.action==="view");
  const available=(a:BriefingAction)=>source[a]&&(a==="view"||(!vessel&&!viewDenied));
  const allowed=(a:BriefingAction)=>available(a)&&!denies.some(d=>d.action===a);
  const all=BRIEFING_ACTIONS.every(allowed),some=BRIEFING_ACTIONS.some(allowed);
  const change=(actions:readonly BriefingAction[],value:boolean)=>{
    actions=actions.filter(a=>source[a]&&(a==="view"||!vessel));
    const next=denies.filter(d=>!actions.includes(d.action));
    if(!value)for(const action of actions)if(available(action))next.push({resource:BRIEFING_RESOURCE,action});
    onChange(next);
  };
  return <div data-testid="permission-row-crew-briefing"
    className="grid grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] items-center border-b border-gray-200 bg-gray-50/50 hover:bg-blue-50/30 transition-colors"
    style={{paddingLeft:depth>0?`min(${depth*24+16}px, 12vw)`:"8px"}}>
    <div className="flex min-w-0 items-center gap-1 py-2.5 pr-1 sm:gap-2 sm:pr-2">
      <span className="w-4 shrink-0 sm:w-[20px]"/>
      <span className="inline-flex min-w-0 items-center gap-1 break-words text-xs text-gray-800 font-medium sm:text-sm" data-testid="text-menu-name-crew-briefing">
        {BRIEFING_LABEL}{" "}
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" aria-label={`About ${BRIEFING_LABEL} permissions`} aria-describedby="crew-briefing-help"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-gray-500 outline-none hover:bg-sky-100 hover:text-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600">
              <Info aria-hidden="true" className="h-3.5 w-3.5"/>
            </button>
          </PopoverTrigger>
          <PopoverContent id="crew-briefing-help" role="tooltip" align="start"
            className="w-[min(22rem,85vw)] whitespace-normal break-words border-gray-300 bg-white px-3 py-2 text-[11px] font-normal leading-4 text-gray-700">
            {BRIEFING_HELP}
          </PopoverContent>
        </Popover>
      </span>
    </div>
    <div className="flex items-center justify-center py-2.5">
      <Checkbox aria-label={`Select all ${BRIEFING_LABEL} actions`} checked={ready&&(all?true:some?"indeterminate":false)}
        disabled={disabled||!ready||!BRIEFING_ACTIONS.some(available)}
        className="h-[18px] w-[18px] border-gray-300 data-[state=checked]:bg-[#52baf3] data-[state=checked]:border-[#52baf3] data-[state=indeterminate]:bg-[#52baf3] data-[state=indeterminate]:border-[#52baf3]"
        onCheckedChange={checked=>change(BRIEFING_ACTIONS,!!checked)}/>
    </div>
    {BRIEFING_ACTIONS.map(action=>
      <div key={action} className="flex items-center justify-center py-2.5">
        <Checkbox data-testid={`briefing-permission-${action}`} aria-label={`${BRIEFING_LABEL} ${action}`}
          checked={ready&&allowed(action)} disabled={disabled||!ready||!available(action)}
          className="h-[18px] w-[18px] border-gray-300 data-[state=checked]:bg-[#52baf3] data-[state=checked]:border-[#52baf3]"
          onCheckedChange={checked=>change([action],!!checked)}/>
      </div>
    )}
  </div>;
}
