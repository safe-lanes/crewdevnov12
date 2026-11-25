import React from "react";
import {afterEach,beforeEach,it,expect,vi} from "vitest";
import {render,screen,fireEvent,waitFor,cleanup} from "@testing-library/react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {C1Approvals} from "../../client/src/modules/recruitment/components/C1Approvals";
const api=vi.hoisted(()=>vi.fn());
vi.mock("../../client/src/lib/queryClient",()=>({apiRequest:api}));
const user="f4700000-0000-4000-8000-000000000001";
let rows:any[],history:any[];
const rights={view:true,create:false,edit:false,delete:false};
const base=()=>({id:1,approvalUuid:"approval",approverUuid:user,assignedName:"Frozen Reviewer",assignedDesignation:"Crewing Manager",
  assignedAt:"2026-11-25T04:00:00Z",decisionSequence:0,approvalResult:null,status:null,comments:null});
function show(props:any={}){
  return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}})}>
    <C1Approvals candidate="candidate" actorUuid={user} rights={rights} {...props}/>
  </QueryClientProvider>);
}
beforeEach(()=>{
  rows=[base()];history=[];api.mockReset();
  api.mockImplementation(async(method:string,url:string,body:any)=>{
    if(method!=="GET")return new Response(JSON.stringify({...rows[0],...body,decisionSequence:1}),{status:200});
    return new Response(JSON.stringify(url.endsWith("/history")?history:url.endsWith("/eligible-users")?[]:rows),{status:200});
  });
});
afterEach(cleanup);
it("does not fetch approval content without C1 View",async()=>{
  show({rights:{...rights,view:false}});
  expect(screen.getByText(/do not have permission/i)).toBeTruthy();expect(api).not.toHaveBeenCalled();
});
it("lets a verified assignee record a decision without administrative Edit",async()=>{
  show();await screen.findByText("Your decision");
  fireEvent.change(screen.getByLabelText("Approval result"),{target:{value:"Yes"}});
  fireEvent.click(screen.getByRole("button",{name:"Save decision"}));
  await waitFor(()=>expect(api).toHaveBeenCalledWith("PATCH","/api/v2/recruitment/approvals/1/decision",
    {approvalResult:"Yes",status:null,comments:null}));
});
it("does not offer another person's decision even to an administrator",async()=>{
  rows[0].approverUuid="another-user";
  show({rights:{view:true,create:true,edit:true,delete:true}});
  await screen.findByText("Frozen Reviewer · Crewing Manager");
  expect(screen.queryByText("Your decision")).toBeNull();
  expect(screen.queryByRole("button",{name:"Save decision"})).toBeNull();
});
it("uses the retained legacy text and a discreet accessible information icon",async()=>{
  rows=[{...base(),approverUuid:"Original legacy wording",assignedAt:null,assignedName:null,assignedDesignation:null}];
  show();await screen.findByText("Original legacy wording");
  expect(screen.getByRole("button",{name:"Recorded before approvers were verified by sign-in"})).toBeTruthy();
  expect(screen.queryByText("Your decision")).toBeNull();
  expect(screen.queryByText("Legacy · unverified")).toBeNull();
});
it("offers history to C1 View-only readers with frozen prior/new decisions",async()=>{
  rows=[{...base(),decisionSequence:2,approvalDate:"2026-11-25"}];
  history=[{sequenceNumber:2,actorName:"Historical actor",actorDesignation:"Historical rank",submittedAt:"2026-11-25T04:00:00Z",
    previousDecision:{approvalResult:"Yes",comments:"Previous wording"},newDecision:{approvalResult:null,status:null,comments:null,approvalDate:"2026-11-25"}}];
  show();await screen.findByRole("button",{name:"Decision history"});
  fireEvent.click(screen.getByRole("button",{name:"Decision history"}));
  await screen.findByText(/Historical actor/);expect(screen.getByText(/Previous wording/)).toBeTruthy();
  expect(screen.getByText("Decision cleared")).toBeTruthy();
  expect(screen.getByText("Decision cleared · Decision date 25-Nov-2026")).toBeTruthy();
});
it("does not infer a no-assignee fallback from legacy identities",async()=>{
  rows=[{...base(),assignedAt:null}];show({canUseNoAssigneeFallback:true});
  await screen.findByRole("button",{name:"Decision history"});
  expect(screen.queryByText(/Admin decision — no approver assigned/)).toBeNull();
});
it("does not make a recording merely by loading the current decision",async()=>{
  rows=[{...base(),approvalResult:"Yes",decisionSequence:1}];show();
  await screen.findByRole("button",{name:"Decision history"});
  expect(api.mock.calls.every(args=>args[0]==="GET")).toBe(true);
});
