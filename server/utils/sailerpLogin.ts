import type { Request } from "express";

/**
 * AST-81738: SAILERP no longer answers its master data feed
 * (/crewmasterdata/getallmasterdata) anonymously. The Sync button runs for a
 * signed-in user, so the server passes that user's own SAILERP login on.
 * SAILERP checks it and returns data for the user's client only. No shared
 * secret to configure.
 */
export function sailerpLoginHeaders(req: Request): Record<string, string> {
  const headers: Record<string, string> = { accept: "application/json" };
  const raw = req.headers["authorization"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value === "string" && /^Bearer\s+\S+/i.test(value)) {
    headers.Authorization = value;
  }
  return headers;
}
