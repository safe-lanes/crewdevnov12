import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

// Database-free checks for the behaviour that the crew_main -> crew_sahil merge had to reconcile.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: {
    "@": path.resolve("client/src"),
    "@shared": path.resolve("shared"),
    "@server": path.resolve("server"),
  } },
  test: {
    environment: "happy-dom",
    setupFiles: ["tests/wage-revisions/setup.ts"],
    fileParallelism: false,
    include: ["tests/merge-regressions/*.test.{ts,tsx}"],
    testTimeout: 20000,
  },
});
