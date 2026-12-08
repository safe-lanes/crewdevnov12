import { defineConfig, mergeConfig } from "vitest/config";
import focused from "./vitest.promotion-destinations.config";
// Explicitly separate pre-existing legacy schema failures from feature checks.
// This configuration still forbids database connections; it never resets data.
export default mergeConfig(focused, defineConfig({ test: { include: [
  "tests/unit/modules/recruitment/recruitment-validation.test.ts",
  "tests/unit/modules/drugs-alcohol/drug-alcohol-testing.test.ts",
  "tests/unit/modules/vessel/vessel-management.test.ts",
  "tests/unit/modules/crew-pool/crew-pool-validation.test.ts",
  "tests/unit/modules/accounts/engagements-scale-resolution.test.ts",
] } }));
