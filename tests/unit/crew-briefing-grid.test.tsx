import {afterEach,describe,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {BriefingSectionPermissionEditor} from "../../client/src/modules/admin/BriefingSectionPermissionEditor";
import {BRIEFING_HELP,BRIEFING_RESOURCE} from "../../shared/crew-briefing-permissions";
afterEach(cleanup);
describe("G deny-only grid",()=>{
  it("ticks inherited rights and unticking stores a denial without changing its parent",()=>{
    const source={view:true,create:true,edit:true,delete:true},onChange=vi.fn();
    render(<BriefingSectionPermissionEditor source={source} denies={[]} disabled={false} ready vessel={false} onChange={onChange}/>);
    expect(screen.getByTestId("briefing-permission-view")).toHaveAttribute("aria-checked","true");
    fireEvent.click(screen.getByTestId("briefing-permission-view"));
    expect(onChange).toHaveBeenCalledWith([{resource:BRIEFING_RESOURCE,action:"view"}]);
    expect(source).toEqual({view:true,create:true,edit:true,delete:true});
    expect(screen.getAllByText("Inherited — allowed")).toHaveLength(4);
    expect(screen.getByRole("tooltip",{hidden:true})).toHaveTextContent(BRIEFING_HELP);
    expect(screen.getAllByRole("button",{name:/About G/})).toHaveLength(1);
  });
  it("shows Denied and explains controls blocked by G View",()=>{
    render(<BriefingSectionPermissionEditor source={{view:true,create:true,edit:true,delete:true}}
      denies={[{resource:BRIEFING_RESOURCE,action:"view"}]} disabled={false} ready vessel={false} onChange={vi.fn()}/>);
    expect(screen.getByText("Denied")).toBeVisible();
    expect(screen.getByTestId("briefing-permission-create")).toBeDisabled();
    expect(screen.getAllByText("Source: Crew Database; G View is denied.")).toHaveLength(3);
  });
  it("never grants an unavailable source and retains the vessel mutation prohibition",()=>{
    render(<BriefingSectionPermissionEditor source={{view:true,create:true,edit:true,delete:false}}
      denies={[]} disabled={false} ready vessel onChange={vi.fn()}/>);
    for(const action of ["create","edit","delete"])expect(screen.getByTestId(`briefing-permission-${action}`)).toBeDisabled();
    expect(screen.getByTestId("briefing-permission-view")).not.toBeDisabled();
  });
});
