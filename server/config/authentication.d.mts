type AuthenticationEnvironment = {
  NODE_ENV?: string;
  AUTH_BYPASS?: string;
  JWT_SECRET?: string;
};
export function isAnonymousDevelopmentBypassEnabled(env?: AuthenticationEnvironment): boolean;
export function assertAuthenticationConfiguration(env?: AuthenticationEnvironment): void;
