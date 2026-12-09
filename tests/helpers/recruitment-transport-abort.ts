/**
 * Classifies Playwright route.fetch errors in tests/integration/recruitment-section-browser.test.ts.
 *
 * "Request context disposed" is treated as an expected abort ONLY when the
 * suite's own closeContext(context) teardown is closing that BrowserContext
 * and the interrupted request is an in-flight GET. The same error at any
 * other point (outside closeContext or for non-GET methods) remains a failure.
 */
export function isExpectedRecruitmentReadAbort(params: {
  method: string;
  error: unknown;
  isNavigating: boolean;
  isClosingContext: boolean;
}): boolean {
  const method = params.method.toUpperCase();
  const message = String(params.error);
  if (params.isClosingContext && method === "GET" && /Request context disposed/i.test(message)) {
    return true;
  }
  return (
    params.isNavigating &&
    ["GET", "HEAD"].includes(method) &&
    /ECONNRESET|closed|aborted|cancel/i.test(message)
  );
}
