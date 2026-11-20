import { it, expect, afterEach } from "vitest";
import { render,screen,fireEvent,cleanup,act } from "@testing-library/react";
import { SubmissionLine, legacySubmissionExplanation, submissionDisplay } from "../../client/src/modules/recruitment/components/SubmissionLine";
afterEach(cleanup);

it("preserves the legacy line with a discreet hover, tap and keyboard accessible explanation",()=>{
  render(<SubmissionLine stamp={{legacySubmittedBy:"Old Name, Old title",submittedDate:"13-Oct-2026"}}/>);
  expect(screen.getByTestId("submission-line").textContent).toBe("Submitted by: Old Name, Old title on 13-Oct-2026");
  const icon=screen.getByRole("button",{name:"About this legacy submission"});
  fireEvent.mouseEnter(icon.parentElement!);
  expect(screen.getByRole("tooltip")).toHaveTextContent(legacySubmissionExplanation);
  fireEvent.mouseLeave(icon.parentElement!);
  expect(screen.queryByRole("tooltip")).toBeNull();
  act(() => icon.focus());
  fireEvent.focus(icon);
  expect(screen.getByRole("tooltip")).toHaveTextContent(legacySubmissionExplanation);
  fireEvent.keyDown(icon,{key:"Escape"});
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.click(icon);
  expect(screen.getByRole("tooltip")).toHaveTextContent(legacySubmissionExplanation);
  fireEvent.blur(icon);
  expect(screen.queryByRole("tooltip")).toBeNull();
  expect(icon).toHaveAttribute("type","button");
});
it("shows the frozen verified name/designation and no icon even when legacy text remains",()=>{
  render(<SubmissionLine stamp={{submittedByUuid:"d119ec1f-86bd-4895-9648-cab98cd4e498",
    submittedByName:"Frozen Name",submittedByDesignation:"designation not recorded",submittedAt:"2026-10-14T12:00:00Z",
    legacySubmittedBy:"Old Name",submittedDate:"13-Oct-2026"}}/>);
  expect(screen.getByTestId("submission-line")).toHaveTextContent("Submitted by: Frozen Name, designation not recorded on 14-Oct-2026");
  expect(screen.queryByRole("button")).toBeNull();
});
it("has no legacy icon for an unsubmitted section and never interprets the UUID as display text",()=>{
  render(<SubmissionLine />);
  expect(screen.getByText("Not yet submitted")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
  expect(submissionDisplay({submittedByUuid:"not-display-text"}).by).toBe("");
});
