import React from "react";
import {afterEach,describe,it,expect,vi} from "vitest";
import {render,screen,waitFor,cleanup,act} from "@testing-library/react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
const state=vi.hoisted(()=>({userId:"one",roleId:"office",userType:"Office",permissions:[
  {menuName:"Recruitment",canview:true,canedit:true},{menuName:"In Progress",canview:true,canedit:true},
]}));
vi.mock("../../client/src/contexts/PermissionsContext",()=>({usePermissions:()=>state}));
import {useScreeningAccess} from "../../client/src/modules/recruitment/hooks/useScreeningAccess";
let client:QueryClient;
afterEach(()=>{cleanup();client?.clear();vi.restoreAllMocks();});
describe("screening capability cache security context",()=>{
  for(const change of ["actor","role","status","tab rights","returning actor"] as const)it(`does not reuse earlier capabilities after a ${change} change`,async()=>{
    state.userId="one";state.roleId="office";state.permissions[1].canview=true;
    let resolve!:(response:Response)=>void;
    const rights=(view:boolean)=>Array.from({length:8},()=>({view,create:view,edit:view,delete:view}));
    const response=(view:boolean)=>new Response(JSON.stringify({rights:rights(view)}),{status:200,headers:{"Content-Type":"application/json"}});
    vi.spyOn(globalThis,"fetch").mockResolvedValueOnce(response(true)).mockImplementation(()=>new Promise(r=>{resolve=r;}));
    client=new QueryClient({defaultOptions:{queries:{retry:false}}});
    function Probe({status}:{status:string}){
      const query=useScreeningAccess("fixture-candidate",status);
      return <p>{query.data?(query.data[0].view?"Allowed":"Denied"):"Checking"}</p>;
    }
    const view=render(<QueryClientProvider client={client}><Probe status="Screening"/></QueryClientProvider>);
    await screen.findByText("Allowed");
    if(change==="returning actor"){
      state.userId="two";
      view.rerender(<QueryClientProvider client={client}><Probe status="Screening"/></QueryClientProvider>);
      await waitFor(()=>expect(resolve).toBeTypeOf("function"));
      await act(async()=>resolve(response(false)));await screen.findByText("Denied");
      resolve=undefined as any;state.userId="one";
    }
    if(change==="actor")state.userId="two";
    if(change==="role")state.roleId="other-office";
    if(change==="tab rights")state.permissions[1].canview=false;
    view.rerender(<QueryClientProvider client={client}><Probe status={change==="status"?"Rejected":"Screening"}/></QueryClientProvider>);
    expect(screen.getByText("Checking")).toBeTruthy();
    await waitFor(()=>expect(resolve).toBeTypeOf("function"));
    await act(async()=>resolve(response(false)));
    await screen.findByText("Denied");
  });
});
