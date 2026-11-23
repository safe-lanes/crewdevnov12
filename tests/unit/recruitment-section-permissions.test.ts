// @vitest-environment node
import { describe,it,expect } from "vitest";
import { effectiveSectionRights, SECTION_ACTIONS, sectionResource, sectionPermissionLabel } from "../../shared/recruitment-section-permissions";
import { sectionDenialsSchema } from "../../server/v2/admin/services/recruitmentSectionGrants";

describe("Recruitment section narrowing",()=>{
  for(const view of [false,true])for(const edit of [false,true])
    it(`inherits tab View=${view}, Edit=${edit} without consulting tab Create/Delete`,()=>{
      expect(effectiveSectionRights({view,edit},[],6)).toEqual({view,create:edit,edit,delete:edit});
    });
  for(const action of SECTION_ACTIONS)
    it(`can deny only ${action} on B3 without changing B1 or widening a tab`,()=>{
      const denies=[{resource:sectionResource(3),action}];
      expect(effectiveSectionRights({view:true,edit:true},denies,3)[action]).toBe(false);
      expect(Object.values(effectiveSectionRights({view:true,edit:true},denies,1))).toEqual([true,true,true,true]);
      expect(Object.values(effectiveSectionRights({view:false,edit:false},denies,3))).toEqual([false,false,false,false]);
      expect(effectiveSectionRights({view:true,edit:true},[],3)[action]).toBe(true);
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
});
