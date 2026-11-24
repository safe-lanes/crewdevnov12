import React,{useState} from "react";
import {afterEach,it,expect,vi} from "vitest";
import {render,screen,fireEvent,cleanup,act} from "@testing-library/react";
import {Trash2} from "lucide-react";
import {RecruitmentSectionPermissionEditor} from "../../client/src/modules/admin/RecruitmentSectionPermissionEditor";
import {ScreeningSectionAccess} from "../../client/src/modules/recruitment/components/ScreeningSectionAccess";
import {TAB_NAMES,type SectionDenial} from "../../shared/recruitment-section-permissions";
import {Tooltip,TooltipProvider,TooltipTrigger,TooltipContent} from "../../client/src/components/ui/tooltip";
afterEach(cleanup);
function Grid({different=false,noEdit=false,noCreateDelete=false,missing=false,disabled=false,initial=[],capture=()=>{}}:{
  different?:boolean;noEdit?:boolean;noCreateDelete?:boolean;missing?:boolean;disabled?:boolean;initial?:SectionDenial[];
  capture?:(next:SectionDenial[])=>void;
}){
  const[denies,onChange]=useState<SectionDenial[]>(initial);
  return <RecruitmentSectionPermissionEditor denies={denies} disabled={disabled} onChange={next=>{capture(next);onChange(next);}}
    tabs={Object.fromEntries(TAB_NAMES.map((t,i)=>[t,{view:!missing,create:!missing&&!noCreateDelete&&(!different||i!==3),
      edit:!missing&&!noEdit&&(!different||i!==3),delete:!missing&&!noCreateDelete&&(!different||i!==3)}]))}/>;
}
it("makes only Part A View read-only and explains the limit by keyboard or tap",async()=>{
  const capture=vi.fn();render(<Grid capture={capture}/>);
  const view=screen.getByRole("checkbox",{name:"Part A — Seafarer’s Particulars view"});
  expect(view.hasAttribute("disabled")).toBe(true);expect(view.className).toContain("grayscale");
  fireEvent.click(view);expect(capture).not.toHaveBeenCalled();
  for(const action of ["create","edit","delete"]){
    expect(screen.getByRole("checkbox",{name:`Part A — Seafarer’s Particulars ${action}`}).hasAttribute("disabled")).toBe(false);
  }
  const hint=screen.getByRole("group",{name:"Part A — Seafarer’s Particulars view unavailable"});
  act(()=>hint.focus());expect(document.activeElement).toBe(hint);
  fireEvent.keyDown(hint,{key:"Enter"});
  expect((await screen.findByRole("tooltip")).textContent).toContain("Viewing Part A follows this role’s Recruitment rights above. A Part A-only view restriction will be added in a later update.");
});
it("preserves a legacy Part A View denial when restoring editable actions",()=>{
  const view:SectionDenial={resource:"recruitment.part_a",action:"view"},capture=vi.fn();
  render(<Grid initial={[view,{resource:"recruitment.part_a",action:"edit"}]} capture={capture}/>);
  expect(screen.getByText("Not enforced for reads")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Use inherited permissions"}));
  expect(capture).toHaveBeenLastCalledWith([view]);
  expect(screen.queryByRole("button",{name:"Use inherited permissions"})).toBeNull();
  expect(screen.getByRole("checkbox",{name:"Part A — Seafarer’s Particulars view"}).getAttribute("data-state")).toBe("unchecked");
});
it("shows 36 inherited checkboxes including one Part A row above Part B",()=>{
  render(<Grid/>);expect(screen.getAllByRole("checkbox")).toHaveLength(36);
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
  expect(screen.getAllByText("Denied")).toHaveLength(1);
  const clear=screen.getByRole("button",{name:"Use inherited permissions"});
  expect(clear.hasAttribute("disabled")).toBe(false);fireEvent.click(clear);
  expect(view.getAttribute("data-state")).toBe("checked");
  expect(screen.queryByRole("button",{name:"Use inherited permissions"})).toBeNull();
});
it("offers a keyboard/tap accessible per-tab hint only where inheritance differs",async()=>{
  render(<Grid different/>);expect(screen.getAllByRole("button",{name:/by tab$/})).toHaveLength(27);
  fireEvent.keyDown(screen.getByRole("button",{name:"B1 — Initial Screening create by tab"}),{key:"Enter"});
  expect((await screen.findByRole("tooltip")).textContent).toContain("Rejected: Inherited: Denied");
});
it("greys unavailable actions and explains them without creating an override",async()=>{
  const capture=vi.fn();render(<Grid missing capture={capture}/>);
  for(const box of screen.getAllByRole("checkbox")){
    expect(box.hasAttribute("disabled")).toBe(true);expect(box.getAttribute("data-state")).toBe("unchecked");
  }
  const hint=screen.getByRole("group",{name:"B3 — Security Checks view unavailable"});
  act(()=>hint.focus());expect(document.activeElement).toBe(hint);fireEvent.click(hint);
  expect((await screen.findByRole("tooltip")).textContent).toContain("This role does not have this right on Recruitment.");
  expect(capture).not.toHaveBeenCalled();expect(screen.queryByText("Denied")).toBeNull();
});
it("greys Create/Delete when those tab rights are absent even with View and Edit",()=>{
  render(<Grid noCreateDelete/>);
  expect(screen.getAllByRole("checkbox").filter(el=>el.getAttribute("data-state")==="checked")).toHaveLength(18);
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
it("retains an existing denial when the base right is absent and offers explicit row restoration",()=>{
  const capture=vi.fn();render(<Grid missing initial={[{resource:"recruitment.part_b.b3",action:"view"}]} capture={capture}/>);
  expect(screen.getByRole("checkbox",{name:"B3 — Security Checks view"}).hasAttribute("disabled")).toBe(true);
  expect(screen.getByText("Denied")).toBeTruthy();expect(capture).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Use inherited permissions"}));
  expect(capture).toHaveBeenLastCalledWith([]);
});
it("does not allow denied or inherited decisions to change when the parent disables editing",()=>{
  const capture=vi.fn();render(<Grid disabled initial={[{resource:"recruitment.part_b.b3",action:"view"}]} capture={capture}/>);
  fireEvent.click(screen.getByRole("checkbox",{name:"B3 — Security Checks view"}));
  const restore=screen.getByRole("button",{name:"Use inherited permissions"});
  expect(restore.hasAttribute("disabled")).toBe(true);fireEvent.click(restore);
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
  expect(screen.getAllByRole("checkbox")).toHaveLength(4);fireEvent.click(group);
  expect(screen.getAllByRole("checkbox")).toHaveLength(36);expect(capture).not.toHaveBeenCalled();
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
