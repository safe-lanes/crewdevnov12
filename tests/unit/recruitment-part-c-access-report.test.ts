import {describe,it,expect} from "vitest";
import {partCImpact} from "../../scripts/lib/recruitment-part-c-access-report.mjs";
const user="11111111-1111-4111-8111-111111111111";
const fixture=()=>({
  users:[{user_uuid:user,role:"Reviewer",user_type:"Office"}],
  roles:[{ruid:"r",assigned_role:"Reviewer",roletype:"Office",is_active:true,is_deleted:false}],
  grants:[{ruid:"r",assigned_role:"Reviewer",roletype:"Office",tab:"In Progress",view:true,edit:false,create:false,delete:false}],
  denials:[] as any[],nominations:[] as any[],
  approvals:[{id:1,rec_can_uuid:"c",candidate_status:"Screening",approver_uuid:user,is_deleted:false}],
});
describe("Part C production access assessment",()=>{
  it("keeps assigned View-only users eligible without Edit",()=>expect(partCImpact(fixture()).assignmentLosses).toEqual([]));
  it("flags a UUID assignment losing View",()=>{const f=fixture();f.grants[0].view=false;expect(partCImpact(f).assignmentLosses).toHaveLength(1);});
  it("does not resolve legacy display names as identity",()=>{const f=fixture();f.approvals[0].approver_uuid="Reviewer";expect(partCImpact(f).identities[0].kind).toBe("legacy text");});
  it("flags section-denied assigned users",()=>{const f=fixture();f.denials.push({role_id:"r",resource_key:"recruitment.part_c.c1",action:"view"});expect(partCImpact(f).assignmentLosses).toHaveLength(1);});
  it("refuses Ship users even if a tab grant exists",()=>{const f=fixture();f.users[0].user_type="Ship";expect(partCImpact(f).assignmentLosses).toHaveLength(1);});
  it("flags unresolved nominated users",()=>{const f=fixture();f.nominations.push({id:2,selected_approver_uuids:[user+"x"],candidate_status:"Applied"});expect(partCImpact(f).reviewRequired).toBe(true);});
  it("does not treat deleted assignments as legitimate access losses",()=>{const f=fixture();f.approvals[0].is_deleted=true;f.grants[0].view=false;expect(partCImpact(f).assignmentLosses).toEqual([]);});
  it("reports explicit B8/C1 differences without changing either list",()=>{
    const f=fixture();f.nominations.push({id:2,rec_can_uuid:"c",selected_approver_uuids:[],candidate_status:"Applied"});
    expect(partCImpact(f).nominationAssignmentDifferences).toEqual([{b8Id:2,candidateUuid:"c",nominatedNotAssigned:[],assignedNotNominated:[user],retainedLegacyRows:[]}]);
    expect(f.approvals).toHaveLength(1);
  });
  it("reports pending legacy rows separately rather than treating names as nominees",()=>{
    const f=fixture();f.approvals[0].approver_uuid="A display name";
    f.nominations.push({id:2,rec_can_uuid:"c",selected_approver_uuids:[user],candidate_status:"Applied"});
    expect(partCImpact(f).nominationAssignmentDifferences[0]).toMatchObject({nominatedNotAssigned:[user],assignedNotNominated:[],retainedLegacyRows:[1]});
  });
});
