/**
 * Merge regression (crew_main -> crew_sahil): crew_main's crew export details expose place of
 * birth, mobile and email. Under crew_sahil these are Personal (Part B) particulars and must be
 * "Restricted" when the requester may not view Part B, as in the crew form and reports.
 */
import { describe, expect, it, vi } from "vitest";

const rowsQueue: any[][] = [];
function chain(rows: any[]) {
  const c: any = {};
  for (const m of ["from", "leftJoin", "innerJoin", "where", "orderBy"]) c[m] = () => c;
  c.then = (resolve: (v: any) => void, reject: (e: any) => void) => Promise.resolve(rows).then(resolve, reject);
  return c;
}
const fakeDb = { select: () => chain(rowsQueue.shift() ?? []) };
vi.mock("../../server/v2/db", () => ({ getDb: () => fakeDb, getBaseDb: () => fakeDb }));

import { crewMembersService } from "../../server/v2/crew-pool/services/crewMembersService";
import { withPersonalReadState } from "../../server/v2/crew-pool/personalReadScope";

function queueRows() {
  rowsQueue.push(
    [{ crewUuid: "crew-1", city: "Riga", country: "Latvia" }],
    [{ crewUuid: "crew-1", mobile: "+371 2000000", email: "anna@example.test" }],
    [{ crewUuid: "crew-1", vesselType: "Tanker", savedValue: "vt-1" }],
  );
}
const state = (view: boolean) => ({ effective: { view, create: view, edit: view, delete: view } }) as any;

describe("crew export details follow Part B visibility", () => {
  it("returns personal particulars to a user who may view Part B", async () => {
    queueRows();
    const [row] = await withPersonalReadState(state(true), () => crewMembersService.getExportDetails(["crew-1"]));
    expect(row).toEqual({
      crewUuid: "crew-1", placeOfBirth: "Riga, Latvia", mobile: "+371 2000000",
      email: "anna@example.test", vesselTypes: ["Tanker"],
    });
  });

  it("redacts them for a user without Part B view, keeping operational columns", async () => {
    queueRows();
    const [row] = await withPersonalReadState(state(false), () => crewMembersService.getExportDetails(["crew-1"]));
    expect(row).toEqual({
      crewUuid: "crew-1", placeOfBirth: "Restricted", mobile: "Restricted",
      email: "Restricted", vesselTypes: ["Tanker"],
    });
  });
});
