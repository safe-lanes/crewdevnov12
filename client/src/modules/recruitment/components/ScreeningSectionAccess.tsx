import { Children,cloneElement,isValidElement,type ReactNode,type ReactElement } from "react";
import { RECRUITMENT_SECTIONS,type SectionRights,type SectionAction } from "@shared/recruitment-section-permissions";

function text(children:ReactNode):string {
  return Children.toArray(children).map(c=>typeof c==="string"?c:isValidElement(c)?text((c as ReactElement<any>).props.children):"").join(" ");
}
function deleteIcon(children:ReactNode):boolean {
  return Children.toArray(children).some(c=>isValidElement(c)&&(
    ["Trash","Trash2"].includes((c.type as any)?.displayName)||deleteIcon((c as ReactElement<any>).props.children)));
}
/** Presentation only. Every operation is independently authorized on the server. */
export function sectionActionControls(children:ReactNode,rights:SectionRights,newEntry=false,partA=false):ReactNode {
  const mapped=Children.map(children,child=>{
    if(!isValidElement(child))return child;
    const node=child as ReactElement<any>,p=node.props,isNew=newEntry||p["data-screening-new"]===true;
    let action:SectionAction|undefined=p["data-section-action"];
    const id=String(p["data-testid"]??"");
    if(partA&&id.startsWith("button-attach-"))action="view";
    const button=node.type==="button"||(node.type as any)?.displayName==="Button";
    const label=`${id} ${p.title??""} ${p["aria-label"]??""} ${button?text(p.children):""}`.toLowerCase();
    if(!action&&p.onClick){
      action=/cancel|view|download|history|attachments/.test(label)?"view":
        /remove|delete/.test(label)||deleteIcon(p.children)?(isNew?"create":"delete"):
        /edit/.test(label)?"edit":/add|new|save-comment/.test(label)||/comment$/.test(id)?"create":"edit";
    }
    if(!action&&(p.onChange||p.onValueChange))action=isNew?"create":"edit";
    const blocked=action&&!rights[action];
    return cloneElement(node,{
      ...(blocked?{disabled:true,"aria-disabled":true,...Object.fromEntries(
        ["onClick","onChange","onValueChange","onBlur"].filter(k=>typeof p[k]==="function").map(k=>[k,(event?:any)=>{
          event?.preventDefault?.();event?.stopPropagation?.();
        }]))}:{}),
      ...(p.children!==undefined?{children:sectionActionControls(p.children,rights,isNew,partA)}:{}),
    });
  });
  // Radix asChild/Slot requires an element, not a one-element array.
  return Array.isArray(children)?mapped:mapped?.[0]??children;
}
export function ScreeningSectionAccess({section,rights,ready,error,retry,children}:{
  section:number;rights?:SectionRights;ready:boolean;error?:string;retry:()=>void;children:ReactNode;
}){
  const label=RECRUITMENT_SECTIONS[section-1].label;
  if(!rights)return <p role="status">{label}: Checking access…</p>;
  if(!rights.view)return <section className="rounded border p-4"><h3 className="font-medium">{label}</h3><p className="text-sm text-gray-500">You do not have permission to view this section.</p></section>;
  if(error)return <p role="alert">{label}: This section could not be loaded. <button onClick={retry} className="underline">Retry</button></p>;
  if(!ready)return <p role="status">{label}: Loading…</p>;
  return <section data-testid={`screening-access-b${section}`}>
    {!rights.create&&!rights.edit&&!rights.delete&&<p className="text-sm text-gray-500">Read only</p>}
    {sectionActionControls(children,rights)}
  </section>;
}
