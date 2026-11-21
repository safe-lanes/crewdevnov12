import type { RequestHandler } from "express";

/**
 * Host boundary only. Participant status/pending reads retain their own engine
 * semantics; administrative definitions require the host's configuration View.
 * Match HEAD and case-insensitive routes just as Express does.
 */
export function guardApprovalConfigurationReads(configView: RequestHandler): RequestHandler {
  return (req, res, next) => {
    const configuration = /^(?:GET|HEAD)$/i.test(req.method) &&
      /^\/(?:registry|roles|workflows(?:\/[^/]+)?|scopes\/enabled)\/?$/i.test(req.path);
    if (configuration) return Promise.resolve(configView(req, res, next)).catch(next);
    next();
  };
}
