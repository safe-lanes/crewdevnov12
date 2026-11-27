import React from "react";
import {afterEach,beforeEach,it,expect,vi} from "vitest";
import {render,screen,fireEvent,waitFor,cleanup,within} from "@testing-library/react";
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
    return new Response(JSON.stringify(url.endsWith("/history")?history:url.endsWith("/eligible-users")?[]:
      url.endsWith("/nomination-preview")?{additions:[{uuid:user,name:"Frozen Reviewer"}],removals:[],retainedDecisions:[],legacyRows:[]}:rows),{status:200});
  });
});
afterEach(cleanup);
it("does not fetch approval content without C1 View",async()=>{
  show({rights:{...rights,view:false}});
  expect(screen.getByText(/do not have permission/i)).toBeTruthy();expect(api).not.toHaveBeenCalled();
});
it("lets a verified assignee record a decision without administrative Edit",async()=>{
  show();await screen.findByText("Your decision");
  fireEvent.click(screen.getByRole("button",{name:"Yes",exact:true}));
  expect(screen.queryByLabelText("Review status")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Submit",exact:true}));
  await waitFor(()=>expect(api).toHaveBeenCalledWith("PATCH","/api/v2/recruitment/approvals/1/decision",
    {approvalResult:"Yes",comments:null}));
});
it("does not offer another person's decision even to an administrator",async()=>{
  rows[0].approverUuid="another-user";
  show({rights:{view:true,create:true,edit:true,delete:true}});
  await screen.findByText("Frozen Reviewer · Crewing Manager");
  expect(screen.queryByText("Your decision")).toBeNull();
  expect(screen.queryByRole("button",{name:"Submit",exact:true})).toBeNull();
});
it("asks which recorded decision to withdraw and does nothing on cancellation",async()=>{
  rows=[{...base(),approvalResult:"No",comments:"Earlier reason",status:"Review Completed",decisionSequence:1}];
  show();await screen.findByText("Your decision");
  fireEvent.click(screen.getByRole("button",{name:"Withdraw decision",exact:true}));
  const dialog=await screen.findByRole("alertdialog");
  expect(dialog.textContent).toContain("“No”");
  expect(dialog.textContent).toContain("Frozen Reviewer");
  fireEvent.click(within(dialog).getByRole("button",{name:"Cancel",exact:true}));
  expect(api.mock.calls.every(args=>args[0]==="GET")).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"Withdraw decision",exact:true}));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button",{name:"Withdraw decision",exact:true}));
  await waitFor(()=>expect(api).toHaveBeenCalledWith("PATCH","/api/v2/recruitment/approvals/1/decision",
    {approvalResult:null,comments:null}));
});
it("shows pending wording once in Status and a dash in the read-only Decision cell",async()=>{
  show({actorUuid:"reader"});
  await screen.findByRole("button",{name:/^Awaiting decision/});
  const cells=within(screen.getAllByRole("row")[1]).getAllByRole("cell");
  expect(cells[1].textContent).toContain("Awaiting decision");
  expect(cells[2].textContent).toBe("—");
  expect(screen.getAllByText("Awaiting decision",{exact:true})).toHaveLength(1);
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
  expect(screen.getByRole("button",{name:/^Awaiting decision/})).toBeTruthy();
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
it("shows others' pending and recorded decisions without decision controls",async()=>{
  rows=[{...base(),approverUuid:"other"}, {...base(),id:2,approverUuid:"decider",assignedName:"Second Reviewer",
    approvalResult:"Yes, Conditional",status:"Review Completed",decisionSequence:1,decidedAt:"2026-11-25T04:03:00Z"}];
  show({actorUuid:"viewer"});
  await screen.findByText("2 approvers · 1 decided.");
  expect(screen.getByText("Yes, Conditional")).toBeTruthy();
  expect(screen.getByText("Review Completed")).toBeTruthy();
  expect(screen.getByText("25-Nov-2026 04:03 UTC")).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Submit",exact:true})).toBeNull();
});
it("keeps empty-state administrator fallback behind a link, not an inline form",async()=>{
  rows=[];show({canUseNoAssigneeFallback:true});
  await screen.findByText("No approver assignments");
  expect(screen.queryByLabelText("Approval result")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Record a decision without an approver"}));
  expect(await screen.findByRole("dialog")).toBeTruthy();
  expect(screen.getByLabelText("Approval result")).toBeTruthy();
  expect(screen.queryByLabelText("Review status")).toBeNull();
  expect(screen.getByText("Review Pending",{exact:true})).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Approval result"),{target:{value:"Yes"}});
  expect(screen.getByText("Review Completed",{exact:true})).toBeTruthy();
});
it("does not show the fallback link to a non-admin on empty C1",async()=>{
  rows=[];show();
  await screen.findByText("No approver assignments");
  expect(screen.queryByRole("button",{name:"Record a decision without an approver"})).toBeNull();
});
it("shows legacy values without invented missing metadata",async()=>{
  rows=[{...base(),assignedAt:null,assignedName:null,assignedDesignation:null,approverUuid:"Historical reviewer",
    approvalResult:"No",status:null,decisionSequence:0}];
  show({actorUuid:"viewer"});
  await screen.findByText("Recorded before sign-in verification.");
  expect(screen.queryAllByText(/Not recorded/)).toHaveLength(0);
  expect(screen.getByText("No",{exact:true})).toBeTruthy();
});
it("offers administrative menus only for pending rows and matching rights",async()=>{
  rows=[{...base(),approverUuid:"other"},{...base(),id:2,approverUuid:"decided",approvalResult:"No",decisionSequence:1}];
  show({actorUuid:"reader",rights:{...rights,edit:true,delete:true}});
  await screen.findByText("2 approvers · 1 decided.");
  const tableRows=screen.getAllByRole("row");
  expect(within(tableRows[1]).getByRole("button",{name:"Approver actions"})).toBeTruthy();
  expect(within(tableRows[2]).queryByRole("button",{name:"Approver actions"})).toBeNull();
  fireEvent.pointerDown(screen.getByRole("button",{name:"Approver actions"}),{button:0,ctrlKey:false,pointerType:"mouse"});
  expect(await screen.findByRole("menuitem",{name:"Reassign",exact:true})).toBeTruthy();
  expect(screen.getByRole("menuitem",{name:"Remove pending approver"})).toBeTruthy();
});
it("does not give View-only readers administrative controls",async()=>{
  show({actorUuid:"reader"});
  await screen.findByRole("button",{name:/^Awaiting decision/});
  expect(screen.queryByRole("button",{name:"Approver actions"})).toBeNull();
});
it("shows the eligible B8 count using the existing preview without changing anything",async()=>{
  rows=[];show({rights:{...rights,create:true},canPreviewNominations:true});
  await screen.findByRole("button",{name:"Add approvers from B8 (1)"});
  expect(api.mock.calls.every(args=>args[0]==="GET")).toBe(true);
});
