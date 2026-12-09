import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "happy-dom",
    setupFiles: ["./tests/helpers/forbid-database-connections.ts", "@testing-library/jest-dom/vitest"],
    include: [
      "tests/unit/promotion-destination*.test.{ts,tsx}",
      "tests/unit/modules/promotions/promotion-workflow.test.ts",
      "tests/unit/modules/rotation/rotation-planning.test.ts",
      "tests/unit/appraisal-effectiveness.test.ts",
      "tests/unit/appraisal-create-version-ratings.test.ts",
    ],
    fileParallelism: false,
  },
  resolve: { alias: {
    "@": path.resolve(import.meta.dirname, "client/src"),
    "@shared": path.resolve(import.meta.dirname, "shared"),
    "@server": path.resolve(import.meta.dirname, "server"),
  } },
});
