import { test as base, expect } from "@playwright/test";
import { BrowserEvidence } from "./browser-evidence";

// Playwright creates a fresh non-persistent context for each test by default.
// Install evidence before any page fixture is created.
export const test = base.extend<{ failureEvidence: void }>({
  failureEvidence: [async ({ context }, use, info) => {
    const evidence = new BrowserEvidence();
    await evidence.observe(context, true);
    try { await use(); }
    finally {
      const directory = await evidence.finish(info.status !== info.expectedStatus, info.file, info.titlePath.join(" > "));
      if (directory) await info.attach("browser-failure-evidence", {
        body: Buffer.from(directory), contentType: "text/plain",
      });
    }
  }, { auto: true }],
});
export { expect };
export type { Locator } from "@playwright/test";
