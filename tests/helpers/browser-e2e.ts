import { test as base, expect } from "@playwright/test";
import { BrowserEvidence } from "./browser-evidence";

// Playwright creates a fresh non-persistent context for each test by default.
// Install evidence before any page fixture is created.
export const test = base.extend<{ failureEvidence: void }>({
  failureEvidence: [async ({ context }, use, info) => {
    const bundles = new Set<string>();
    const evidence = new BrowserEvidence(() => ({
      file: info.file, test: info.titlePath.join(" > "),
      phase: info.status ? "test teardown" : "test / fixture lifecycle",
    }), directory => { bundles.add(directory); });
    await evidence.observe(context, true);
    try { await use(); }
    finally {
      const directory = await evidence.finish(info.status !== info.expectedStatus, info.file, info.titlePath.join(" > "));
      if (directory) bundles.add(directory);
      for (const bundle of bundles) await info.attach("browser-failure-evidence", {
        body: Buffer.from(bundle), contentType: "text/plain",
      });
    }
  }, { auto: true }],
});
export { expect };
export type { Locator } from "@playwright/test";
