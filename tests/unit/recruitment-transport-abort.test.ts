// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isExpectedRecruitmentReadAbort } from "../helpers/recruitment-transport-abort";

describe("isExpectedRecruitmentReadAbort", () => {
  const disposed = new Error("route.fetch: Request context disposed.");
  const responseDisposed = new Error("route.fulfill: Fetch response has been disposed");

  it("treats Playwright 'Request context disposed' as an expected abort for in-flight GET during closeContext teardown", () => {
    expect(
      isExpectedRecruitmentReadAbort({
        method: "GET",
        error: disposed,
        isNavigating: true,
        isClosingContext: true,
      }),
    ).toBe(true);
  });

  it("treats Playwright 'Fetch response has been disposed' as an expected abort for in-flight GET during closeContext teardown", () => {
    expect(
      isExpectedRecruitmentReadAbort({
        method: "GET",
        error: responseDisposed,
        isNavigating: true,
        isClosingContext: true,
      }),
    ).toBe(true);
  });

  it("still fails on 'Request context disposed' outside closeContext teardown (including during page reload navigation)", () => {
    expect(
      isExpectedRecruitmentReadAbort({
        method: "GET",
        error: disposed,
        isNavigating: false,
        isClosingContext: false,
      }),
    ).toBe(false);

    expect(
      isExpectedRecruitmentReadAbort({
        method: "GET",
        error: disposed,
        isNavigating: true,
        isClosingContext: false,
      }),
    ).toBe(false);
  });

  it("still fails on 'Fetch response has been disposed' outside closeContext teardown (including during page reload navigation)", () => {
    expect(
      isExpectedRecruitmentReadAbort({
        method: "GET",
        error: responseDisposed,
        isNavigating: false,
        isClosingContext: false,
      }),
    ).toBe(false);

    expect(
      isExpectedRecruitmentReadAbort({
        method: "GET",
        error: responseDisposed,
        isNavigating: true,
        isClosingContext: false,
      }),
    ).toBe(false);
  });

  it("still fails on 'Request context disposed' for non-GET methods even during closeContext teardown", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD"]) {
      expect(
        isExpectedRecruitmentReadAbort({
          method,
          error: disposed,
          isNavigating: true,
          isClosingContext: true,
        }),
      ).toBe(false);
    }
  });

  it("still fails on 'Fetch response has been disposed' for non-GET methods even during closeContext teardown", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD"]) {
      expect(
        isExpectedRecruitmentReadAbort({
          method,
          error: responseDisposed,
          isNavigating: true,
          isClosingContext: true,
        }),
      ).toBe(false);
    }
  });

  it("preserves existing navigation read-abort behavior for GET/HEAD ECONNRESET/closed/aborted/cancel", () => {
    expect(
      isExpectedRecruitmentReadAbort({
        method: "GET",
        error: new Error("read ECONNRESET"),
        isNavigating: true,
        isClosingContext: false,
      }),
    ).toBe(true);

    expect(
      isExpectedRecruitmentReadAbort({
        method: "GET",
        error: new Error("read ECONNRESET"),
        isNavigating: false,
        isClosingContext: false,
      }),
    ).toBe(false);
  });
});
