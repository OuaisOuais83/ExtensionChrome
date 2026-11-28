// RED-phase stub: exports exist so the test file loads; behavior is intentionally absent.
export const ROUTE_TEMPLATES = [
  "/",
  "/authorize",
  "/token",
  "/register",
  "/mcp",
  "/.well-known/oauth-protected-resource/mcp",
  "/.well-known/oauth-authorization-server",
  "/p/:file",
  "/spike/sonde/:id",
  "/spike/corpus/:size",
  "/securite",
  "/security",
  "other",
] as const;

export type RouteTemplate = (typeof ROUTE_TEMPLATES)[number];

export function logEvent(_event: Record<string, unknown>): void {}

export function routeTemplate(_pathname: string): RouteTemplate {
  return "other";
}
