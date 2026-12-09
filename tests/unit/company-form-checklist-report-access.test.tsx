import React from "react";
import { describe,it,expect,vi } from "vitest";
import { render,screen,cleanup } from "@testing-library/react";
const grants=vi.hoisted(()=>({reports:false,view:true}));
vi.mock("@/contexts/PermissionsContext",()=>({usePermissions:()=>({
  canView:(menuName:string)=>menuName==="Reports" && grants.reports,canCompanyFormAction:()=>grants.view,isLoading:false,permissions:[{menuName:"Crew Database"}],
})}));
vi.mock("wouter",()=>({Redirect:()=>null}));
import { ProtectedRoute } from "../../client/src/components/ProtectedRoute";
describe("Company Forms report entry",()=>{
  it("refuses Reports when only Company Forms View is granted",()=>{
    grants.reports=false;grants.view=true;
    render(<ProtectedRoute menuName="Reports"><span>Scoped forms report</span></ProtectedRoute>);
    expect(screen.queryByText("Scoped forms report")).toBeNull();
    expect(screen.getByTestId("no-access-page")).toBeTruthy();cleanup();
  });
  it("admits Reports when Reports access is granted even without Company Forms View",()=>{
    grants.reports=true;grants.view=false;
    render(<ProtectedRoute menuName="Reports"><span>Scoped forms report</span></ProtectedRoute>);
    expect(screen.getByText("Scoped forms report")).toBeTruthy();cleanup();
  });
  it("does not admit unrelated modules through Company Forms View",()=>{
    grants.reports=false;grants.view=true;
    render(<ProtectedRoute menuName="Admin"><span>Unrelated module</span></ProtectedRoute>);
    expect(screen.queryByText("Unrelated module")).toBeNull();
    expect(screen.getByTestId("no-access-page")).toBeTruthy();cleanup();
  });
  it("refuses the report when neither grant exists",()=>{
    grants.reports=false;grants.view=false;
    render(<ProtectedRoute menuName="Reports"><span>Scoped forms report</span></ProtectedRoute>);
    expect(screen.queryByText("Scoped forms report")).toBeNull();
    expect(screen.getByTestId("no-access-page")).toBeTruthy();cleanup();
  });
});
