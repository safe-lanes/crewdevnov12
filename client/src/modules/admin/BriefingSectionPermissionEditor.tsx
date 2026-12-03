import {useState} from "react";
import {Info} from "lucide-react";
import {Checkbox} from "@/components/ui/checkbox";
import {BRIEFING_ACTIONS,BRIEFING_HELP,BRIEFING_LABEL,BRIEFING_RESOURCE,
  type BriefingAction,type BriefingDenial,type BriefingRights} from "@shared/crew-briefing-permissions";

export function BriefingSectionPermissionEditor({source,denies,disabled,ready,vessel,onChange}:{
  source:BriefingRights;denies:BriefingDenial[];disabled:boolean;ready:boolean;vessel:boolean;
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
    className="grid grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] items-center border-b border-gray-200 bg-gray-50/50 pl-12">
    <div className="flex min-w-0 items-center gap-2 py-2.5 pr-2">
      <span data-testid="text-menu-name-crew-briefing">{BRIEFING_LABEL}</span>
      <span className="group/g-info relative inline-flex">
        <button type="button" aria-label={`About ${BRIEFING_LABEL} permissions`} aria-describedby="crew-briefing-help"
          aria-expanded={open} onClick={()=>setOpen(!open)} onKeyDown={e=>{if(e.key==="Escape")setOpen(false);}}
          className="rounded-full p-1 text-gray-500 focus-visible:ring-2">
          <Info aria-hidden="true" className="h-3.5 w-3.5"/>
        </button>
        <span id="crew-briefing-help" role="tooltip"
          className={`absolute left-0 top-full z-30 w-80 rounded border bg-white p-3 text-xs shadow-lg ${open?"block":"hidden group-hover/g-info:block group-focus-within/g-info:block"}`}>
          {BRIEFING_HELP}
        </span>
      </span>
    </div>
    <div className="flex justify-center">
      <Checkbox aria-label={`Select all ${BRIEFING_LABEL} actions`} checked={ready&&(all?true:some?"indeterminate":false)}
        disabled={disabled||!ready||!BRIEFING_ACTIONS.some(available)}
        onCheckedChange={checked=>change(BRIEFING_ACTIONS,!!checked)}/>
    </div>
    {BRIEFING_ACTIONS.map(action=>{
      const denied=denies.some(d=>d.action===action);
      const status=!ready?"Loading permissions":denied?"Denied":available(action)?"Inherited — allowed":"Inherited — unavailable";
      const reason=vessel&&action!=="view"?"Crew Database mutations are not available to vessel users.":viewDenied&&action!=="view"?"Source: Crew Database; G View is denied.":"Source: Crew Database.";
      return <div key={action} className="flex flex-col items-center gap-1 px-1 py-2 text-center" title={`${status}. ${reason}`}>
        <Checkbox data-testid={`briefing-permission-${action}`} aria-label={`${BRIEFING_LABEL} ${action}`}
          checked={ready&&allowed(action)} disabled={disabled||!ready||!available(action)}
          onCheckedChange={checked=>change([action],!!checked)}/>
        <span className="text-[10px] text-gray-600">{status}<span className="block">{reason}</span></span>
      </div>;
    })}
  </div>;
}
