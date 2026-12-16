import { describe, it, expect } from "vitest";
import { sailerpLoginHeaders } from "../sailerpLogin";

describe("sailerpLoginHeaders (AST-81738)", () => {
  it("passes the signed-in user's SAILERP login on", () => {
    const req: any = { headers: { authorization: "Bearer abc.def.ghi" } };
    expect(sailerpLoginHeaders(req)).toEqual({ accept: "application/json", Authorization: "Bearer abc.def.ghi" });
  });

  it("sends nothing when there is no Bearer login", () => {
    expect(sailerpLoginHeaders({ headers: {} } as any)).toEqual({ accept: "application/json" });
    expect(sailerpLoginHeaders({ headers: { authorization: "Basic x" } } as any)).toEqual({ accept: "application/json" });
  });
});
