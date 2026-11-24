import {it,expect} from "vitest";
import {matchingPartAImpact} from "../../scripts/lib/recruitment-remaining-access-report.mjs";
const grant={ruid:"role",assigned_role:"Editor",roletype:"Office",is_active:true,is_deleted:false,
  tab:"In Progress",view:true,create:false,edit:true,delete:false};
it("reports matching Part A actions without substituting Edit",()=>{
  const [r]=matchingPartAImpact([grant]);
  expect(r.actions.create).toEqual({before:true,after:false});
  expect(r.actions.edit.after).toBe(true);
  expect(r.actions.delete.after).toBe(false);
});
it("aggregates duplicate grant rows and only narrows a matching denial",()=>{
  const [r]=matchingPartAImpact([grant,{...grant,create:true}],[
    {role_id:"role",resource_key:"recruitment.part_a",action:"edit"},
    {role_id:"role",resource_key:"recruitment.part_b.b1",action:"view"}]);
  expect(r.actions.create.after).toBe(true);
  expect(r.actions.edit.after).toBe(false);
  expect(r.actions.view.after).toBe(true);
});
it("cannot report a gained Part A action",()=>{
  const cases=[grant,{...grant,view:false,create:true,edit:false,delete:true}];
  for(const r of matchingPartAImpact(cases))
    for(const v of Object.values(r.actions) as any[])expect(!v.before&&v.after).toBe(false);
});
