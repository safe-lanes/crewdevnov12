const EXEMPT_PATHS = ["/api/v2/tenant/init", "/api/health"];

export function isExempt(path: string): boolean {
  if (EXEMPT_PATHS.some((p) => path === p)) return true;
  // Development persona lookup reads tenant master data, so it needs tenant context.
  if (path.startsWith("/api/dev/")) return false;
  if (!path.startsWith("/api/v2/")) return true;
  return false;
}
