import { describe, expect, it, vi } from "vitest";
import { guardApprovalConfigurationReads } from "../configurationReadAccess";

describe("Crewing-only approval configuration read boundary", () => {
  it.each(["/registry", "/roles", "/workflows", "/workflows/uuid", "/scopes/enabled", "/REGISTRY/"])(
    "guards configuration GET and HEAD %s", path => {
      const permission = vi.fn(), next = vi.fn();
      const guard = guardApprovalConfigurationReads(permission);
      for (const method of ["GET", "HEAD"]) guard({ path, method } as any, {} as any, next);
      expect(permission).toHaveBeenCalledTimes(2);
      expect(next).not.toHaveBeenCalled();
    });
  it.each([["GET", "/pending"], ["GET", "/requests/status"], ["POST", "/workflows"], ["PUT", "/scopes/enabled"]])(
    "leaves participant reads and existing write controls unchanged: %s %s", (method, path) => {
      const permission = vi.fn(), next = vi.fn();
      guardApprovalConfigurationReads(permission)({ path, method } as any, {} as any, next);
      expect(permission).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledOnce();
    });
});
