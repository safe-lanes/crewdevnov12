import { RECRUITMENT_SECTIONS,SECTION_ACTIONS,TAB_NAMES,type SectionDenial,type SectionAction } from "@shared/recruitment-section-permissions";
type Props={
  denies:SectionDenial[];tabs:Record<string,{view:boolean;edit:boolean}>;disabled:boolean;
  onChange:(next:SectionDenial[])=>void;
};
const grid="grid grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] items-center border-b border-gray-200";
export function RecruitmentSectionPermissionEditor({denies,tabs,disabled,onChange}:Props){
  function inherit(section:string,action:SectionAction){
    return TAB_NAMES.map(tab=>({tab,allowed:!!tabs[tab]?.[action==="view"?"view":"edit"]}));
  }
  return <details className="bg-sky-50/30" data-testid="recruitment-section-permissions" open>
    <summary className="cursor-pointer px-9 py-2 text-sm font-medium">Recruitment Application <span className="ml-2 text-xs text-gray-500">Grouping only</span></summary>
    <details open>
      <summary className="cursor-pointer py-2 pl-14 text-sm font-medium">Part B — Company Processing <span className="ml-2 text-xs text-gray-500">Grouping only</span></summary>
      <p className="px-14 pb-2 text-xs text-gray-500">Inherit the candidate’s current tab. Create, Edit and Delete inherit tab Edit. Denials never grant access. Category and ownership restrictions still apply.</p>
      {RECRUITMENT_SECTIONS.map(section=><div key={section.key} className={grid}>
        <div className="min-w-0 py-2 pl-16 pr-2">
          <span className="text-xs font-medium">{section.label}</span>
          <button type="button" disabled={disabled||!denies.some(d=>d.resource===section.key)}
            className="mt-1 block text-left text-xs text-blue-700 underline disabled:text-gray-400 disabled:no-underline"
            onClick={()=>onChange(denies.filter(d=>d.resource!==section.key))}>Use inherited permissions</button>
        </div>
        <div aria-hidden className="mx-auto h-4 w-4 rounded bg-gray-200" title="Select All does not apply to a section" />
        {SECTION_ACTIONS.map(action=>{
          const inherited=inherit(section.key,action),same=inherited.every(t=>t.allowed===inherited[0].allowed);
          const denied=denies.some(d=>d.resource===section.key&&d.action===action);
          return <div key={action} className="min-w-0 px-1 py-2">
            <select aria-label={`${section.label} ${action}`} disabled={disabled} value={denied?"deny":"inherit"}
              className="w-full rounded border border-gray-300 bg-white px-0 py-1 text-[10px]"
              onChange={event=>onChange([...denies.filter(d=>!(d.resource===section.key&&d.action===action)),
                ...(event.target.value==="deny"?[{resource:section.key,action}]:[])])}>
              <option value="inherit">Inherited</option>
              <option value="deny">Denied</option>
            </select>
            {!denied&&same&&<span className="block text-center text-[10px]">{inherited[0].allowed?"Allowed":"Denied"}</span>}
            {!same&&<details className="mt-1 text-[10px]">
              <summary className="cursor-pointer text-blue-700">By tab</summary>
              {inherited.map(t=><div key={t.tab}>{t.tab}: {denied?"Denied":`Inherited: ${t.allowed?"Allowed":"Denied"}`}</div>)}
            </details>}
          </div>;
        })}
      </div>)}
    </details>
  </details>;
}
