import {afterEach,describe,it,expect,vi} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {effectivePersonalRights,PERSONAL_RESOURCE,PERSONAL_ACTIONS,PERSONAL_HELP} from "../../shared/crew-personal-permissions";
import {PersonalSectionPermissionEditor} from "../../client/src/modules/admin/PersonalSectionPermissionEditor";
import {crewPersonalAccessReport,personalReadPaths} from "../../scripts/crew-personal-access-report.mjs";
afterEach(cleanup);
const all={view:true,create:true,edit:true,delete:true};
describe("independent deny-only Part B",()=>{
  it("never grants a missing source action across all source and denial combinations",()=>{
    for(let source=0;source<16;source++)for(let denied=0;denied<16;denied++) {
      const rights=Object.fromEntries(PERSONAL_ACTIONS.map((a,i)=>[a,!!(source&(1<<i))])) as typeof all;
      const denies=PERSONAL_ACTIONS.filter((_,i)=>denied&(1<<i)).map(action=>({resource:PERSONAL_RESOURCE,action}));
      const effective=effectivePersonalRights(rights,denies);
      for(const action of PERSONAL_ACTIONS)expect(!effective[action]||rights[action]).toBe(true);
      if(denies.some(d=>d.action==="view"))expect(effective).toEqual({view:false,create:false,edit:false,delete:false});
    }
  });
  it("renders the compact independent row and changes only the selected B action",()=>{
    const onChange=vi.fn();
    render(<PersonalSectionPermissionEditor source={all} denies={[]} ready disabled={false} vessel={false} onChange={onChange}/>);
    expect(screen.getByTestId("text-menu-name-personal-section").textContent).toContain("B — Personal details");
    fireEvent.click(screen.getByRole("checkbox",{name:"B — Personal details view"}));
    expect(onChange).toHaveBeenCalledWith([{resource:PERSONAL_RESOURCE,action:"view"}]);
    expect(screen.getByRole("button",{name:"About B — Personal details permissions"})).toBeTruthy();
    expect(PERSONAL_HELP.toLowerCase()).toContain("identity and crewing fields");
  });
  it("greys unavailable source rights and explains why without an allow option",()=>{
    render(<PersonalSectionPermissionEditor source={{...all,edit:false}} denies={[]} ready disabled={false} vessel={false} onChange={vi.fn()}/>);
    const edit=screen.getByRole("checkbox",{name:"B — Personal details edit"});
    expect(edit).toBeDisabled();
    expect(edit.parentElement?.title).toContain("Crew Database edit is not granted");
    expect(screen.getByRole("checkbox",{name:"B — Personal details create"})).toBeEnabled();
  });
  it("reports AUTH-only private gaps separately from already protected profile and dashboard reads",()=>{
    const report=crewPersonalAccessReport([
      {ruid:"with",assigned_role:"With source",is_active:true},
      {ruid:"without",assigned_role:"Without source",is_active:true},
    ],[{role_id:"with",resource:"Crew Database",grant_rows:1,view:true}],[{role:"Without source",user_type:"Office"}]);
    expect(report.paths[0].rolesCurrentlyWithoutSourceView.map((r:any)=>r.role)).toEqual(["Without source"]);
    expect(personalReadPaths).toHaveLength(6);
    const guarded=report.paths.filter((p:any)=>p.source==="Crew Database View already enforced");
    expect(guarded).toHaveLength(2);
    expect(guarded.every((p:any)=>p.rolesCurrentlyWithoutSourceView.length===0)).toBe(true);
  });
});
