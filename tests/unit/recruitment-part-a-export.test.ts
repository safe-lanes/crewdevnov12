import {it,expect} from "vitest";
import {clearPartA,partAExportPatch} from "../../client/src/modules/recruitment/lib/partAExport";
it("clears every cached Part A field but preserves independently permitted B/C drafts",()=>{
  const cached={firstName:"secret",uploadedPhoto:"data:secret",documents:[{data:"secret"}],
    b1Comments:[{comment:"retained"}],c1Approvers:[{name:"retained"}],selectedApproversForSubmission:["retained"]};
  const empty={firstName:"",uploadedPhoto:"",documents:[],b1Comments:[],c1Approvers:[],selectedApproversForSubmission:[]};
  const result=clearPartA(cached,empty);
  expect(result.firstName).toBe("");expect(result.documents).toEqual([]);
  expect(result.b1Comments).toEqual(cached.b1Comments);expect(result.c1Approvers).toEqual(cached.c1Approvers);
  expect(result.selectedApproversForSubmission).toEqual(cached.selectedApproversForSubmission);
  expect(cached.firstName).toBe("secret");
});
it("maps a freshly loaded bundle without importing stale form or file references",()=>{
  const patch=partAExportPatch({core:{firstName:"fresh"},personal:{nativeLanguageName:"English"},
    children:[{childUuid:"child",dob:"2000-01-01"}],visas:[{visaUuid:"visa",visaType:"Work",countryUuid:"country-id",countryName:"Fresh Country Label"}],
    documents:[{docUuid:"doc",documentName:"Passport",attachments:[{attUuid:"att",fileName:"fresh.pdf"}]}]});
  expect(patch.firstName).toBe("fresh");expect(patch.familyName).toBe("");
  expect(patch.nativeLanguage).toBe("English");expect(patch.documents[0].document).toBe("Passport");
  expect(patch.documents[0].attachments[0]).not.toHaveProperty("viewUrl");
  expect(patch.documents[0].attachments[0].data).toBe("");
  expect(patch.children[0].dateOfBirth).toBe("2000-01-01");
  expect(patch.visas[0].visaType).toBe("Work");
  expect(patch.visas[0].issuingCountry).toBe("Fresh Country Label");
  expect(patch.visas[0].issuingCountry).not.toBe("country-id");
});
