import React from "react";
import {it,expect,vi,afterEach} from "vitest";
import {render,screen,cleanup,fireEvent} from "@testing-library/react";
import {PartAAccess} from "../../client/src/modules/recruitment/components/PartAAccess";
afterEach(cleanup);
const children=<div>
  <input aria-label="Existing answer" onChange={()=>{}}/>
  <button onClick={()=>{}}>Add record</button>
  <button onClick={()=>{}}>Delete record</button>
  <button data-testid="button-attach-doc-existing" onClick={()=>{}}>Open files</button>
  <div data-screening-new={true}><input aria-label="New answer" onChange={()=>{}}/><button onClick={()=>{}}>Remove new record</button></div>
</div>;
it("uses Create for new inputs while existing changes and removals retain their own rights",()=>{
  render(<PartAAccess candidate="fixture" access={{isFetchedAfterMount:true,data:{view:true,create:true,edit:false,delete:false}} as any}>{children}</PartAAccess>);
  expect((screen.getByLabelText("Existing answer") as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByLabelText("New answer") as HTMLInputElement).disabled).toBe(false);
  expect((screen.getByText("Add record") as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByText("Delete record") as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByText("Remove new record") as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByText("Open files") as HTMLButtonElement).disabled).toBe(false);
});
it("does not render Part A content when View is denied",()=>{
  render(<PartAAccess candidate="fixture" access={{isFetchedAfterMount:true,data:{view:false,create:true,edit:true,delete:true}} as any}>{children}</PartAAccess>);
  expect(screen.queryByLabelText("Existing answer")).toBeNull();
  expect(screen.getByText(/do not have permission to view Part A/)).toBeTruthy();
});
it("fails closed while access loads and offers Retry after failure",()=>{
  const refetch=vi.fn(),{rerender}=render(<PartAAccess candidate="fixture" access={{isFetchedAfterMount:false} as any}>{children}</PartAAccess>);
  expect(screen.queryByLabelText("Existing answer")).toBeNull();
  rerender(<PartAAccess candidate="fixture" access={{isError:true,refetch} as any}>{children}</PartAAccess>);
  fireEvent.click(screen.getByText("Retry"));expect(refetch).toHaveBeenCalledOnce();
});
