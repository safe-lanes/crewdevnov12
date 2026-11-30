import fs from "node:fs";
import { afterAll, beforeEach, expect, onTestFinished, vi } from "vitest";
import { BrowserEvidence } from "./browser-evidence";

// Installed by the normal Vitest setup, not a diagnostic config or file filter.
// Non-browser test files do not import or launch Playwright.
const file = expect.getState().testPath || "";
if (file && /from\s+["'](?:@playwright\/test|playwright)["']/.test(fs.readFileSync(file, "utf8"))) {
  const { chromium, firefox, webkit } = await import("@playwright/test");
  let evidence = new BrowserEvidence();
  for (const type of [chromium, firefox, webkit]) {
    const launch = type.launch.bind(type);
    vi.spyOn(type, "launch").mockImplementation(async options => {
      const browser = await launch(options);
      const create = browser.newContext.bind(browser);
      browser.newContext = async options => {
        if (options?.storageState) throw new Error("Browser tests must start with empty storage; set the intended identity in this context.");
        return evidence.observe(await create(options));
      };
      const close = browser.close.bind(browser);
      browser.close = async options => {
        for (const context of browser.contexts()) await context.close();
        await close(options);
      };
      return browser;
    });
    vi.spyOn(type, "launchPersistentContext").mockImplementation(async () => {
      throw new Error("Persistent browser profiles are forbidden in automated tests.");
    });
  }
  beforeEach(context => {
    onTestFinished(async () => {
      const directory = await evidence.finish(context.task.result?.state === "fail",
        file, expect.getState().currentTestName || context.task.name);
      if (directory) (context.task.meta as { browserFailureEvidence?: string }).browserFailureEvidence = directory;
      evidence = new BrowserEvidence();
    });
  });
  afterAll(async (_context, suite) => {
    // beforeAll failures do not execute beforeEach/onTestFinished. A leftover
    // context must still produce evidence rather than disappear in teardown.
    const directory = await evidence.finish(suite.result?.state === "fail", file, "suite setup or teardown");
    if (directory) (suite.meta as { browserFailureEvidence?: string }).browserFailureEvidence = directory;
  });
}
