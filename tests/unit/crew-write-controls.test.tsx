import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Plus, Trash2 } from "lucide-react";
import { crewControlRights } from "../../client/src/modules/crew-pool/crewControlRights";
import { crewGrantImpact } from "../../scripts/crew-database-production-access-check.mjs";

describe("Crew Database matching actions", () => {
  it("does not use Edit to grant Add or Delete", () => {
    render(<>{crewControlRights(<div>
      <button onClick={() => {}}><Plus />Add</button>
      <input aria-label="existing field" onChange={() => {}} />
      <button onClick={() => {}}><Trash2 />Remove</button>
    </div>, { edit: true, create: false, delete: false }, new Map())}</>);
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(screen.getByLabelText("existing field")).not.toBeDisabled();
  });
  it("lets Create edit a new row but not a stored row", () => {
    render(<>{crewControlRights(<div>{["new", "old"].map(id =>
      <div key={id}><input aria-label={id} onChange={() => {}} /></div>)}</div>,
    { edit: false, create: true, delete: false }, new Map([["new", false], ["old", true]]))}</>);
    expect(screen.getByLabelText("new")).not.toBeDisabled();
    expect(screen.getByLabelText("old")).toBeDisabled();
  });
  it("preserves attachment reading independently of write controls", () => {
    render(<>{crewControlRights(<button onClick={() => {}}>View attachments</button>,
      { edit: false, create: false, delete: false }, new Map())}</>);
    expect(screen.getByRole("button")).not.toBeDisabled();
  });
  it("reports intended narrowing, stops for gains and does not silently cap independent child grants", () => {
    const role = { ruid: "role", assigned_role: "Fixture", roletype: "Office", is_active: true, is_deleted: false };
    const result = crewGrantImpact([role], [
      { role_id: "role", resource: "Crew Database", create: false, edit: false, delete: false },
      { role_id: "role", resource: "CP Training Certificates", create: false, edit: true, delete: false },
      { role_id: "role", resource: "CP Medical", create: true, edit: false, delete: false },
    ]);
    expect(result.intendedNarrowing.map((r: any) => r.action)).toEqual(["create", "delete"]);
    expect(result.gains).toHaveLength(1);
    expect(result.stage2Conflicts).toHaveLength(2);
  });
});
