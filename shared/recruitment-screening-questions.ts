/** Question/column wording copied from the operational B1–B8 form.
 * New submissions copy this data into their immutable snapshot. History must
 * use that captured copy; this module is only an explicit fallback for v1.
 */
export interface ScreeningQuestion {
  number: string;
  label: string;
  key?: string;
  commentKeys?: string[];
  columns?: Array<{ key: string; label: string }>;
}
export interface ScreeningQuestionnaire {
  title: string;
  questions: ScreeningQuestion[];
  valueLabels: Record<string, string>;
}
const valueLabels = {
  yes: "Yes", no: "No", na: "NA", completed: "Completed", scheduled: "Scheduled",
  cancelled: "Cancelled", recommended: "Recommended", "not-recommended": "Not Recommended",
  "assess-further": "Assess Further", planned: "Planned", "in-progress": "In Progress", pending: "Pending",
};
const cols = (...columns: Array<[string, string]>) => columns.map(([key, label]) => ({ key, label }));
export const screeningQuestionnaires: Record<number, ScreeningQuestionnaire> = {
  1: { title: "B1. Initial Screening", valueLabels, questions: [
    { number: "B1.1", label: "Age meets Company Criteria for the Rank applied for?", key: "ageMeetsCriteria", commentKeys: ["b1-age"] },
    { number: "B1.2", label: "Experience meets Company Criteria for the Rank applied for?", key: "rankMeetsCriteria", commentKeys: ["b1-rank"] },
    { number: "B1.3", label: "Certificates & Documents in order & valid as per Company Criteria?", key: "certificatesValid", commentKeys: ["b1-cert"] },
    { number: "B1.4", label: "Shortlisted (Initial Screening)?", key: "shortlisted", commentKeys: ["b1-shortlist"] },
  ] },
  2: { title: "B2. Reference Checks with Previous Employer", valueLabels, questions: [
    { number: "B2.1", label: "Reference checks completed?", key: "referencesCompleted", commentKeys: ["b2-completed"],
      columns: cols(["refDate", "Date"], ["nameDesignation", "Name & Designation"], ["contactInfo", "Contact Info"]) },
    { number: "B2.2", label: "Reference checks results positive? If yes, record brief overview of verification in comment. If no state details.",
      key: "employerFeedback", commentKeys: ["b2-results"] },
  ] },
  3: { title: "B3. Background Security Checks", valueLabels, questions: [
    { number: "B3.1", label: "Background security checks completed?", key: "checksCompleted", commentKeys: ["b3-completed"],
      columns: cols(["checkDate", "Date"], ["authority", "Authority Involved"]) },
    { number: "B3.2", label: "Background Security checks results positive? If yes, record brief overview of verification. If no state details.",
      key: "results", commentKeys: ["b3-results"] },
  ] },
  4: { title: "B4. Authentication of Certificates & Documents", valueLabels, questions: [
    { number: "B4.1", label: "Certificates & Documents Authenticated?", key: "certificatesAuthenticated", commentKeys: ["b4-authenticated"],
      columns: cols(["authDate", "Date"], ["certificate", "Certificate or Document"], ["authority", "Authority Involved"]) },
    { number: "B4.2", label: "Authentication checks results positive? If yes, record brief overview of verification in comment. If no state details",
      key: "results", commentKeys: ["b4-results"] },
  ] },
  5: { title: "B5. CES / Language Test Results", valueLabels, questions: [
    { number: "B5.1", label: "Applicable CES / Language Tests completed?", key: "testsCompleted", commentKeys: ["b5-completed"],
      columns: cols(["testDate", "Date"], ["subject", "Subject"], ["score", "Score"], ["result", "Result"]) },
  ] },
  6: { title: "B6. Interview(s)", valueLabels, questions: [
    { number: "B6.1", label: "Interview completed?", key: "interviewCompleted", commentKeys: ["b6-completed"],
      columns: cols(["interviewDate", "Date"], ["interviewerUuid", "Interviewer"], ["status", "Status"], ["result", "Result"], ["comments", "Comments"]) },
  ] },
  7: { title: "B7. Training Needs Identified", valueLabels, questions: [
    { number: "B7.", label: "Training Needs Identified",
      columns: cols(["training", "Training/ Course"], ["identifiedByUuid", "Identified by"], ["category", "Category"],
        ["status", "Status"], ["dueDate", "Due Date"], ["comments", "Comments"]) },
  ] },
  8: { title: "B8. Short Listing", valueLabels, questions: [
    { number: "B8.1", label: "Shortlisted for approval?", key: "shortlisted", commentKeys: ["b8-shortlisted"] },
    // This field has no question number on the operational form; do not invent one.
    { number: "", label: "Submit for Approval to:", key: "selectedApproverUuids" },
  ] },
};
/** The live form and new snapshots share the same wording source. */
export function screeningQuestionText(section: number, key: string): string {
  const question = screeningQuestionnaires[section]?.questions.find(question => question.key === key);
  if (!question) throw Error("Screening question definition is missing.");
  return `${question.number} ${question.label}`.trim();
}
