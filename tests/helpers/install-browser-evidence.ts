import fs from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, onTestFinished, vi, type RunnerTestSuite } from "vitest";
import { getCurrentTest } from "@vitest/runner";
import { BrowserEvidence, type EvidenceScope } from "./browser-evidence";

// Installed by the normal Vitest setup, not a diagnostic config or file filter.
// Non-browser test files do not import or launch Playwright.
const file = expect.getState().testPath || "";
if (file && /from\s+["'](?:@playwright\/test|playwright)["']/.test(fs.readFileSync(file, "utf8"))) {
  const { chromium, firefox, webkit } = await import("@playwright/test");
  let root: RunnerTestSuite | undefined;
  const bundles: Array<{ test: string; directory: string }> = [];
  const runningHook = (suite: RunnerTestSuite): string | undefined => {
    for (const task of suite.tasks) if (task.type === "suite") {
      const hook = runningHook(task);
      if (hook) return hook;
    }
    return Object.entries(suite.result?.hooks || {}).find(([, state]) => state === "run")?.[0];
  };
  const scope = (): EvidenceScope => {
    const test = getCurrentTest();
    const hook = test
      ? Object.entries(test.result?.hooks || {}).find(([, state]) => state === "run")?.[0]
      : root && runningHook(root);
    return { file, test: test ? expect.getState().currentTestName || test.name : "suite setup or teardown",
      phase: hook || (test ? "test or test-finished callback" : "between tests / suite teardown") };
  };
  const createEvidence = () => new BrowserEvidence(scope, (directory, origin) => {
    bundles.push({ test: origin.test, directory });
    // Persist the directory on the suite immediately. A later afterAll failure
    // must not depend on onTestFinished being called or the test failing.
    if (root) (root.meta as { browserFailureEvidenceBundles?: typeof bundles }).browserFailureEvidenceBundles = bundles;
  });
  let evidence = createEvidence();
  beforeAll(async ({}, suite) => { root = suite; });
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
      evidence = createEvidence();
    });
  });
  afterAll(async ({}, suite) => {
    // beforeAll failures do not execute beforeEach/onTestFinished. A leftover
    // context must still produce evidence rather than disappear in teardown.
    const directory = await evidence.finish(suite.result?.state === "fail", file, "suite setup or teardown");
    if (directory) (suite.meta as { browserFailureEvidence?: string }).browserFailureEvidence = directory;
  });
}
