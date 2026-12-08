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
    expect(screen.queryByText("Inherited — allowed")).toBeNull();
    expect(screen.queryByText("Source: Crew Database.")).toBeNull();
    expect(screen.getAllByRole("button",{name:/About G/})).toHaveLength(1);
    fireEvent.click(screen.getByRole("button",{name:/About G/}));
    expect(screen.getByRole("tooltip")).toHaveTextContent(BRIEFING_HELP);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Also shown in operational Company Forms (Recruitment, Vessel, Rotation). Controlled by those screens' rows.");
    expect(screen.getByTestId("permission-row-crew-briefing").contains(screen.getByRole("tooltip"))).toBe(false);
    expect(screen.getByTestId("briefing-permission-view")).toHaveClass("h-[18px]","data-[state=checked]:bg-[#52baf3]");
  });
  it("keeps denial and G View blocking in the controls without inline explanations",()=>{
    render(<BriefingSectionPermissionEditor source={{view:true,create:true,edit:true,delete:true}}
      denies={[{resource:BRIEFING_RESOURCE,action:"view"}]} disabled={false} ready vessel={false} onChange={vi.fn()}/>);
    expect(screen.getByTestId("briefing-permission-view")).toHaveAttribute("aria-checked","false");
    expect(screen.getByTestId("briefing-permission-create")).toBeDisabled();
    expect(screen.queryByText("Denied")).toBeNull();
    expect(screen.queryByText("Source: Crew Database; G View is denied.")).toBeNull();
  });
  it("never grants an unavailable source and retains the vessel mutation prohibition",()=>{
    render(<BriefingSectionPermissionEditor source={{view:true,create:true,edit:true,delete:false}}
      denies={[]} disabled={false} ready vessel onChange={vi.fn()}/>);
    for(const action of ["create","edit","delete"])expect(screen.getByTestId(`briefing-permission-${action}`)).toBeDisabled();
    expect(screen.getByTestId("briefing-permission-view")).not.toBeDisabled();
  });
});
