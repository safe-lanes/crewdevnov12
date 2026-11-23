import React,{useState} from "react";
import {afterEach,it,expect} from "vitest";
import {render,screen,fireEvent,cleanup} from "@testing-library/react";
import {Trash2} from "lucide-react";
import {RecruitmentSectionPermissionEditor} from "../../client/src/modules/admin/RecruitmentSectionPermissionEditor";
import {ScreeningSectionAccess} from "../../client/src/modules/recruitment/components/ScreeningSectionAccess";
import {TAB_NAMES,type SectionDenial} from "../../shared/recruitment-section-permissions";
import {Tooltip,TooltipProvider,TooltipTrigger,TooltipContent} from "../../client/src/components/ui/tooltip";
afterEach(cleanup);
function Grid({different=false}:{different?:boolean}){
  const[denies,onChange]=useState<SectionDenial[]>([]);
  return <RecruitmentSectionPermissionEditor denies={denies} disabled={false} onChange={onChange}
    tabs={Object.fromEntries(TAB_NAMES.map((t,i)=>[t,{view:true,edit:!different||i!==3}]))}/>;
}
it("shows eight sections and one inherited value per action when all four tabs agree",()=>{
  render(<Grid/>);expect(screen.getAllByRole("combobox")).toHaveLength(32);
  expect(screen.queryByText("By tab")).toBeNull();
  const view=screen.getByLabelText("B3 — Security Checks view") as HTMLSelectElement;
  view.focus();expect(document.activeElement).toBe(view);expect(view.value).toBe("inherit");
  fireEvent.change(view,{target:{value:"deny"}});expect(view.value).toBe("deny");
  const clear=screen.getAllByRole("button",{name:"Use inherited permissions"})[2];
  expect(clear.hasAttribute("disabled")).toBe(false);fireEvent.click(clear);expect(view.value).toBe("inherit");
});
it("offers an accessible per-tab breakdown only for actions whose inheritance differs",()=>{
  render(<Grid different/>);expect(screen.getAllByText("By tab")).toHaveLength(24);
  expect(screen.getAllByText("Rejected: Inherited: Denied")).toHaveLength(24);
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
