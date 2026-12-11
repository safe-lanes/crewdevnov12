import React,{useState} from "react";
import {afterEach,it,expect,vi} from "vitest";
import {render,screen,fireEvent,cleanup,within} from "@testing-library/react";
import {Trash2} from "lucide-react";
import {RecruitmentSectionPermissionEditor} from "../../client/src/modules/admin/RecruitmentSectionPermissionEditor";
import {ScreeningSectionAccess} from "../../client/src/modules/recruitment/components/ScreeningSectionAccess";
import {TAB_NAMES,type SectionDenial} from "../../shared/recruitment-section-permissions";
import {Tooltip,TooltipProvider,TooltipTrigger,TooltipContent} from "../../client/src/components/ui/tooltip";
afterEach(cleanup);
function Grid({different=false,noEdit=false,noCreateDelete=false,missing=false,disabled=false,initial=[],capture=()=>{},collapsed=false}:{
  different?:boolean;noEdit?:boolean;noCreateDelete?:boolean;missing?:boolean;disabled?:boolean;initial?:SectionDenial[];
  capture?:(next:SectionDenial[])=>void;collapsed?:boolean;
}){
  const[denies,onChange]=useState<SectionDenial[]>(initial);
  const[expanded,setExpanded]=useState<Set<string>>(()=>collapsed?new Set():new Set(["recruitment:application","recruitment:partB","recruitment:partC"]));
  const toggle=(k:string)=>setExpanded(prev=>{const n=new Set(prev);if(n.has(k))n.delete(k);else n.add(k);return n;});
  return <RecruitmentSectionPermissionEditor denies={denies} disabled={disabled} onChange={next=>{capture(next);onChange(next);}}
    expandedGroups={collapsed?undefined:expanded} onToggleGroup={collapsed?undefined:toggle}
    tabs={Object.fromEntries(TAB_NAMES.map((t,i)=>[t,{view:!missing,create:!missing&&!noCreateDelete&&(!different||i!==3),
      edit:!missing&&!noEdit&&(!different||i!==3),delete:!missing&&!noCreateDelete&&(!different||i!==3)}]))}/>;
}
it("starts collapsed by default and shows restriction markers on Application, Part B and Part C headings",()=>{
  render(<Grid collapsed initial={[{resource:"recruitment.part_b.b3",action:"view"},{resource:"recruitment.part_c.c2",action:"edit"}]}/>);
  expect(screen.queryByTestId("section-permission-row-recruitment.part_a")).toBeNull();
  expect(screen.getByTestId("recruitment-section-restriction-marker")).toHaveTextContent("2 sections restricted");
  fireEvent.click(screen.getByRole("button",{name:/Application sections/i}));
  expect(screen.getByTestId("recruitment-part-b-restriction-marker")).toHaveTextContent("1 section restricted");
  expect(screen.getByTestId("recruitment-part-c-restriction-marker")).toHaveTextContent("1 section restricted");
  expect(screen.queryByTestId("section-permission-row-recruitment.part_b.b3")).toBeNull();
});
it("enables Part A View and records the same deny-only override as other actions",async()=>{
  const capture=vi.fn();render(<Grid capture={capture}/>);
  const view=screen.getByRole("checkbox",{name:"Part A — Seafarer’s Particulars view"});
  expect(view.hasAttribute("disabled")).toBe(false);expect(view.className).not.toContain("grayscale");
  fireEvent.click(view);expect(capture).toHaveBeenLastCalledWith([{resource:"recruitment.part_a",action:"view"}]);
  for(const action of ["create","edit","delete"]){
    expect(screen.getByRole("checkbox",{name:`Part A — Seafarer’s Particulars ${action}`}).hasAttribute("disabled")).toBe(false);
  }
  expect(screen.queryByRole("group",{name:"Part A — Seafarer’s Particulars view unavailable"})).toBeNull();
});
it("restores only the deliberately selected Part A cell, without a bulk denial-clearing shortcut",()=>{
  const view:SectionDenial={resource:"recruitment.part_a",action:"view"},capture=vi.fn();
  render(<Grid initial={[view,{resource:"recruitment.part_a",action:"edit"}]} capture={capture}/>);
  expect(screen.queryByText("Denied")).toBeNull();
  const info=screen.getByRole("button",{name:"About Part A — Seafarer’s Particulars permissions"});
  fireEvent.click(info);
  expect(screen.getByRole("tooltip")).toHaveTextContent("Denied actions: View and Edit.");
  fireEvent.click(screen.getByRole("checkbox",{name:"Part A — Seafarer’s Particulars view"}));
  expect(capture).toHaveBeenLastCalledWith([{resource:"recruitment.part_a",action:"edit"}]);
  expect(screen.queryByRole("button",{name:"Use inherited permissions"})).toBeNull();
  expect(screen.getByRole("checkbox",{name:"Part A — Seafarer’s Particulars view"}).getAttribute("data-state")).toBe("checked");
});
it("shows 48 inherited checkboxes including Part A, Part B and Part C",()=>{
  render(<Grid/>);expect(screen.getAllByRole("checkbox")).toHaveLength(48);
  const rows=screen.getAllByTestId(/^section-permission-row-/);
  expect(rows[0].getAttribute("data-testid")).toBe("section-permission-row-recruitment.part_a");
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByText("Grouping only")).toBeNull();
  expect(screen.queryByText("Allowed")).toBeNull();
  expect(screen.queryByRole("button",{name:"Use inherited permissions"})).toBeNull();
  expect(screen.queryByRole("button",{name:/by tab$/})).toBeNull();
  const view=screen.getByRole("checkbox",{name:"B3 — Security Checks view"});
  view.focus();expect(document.activeElement).toBe(view);expect(view.getAttribute("data-state")).toBe("checked");
  fireEvent.click(view);expect(view.getAttribute("data-state")).toBe("unchecked");
  expect(screen.queryByText("Denied")).toBeNull();
  expect(screen.getByRole("button",{name:"About B3 — Security Checks permissions"})).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Use inherited permissions"})).toBeNull();
  fireEvent.click(view);
  expect(view.getAttribute("data-state")).toBe("checked");
  expect(screen.queryByRole("button",{name:"About B3 — Security Checks permissions"})).toBeNull();
  expect(screen.queryByRole("button",{name:"Use inherited permissions"})).toBeNull();
});
it("puts inherited differences in one keyboard/tap accessible row hint",async()=>{
  render(<Grid different/>);
  const rows=screen.getAllByTestId(/^section-permission-row-/);
  expect(rows.filter(row=>within(row).queryByRole("button",{name:/^About .* permissions$/}))).toHaveLength(12);
  const info=screen.getByRole("button",{name:"About B1 — Initial Screening permissions"});
  expect(screen.getByTestId("section-permission-row-recruitment.part_b.b1").firstElementChild?.contains(info)).toBe(true);
  fireEvent.keyDown(info,{key:"Enter"});
  const hint=await screen.findByRole("tooltip");
  expect(hint.textContent).toContain("Create: In Progress: Inherited: Allowed");
  expect(hint.textContent).toContain("Rejected: Inherited: Denied");
  expect(screen.queryByRole("button",{name:/by tab$/})).toBeNull();
});
it("greys unavailable actions without per-cell tooltips or creating an override",()=>{
  const capture=vi.fn();render(<Grid missing capture={capture}/>);
  for(const box of screen.getAllByRole("checkbox")){
    expect(box.hasAttribute("disabled")).toBe(true);expect(box.getAttribute("data-state")).toBe("unchecked");
  }
  expect(screen.queryByRole("group",{name:/unavailable$/})).toBeNull();
  expect(screen.queryByRole("button",{name:/About B3 — Security Checks permissions/})).toBeNull();
  expect(capture).not.toHaveBeenCalled();expect(screen.queryByText("Denied")).toBeNull();
});
it("greys Create/Delete when those tab rights are absent even with View and Edit",()=>{
  render(<Grid noCreateDelete/>);
  expect(screen.getAllByRole("checkbox").filter(el=>el.getAttribute("data-state")==="checked")).toHaveLength(24);
  expect(screen.getByRole("checkbox",{name:"B3 — Security Checks view"}).hasAttribute("disabled")).toBe(false);
  for(const action of ["create","delete"])
    expect(screen.getByRole("checkbox",{name:`B3 — Security Checks ${action}`}).hasAttribute("disabled")).toBe(true);
});
it("shows Create/Delete independently of Edit without creating any stored allow",()=>{
  const capture=vi.fn();render(<Grid noEdit capture={capture}/>);
  for(const action of ["create","delete"])
    expect(screen.getByRole("checkbox",{name:`B3 — Security Checks ${action}`}).getAttribute("data-state")).toBe("checked");
  expect(screen.getByRole("checkbox",{name:"B3 — Security Checks edit"}).hasAttribute("disabled")).toBe(true);
  expect(capture).not.toHaveBeenCalled();
});
it("unticking emits the identical deny-only object and ticking removes only that decision",()=>{
  const capture=vi.fn(),existing:SectionDenial[]=[{resource:"recruitment.part_b.b2",action:"edit"}];
  render(<Grid initial={existing} capture={capture}/>);
  const view=screen.getByRole("checkbox",{name:"B3 — Security Checks view"});
  fireEvent.click(view);
  expect(capture).toHaveBeenLastCalledWith([...existing,{resource:"recruitment.part_b.b3",action:"view"}]);
  fireEvent.click(view);expect(capture).toHaveBeenLastCalledWith(existing);
});
it("retains an existing denial when the base right is absent, with no bulk restoration shortcut",()=>{
  const capture=vi.fn();render(<Grid missing initial={[{resource:"recruitment.part_b.b3",action:"view"}]} capture={capture}/>);
  expect(screen.getByRole("checkbox",{name:"B3 — Security Checks view"}).hasAttribute("disabled")).toBe(true);
  expect(screen.queryByText("Denied")).toBeNull();
  const info=screen.getByRole("button",{name:"About B3 — Security Checks permissions"});
  fireEvent.click(info);
  expect(screen.getByRole("tooltip")).toHaveTextContent("Denied action: View.");
  expect(capture).not.toHaveBeenCalled();
  expect(screen.queryByRole("button",{name:"Use inherited permissions"})).toBeNull();
  expect(capture).not.toHaveBeenCalled();
});
it("does not allow denied or inherited decisions to change when the parent disables editing",()=>{
  const capture=vi.fn();render(<Grid disabled initial={[{resource:"recruitment.part_b.b3",action:"view"}]} capture={capture}/>);
  fireEvent.click(screen.getByRole("checkbox",{name:"B3 — Security Checks view"}));
  expect(screen.queryByRole("button",{name:"Use inherited permissions"})).toBeNull();
  expect(capture).not.toHaveBeenCalled();
});
it("moves explanation into the Part B information button and uses accessible collapsible groups",async()=>{
  const capture=vi.fn();render(<Grid capture={capture}/>);
  const info=screen.getByRole("button",{name:"About Part B section permissions"});
  expect(screen.queryByText(/These sections follow/)).toBeNull();fireEvent.click(info);
  const help=(await screen.findByRole("tooltip")).textContent;
  expect(help).toContain("These sections follow this role’s Recruitment rights above. Untick to remove a right for one section only.");
  expect(help).not.toContain("follow the Recruitment Edit right");
  const group=screen.getByRole("button",{name:"Part B — Company Processing"});
  expect(group.getAttribute("aria-expanded")).toBe("true");fireEvent.click(group);
  expect(group.getAttribute("aria-expanded")).toBe("false");
  expect(screen.getAllByRole("checkbox")).toHaveLength(16);fireEvent.click(group);
  expect(screen.getAllByRole("checkbox")).toHaveLength(48);expect(capture).not.toHaveBeenCalled();
});
it("moves the Part C inline explanation into its heading info button",async()=>{
  render(<Grid/>);
  const explanation="C1 list management is separate from decision authority. C2 and C3 permissions apply only to their own sections.";
  expect(screen.queryByText(explanation)).toBeNull();
  const info=screen.getByRole("button",{name:"About Part C section permissions"});
  fireEvent.click(info);
  expect(await screen.findByRole("tooltip")).toHaveTextContent(explanation);
  const partCRows=screen.getByTestId("section-permission-row-recruitment.part_c.c1").parentElement;
  expect(partCRows?.firstElementChild).toBe(screen.getByTestId("section-permission-row-recruitment.part_c.c1"));
});
it("hides forbidden contents, and preserves view actions while mutating controls are read-only",()=>{
  const{rerender}=render(<ScreeningSectionAccess section={1} rights={{view:false,create:true,edit:true,delete:true}} ready retry={()=>{}}>
    <p>Restricted contents</p></ScreeningSectionAccess>);
  expect(screen.queryByText("Restricted contents")).toBeNull();
  rerender(<ScreeningSectionAccess section={1} rights={{view:true,create:false,edit:false,delete:false}} ready retry={()=>{}}>
    <input aria-label="Answer" onChange={()=>{}}/><button onClick={()=>{}} data-testid="button-history">History</button>
    <button onClick={()=>{}}><Trash2/></button><button onClick={()=>{}} data-testid="button-new-comment">Add</button>
  </ScreeningSectionAccess>);
  expect(screen.getByLabelText("Answer").hasAttribute("disabled")).toBe(true);
  expect(screen.getAllByRole("button")[1].hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("button",{name:"History"}).hasAttribute("disabled")).toBe(false);
  expect(screen.getByTestId("button-new-comment").hasAttribute("disabled")).toBe(true);
});
it("permits typing in a new child with Create but not changing an existing child without Edit",()=>{
  render(<ScreeningSectionAccess section={2} rights={{view:true,create:true,edit:false,delete:false}} ready retry={()=>{}}>
    <div data-screening-new={true}><input aria-label="New" onChange={()=>{}}/></div>
    <input aria-label="Existing" onChange={()=>{}}/>
  </ScreeningSectionAccess>);
  expect(screen.getByLabelText("New").hasAttribute("disabled")).toBe(false);
  expect(screen.getByLabelText("Existing").hasAttribute("disabled")).toBe(true);
});
it("preserves a single child for real Radix asChild triggers",()=>{
  render(<ScreeningSectionAccess section={1} rights={{view:true,create:true,edit:true,delete:true}} ready retry={()=>{}}>
    <TooltipProvider><Tooltip><TooltipTrigger asChild><button>Guidance</button></TooltipTrigger><TooltipContent>Help</TooltipContent></Tooltip></TooltipProvider>
  </ScreeningSectionAccess>);
  expect(screen.getByRole("button",{name:"Guidance"})).toBeTruthy();
});
