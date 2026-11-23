// @vitest-environment node
import { describe,it,expect } from "vitest";
import { effectiveSectionRights, approverSelectionActions, SECTION_ACTIONS, sectionResource, sectionPermissionLabel } from "../../shared/recruitment-section-permissions";
import { sectionDenialsSchema } from "../../server/v2/admin/services/recruitmentSectionGrants";

describe("Recruitment section narrowing",()=>{
  for(const view of [false,true])for(const create of [false,true])for(const edit of [false,true])for(const remove of [false,true])
    it(`inherits matching tab rights View=${view}, Create=${create}, Edit=${edit}, Delete=${remove}`,()=>{
      const rights={view,create,edit,delete:remove};
      expect(effectiveSectionRights(rights,[],6)).toEqual(rights);
    });
  for(const action of SECTION_ACTIONS)
    it(`can deny only ${action} on B3 without changing B1 or widening a tab`,()=>{
      const denies=[{resource:sectionResource(3),action}];
      expect(effectiveSectionRights({view:true,create:true,edit:true,delete:true},denies,3)[action]).toBe(false);
      expect(Object.values(effectiveSectionRights({view:true,create:true,edit:true,delete:true},denies,1))).toEqual([true,true,true,true]);
      expect(Object.values(effectiveSectionRights({view:false,create:false,edit:false,delete:false},denies,3))).toEqual([false,false,false,false]);
      expect(effectiveSectionRights({view:true,create:true,edit:true,delete:true},[],3)[action]).toBe(true);
    });
  it("rejects allow, forged timestamps, unknown resources/actions and duplicate decisions",()=>{
    expect(sectionDenialsSchema.safeParse([{resource:sectionResource(1),action:"view",decision:"allow"}]).success).toBe(false);
    expect(sectionDenialsSchema.safeParse([{resource:"B1 Initial Screening",action:"edit"}]).success).toBe(false);
    expect(sectionDenialsSchema.safeParse([{resource:sectionResource(1),action:"manage"}]).success).toBe(false);
    expect(sectionDenialsSchema.safeParse(Array(2).fill({resource:sectionResource(1),action:"view"})).success).toBe(false);
  });
  it("uses stable keys and frozen plain-language clear labels",()=>{
    expect(sectionResource(6)).toBe("recruitment.part_b.b6");
    expect(sectionPermissionLabel(sectionResource(6),"edit")).toContain("B6");
  });
  it("classifies approver additions, removals and order-only edits separately",()=>{
    expect(approverSelectionActions([],["a"])).toEqual(["create"]);
    expect(approverSelectionActions(["a"],[])).toEqual(["delete"]);
    expect(approverSelectionActions(["a"],["b"])).toEqual(["create","delete"]);
    expect(approverSelectionActions(["a","b"],["b","a"])).toEqual(["edit"]);
    expect(approverSelectionActions(["a"],["a"])).toEqual([]);
  });
});
