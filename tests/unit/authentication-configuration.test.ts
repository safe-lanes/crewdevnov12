// @vitest-environment node
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { assertAuthenticationConfiguration, isAnonymousDevelopmentBypassEnabled } from "../../server/config/authentication.mjs";

describe("Authentication configuration", () => {
  const flags = [undefined, "false", "true", "", " ", "False", "true ", "1"];
  it.each(flags.map(flag => ({ label: flag === undefined ? "unset" : JSON.stringify(flag), flag })))(
    "production validates flag $label independently of the signing secret", ({ flag }) => {
      for (const secret of [undefined, "synthetic-signing-secret"]) {
        const env = { NODE_ENV: "production", AUTH_BYPASS: flag, JWT_SECRET: secret };
        expect(isAnonymousDevelopmentBypassEnabled(env)).toBe(false);
        if (flag !== undefined && flag !== "false") {
          expect(() => assertAuthenticationConfiguration(env)).toThrow("Production AUTH_BYPASS must be unset or exactly false");
        } else if (!secret) {
          expect(() => assertAuthenticationConfiguration(env)).toThrow("JWT_SECRET is not set");
        } else {
          expect(() => assertAuthenticationConfiguration(env)).not.toThrow();
        }
      }
    },
  );
  it.each(["development", "test", "staging", "unknown", "production", undefined])(
    "never implicitly enables bypass in environment %s", environment => {
      expect(isAnonymousDevelopmentBypassEnabled({ NODE_ENV: environment })).toBe(false);
    },
  );
  it("enables only the exact development opt-in with no signing secret", () => {
    for (const NODE_ENV of ["development", "test", "staging", "production", undefined]) {
      for (const AUTH_BYPASS of flags) {
        for (const JWT_SECRET of [undefined, "synthetic-signing-secret"]) {
          expect(isAnonymousDevelopmentBypassEnabled({ NODE_ENV, AUTH_BYPASS, JWT_SECRET }))
            .toBe(NODE_ENV === "development" && AUTH_BYPASS === "true" && !JWT_SECRET);
        }
      }
    }
  });
  it("requires a secret in development without an explicit opt-in", () => {
    expect(() => assertAuthenticationConfiguration({ NODE_ENV: "development" })).toThrow("JWT_SECRET is not set");
    expect(() => assertAuthenticationConfiguration({ NODE_ENV: "development", AUTH_BYPASS: "true" })).not.toThrow();
    expect(() => assertAuthenticationConfiguration({ NODE_ENV: "development", AUTH_BYPASS: "true", JWT_SECRET: "synthetic" })).not.toThrow();
  });
  it.each([undefined, "false", "true", "", " ", "False"])(
    "a fresh production process enforces flag %s before application startup", flag => {
      const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "production", JWT_SECRET: "synthetic-signing-secret" };
      delete env.AUTH_BYPASS;
      if (flag !== undefined) env.AUTH_BYPASS = flag;
      const result = spawnSync(process.execPath, ["--input-type=module", "-e",
        'import {assertAuthenticationConfiguration} from "./server/config/authentication.mjs"; assertAuthenticationConfiguration(); console.log("configuration accepted");'],
      { env, encoding: "utf8" });
      if (flag === undefined || flag === "false") {
        expect(result.status).toBe(0);
        expect(result.stdout).toContain("configuration accepted");
      } else {
        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain("Production AUTH_BYPASS must be unset or exactly false");
        expect(result.stdout).not.toContain("configuration accepted");
      }
      expect(result.stderr).not.toContain("synthetic-signing-secret");
    },
  );
});
