import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "promotion-destinations-isolated.spec.ts",
  outputDir: "./generated-artifacts/promotion-browser-tests",
  workers: 1,
  timeout: 90000,
  use: { baseURL: `https://${process.env.REPLIT_DEV_DOMAIN}`, viewport: { width: 1440, height: 1000 }, screenshot: "only-on-failure" },
  reporter: [["list"]],
});
