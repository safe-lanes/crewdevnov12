import { defineConfig } from "vitest/config";
import path from "node:path";

// Explicitly selected tests mock their database boundaries. Database-backed
// suites must continue to use vitest.config.ts and its verified test target.
export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./tests/helpers/forbid-database-connections.ts"],
    // Only files that exist and pass with database connections forbidden.
    // The sync and Rest Hours capture suites are picked up by pattern so new ones
    // join automatically. Run with: npm run test:isolated
    include: [
      "tests/unit/sync-*.test.ts",
      "tests/unit/rest-hours-*.test.ts",
      "tests/unit/appraisal-effectiveness.test.ts",
      "tests/unit/crew-reactivation.test.ts",
      "tests/unit/forms-version-effectiveness.test.ts",
      "tests/unit/attachment-converter.test.ts",
      "tests/unit/attachment-converter-training-matching.test.ts",
      "tests/unit/training-attachment-reference.test.ts",
      "tests/unit/training-save-reference.test.ts",
      "tests/unit/training-compliance-suggestions.test.ts",
      "tests/unit/rank-rules-current-jsonb.test.ts",
    ],
    fileParallelism: false,
    reporters: ["default"],
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client/src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@server": path.resolve(import.meta.dirname, "server"),
    },
  },
});
