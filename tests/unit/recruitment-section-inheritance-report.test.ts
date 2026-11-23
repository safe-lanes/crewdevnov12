// @vitest-environment node
import {it,expect} from "vitest";
import {sectionActionInheritanceChanges} from "../../scripts/recruitment-production-access-check.mjs";
const base={ruid:"fixture-role",assigned_role:"Synthetic role",roletype:"Office",
  is_active:true,is_deleted:false,tab:"In Progress",view:true,create:true,edit:true,delete:true};
it("reports no change when matching tab rights already agree",()=>{
  expect(sectionActionInheritanceChanges([base])).toEqual([]);
});
it("names both intended losses with their role, current-status tab and affected sections",()=>{
  const changes=sectionActionInheritanceChanges([{...base,create:false,delete:false}]);
  expect(changes).toHaveLength(2);
  for(const change of changes)expect(change).toMatchObject({roleId:base.ruid,role:base.assigned_role,
    tab:"In Progress",change:"loss",oldInherited:true,proposedInherited:false,
    sections:["B1","B2","B3","B4","B5","B6","B7","B8"]});
  expect(changes.map(change=>change.action)).toEqual(["create","delete"]);
});
it("flags a gain rather than treating Create without Edit as clearance",()=>{
  expect(sectionActionInheritanceChanges([{...base,edit:false,delete:false}])).toEqual([
    expect.objectContaining({action:"create",change:"gain",oldInherited:false,proposedInherited:true})]);
});
it("does not report sections already narrowed by unchanged stored denials",()=>{
  const denies=Array.from({length:8},(_,i)=>({role_id:base.ruid,
    resource_key:`recruitment.part_b.b${i+1}`,action:"delete"}));
  expect(sectionActionInheritanceChanges([{...base,delete:false}],denies)).toEqual([]);
  expect(sectionActionInheritanceChanges([{...base,delete:false}],denies.slice(1))[0].sections).toEqual(["B1"]);
});
it("combines duplicate tab grant rows like runtime and marks inactive configured roles",()=>{
  expect(sectionActionInheritanceChanges([{...base,create:false},{...base,edit:false}])).toEqual([]);
  expect(sectionActionInheritanceChanges([{...base,delete:false,is_active:false}])[0])
    .toMatchObject({roleActive:false,action:"delete",change:"loss"});
});
