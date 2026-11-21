// Exact spellings already used by Recruitment's statusBuckets.ts. No default tab.
export const recruitmentStatusTabs = {
  "In Progress": ["draft", "Draft", "in-progress", "in_progress", "In Progress", "applied", "Applied",
    "screening", "Screening", "for_approval", "For Approval", "submitted", "Submitted"],
  Recruited: ["recruited", "Recruited", "RECRUITED"],
  Waitlist: ["waitlist", "Waitlist", "waitlisted", "Waitlisted", "WAITLIST", "WAITLISTED"],
  Rejected: ["rejected", "Rejected", "REJECTED"],
};
export function recruitmentTab(status) {
  return Object.keys(recruitmentStatusTabs).find(tab => recruitmentStatusTabs[tab].includes(status)) ?? null;
}
export const screeningParents = ["screening_b1_initial", "screening_b2_references", "screening_b3_security",
  "screening_b4_certificates", "screening_b5_tests", "screening_b6_interviews",
  "screening_b7_training", "screening_b8_shortlisting"];
export const screeningChildren = [
  ...[1, 2, 3, 4, 5, 6, 8].flatMap(section => [
    { section, table: `screening_b${section}_comments`, key: "comment_uuid", param: "commentUuid" },
    { section, table: `screening_b${section}_attachments`, key: "id", param: "id" },
  ]),
  { section: 2, table: "screening_b2_reference_items", key: "ref_uuid", param: "refUuid" },
  { section: 3, table: "screening_b3_authorities", key: "auth_uuid", param: "authUuid" },
  { section: 4, table: "screening_b4_cert_items", key: "cert_uuid", param: "certUuid" },
  { section: 5, table: "screening_b5_test_items", key: "test_uuid", param: "testUuid" },
  { section: 6, table: "screening_b6_interview_items", key: "int_uuid", param: "intUuid" },
  { section: 7, table: "screening_b7_training_items", key: "train_item_uuid", param: "trainItemUuid" },
  { section: 8, table: "screening_b8_selected_approvers", key: "approver_uuid", param: null },
];
