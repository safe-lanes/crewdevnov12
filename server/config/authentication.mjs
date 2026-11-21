// Shared by startup, route guards and development verification tools.
// This is an environment guard, not an independent deployment detector.
export function isAnonymousDevelopmentBypassEnabled(env = process.env) {
  return env.NODE_ENV === "development" &&
    env.AUTH_BYPASS === "true" && !env.JWT_SECRET;
}

export function assertAuthenticationConfiguration(env = process.env) {
  if (env.NODE_ENV === "production" &&
      env.AUTH_BYPASS !== undefined && env.AUTH_BYPASS !== "false") {
    throw new Error("Production AUTH_BYPASS must be unset or exactly false. Remove it or set AUTH_BYPASS=false.");
  }
  if (!env.JWT_SECRET && !isAnonymousDevelopmentBypassEnabled(env)) {
    throw new Error(env.NODE_ENV === "development"
      ? "JWT_SECRET is not set and AUTH_BYPASS is not enabled. Set JWT_SECRET for real authentication, or explicitly set AUTH_BYPASS=true for development."
      : "JWT_SECRET is not set. This is required in production. Configure the shared signing secret before starting.");
  }
}
