// The ONLY module allowed to call console. Everything that leaves the Worker as a log line
// goes through logEvent(), which accepts a strict whitelist of metadata fields and nothing
// else: no content, no query string, no identifier, no secret.
import { z } from "zod";

// Single source for the route enum and the matcher below. The phase-2 seam is complete for the
// phase (sign-in, install, devices and the Better Auth endpoints): a later phase adds its own
// routes here and in routeTemplate(), nowhere else. Parametrised segments (grant id, Better Auth
// sub-path) are folded into the template and never reach a log line.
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
  "/connexion",
  "/connexion/email",
  "/connexion/code",
  "/connexion/google",
  "/bienvenue",
  "/deconnexion",
  "/installer",
  "/appareils",
  "/appareils/:grantId/retirer",
  "/api/auth/*",
  "other",
] as const;

export type RouteTemplate = (typeof ROUTE_TEMPLATES)[number];

export const LogEventSchema = z.strictObject({
  event: z.enum([
    "http_request",
    "mcp_request",
    "oauth_error",
    "authorize_decision",
    "log_rejected",
    "auth_log",
    "signin",
    "email_send",
    "grant_refresh",
    "grant_revoked",
  ]),
  method: z
    .enum(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
    .optional(),
  route: z.enum(ROUTE_TEMPLATES).optional(),
  status: z.number().int().nonnegative().optional(),
  ms: z.number().int().nonnegative().optional(),
  argBytes: z.number().int().nonnegative().optional(),
  era: z.enum(["legacy", "modern"]).optional(),
  rpcMethod: z
    .string()
    .regex(/^[a-z][a-zA-Z/_]{0,63}$/)
    .optional(),
  tool: z
    .string()
    .regex(/^[a-z0-9_]{1,64}$/)
    .optional(),
  clientName: z
    .string()
    .regex(/^[A-Za-z0-9 ._-]{1,48}$/)
    .optional(),
  clientVersion: z
    .string()
    .regex(/^[0-9A-Za-z.+-]{1,24}$/)
    .optional(),
  // Comma-joined capability KEY names only, never values.
  clientCaps: z
    .string()
    .regex(/^[a-z,]{0,128}$/)
    .optional(),
  clientKind: z.enum(["cimd", "dcr"]).optional(),
  grantType: z
    .enum(["authorization_code", "refresh_token", "other"])
    .optional(),
  oauthCode: z
    .string()
    .regex(/^[a-z_]{1,40}$/)
    .optional(),
  oauthReason: z
    .string()
    .regex(/^[a-z0-9_]{1,64}$/)
    .optional(),
  // "bad_code" stays until plan 02-08 removes the last trace of the spike access-code gate.
  decision: z
    .enum(["approve", "deny", "bad_code", "account_changed", "no_session"])
    .optional(),
  // Better Auth's own log level; its message and arguments are never logged (they may carry
  // e-mails or origins).
  authLevel: z.enum(["debug", "info", "success", "warn", "error"]).optional(),
  signinStep: z
    .enum([
      "code_sent",
      "code_accepted",
      "code_rejected",
      "code_locked",
      "code_expired",
      "rate_limited",
      "send_failed",
      "name_saved",
      "signed_out",
      "google_started",
      "google_accepted",
      "google_refused",
    ])
    .optional(),
  emailTransport: z.enum(["resend", "dev-mailbox", "test"]).optional(),
  grantOutcome: z
    .enum([
      "recorded",
      "refreshed",
      "refused_revoked",
      "refused_absolute_cap",
      "d1_unavailable",
    ])
    .optional(),
});

export type LogEvent = z.input<typeof LogEventSchema>;

export function logEvent(event: LogEvent): void {
  const parsed = LogEventSchema.safeParse(event);
  if (parsed.success) {
    console.log(JSON.stringify(parsed.data));
  } else {
    // Never echo the rejected payload or the validation issues: they may carry content.
    console.log('{"event":"log_rejected"}');
  }
}

const STATIC_TEMPLATES: ReadonlySet<string> = new Set<RouteTemplate>([
  "/",
  "/authorize",
  "/token",
  "/register",
  "/mcp",
  "/.well-known/oauth-protected-resource/mcp",
  "/.well-known/oauth-authorization-server",
  "/securite",
  "/security",
  "/connexion",
  "/connexion/email",
  "/connexion/code",
  "/connexion/google",
  "/bienvenue",
  "/deconnexion",
  "/installer",
  "/appareils",
]);

const PARAMETRISED_TEMPLATES: ReadonlyArray<readonly [RegExp, RouteTemplate]> =
  [
    [/^\/p\/[^/]+$/, "/p/:file"],
    [/^\/spike\/sonde\/[^/]+$/, "/spike/sonde/:id"],
    [/^\/spike\/corpus\/[^/]+$/, "/spike/corpus/:size"],
    [/^\/appareils\/[^/]+\/retirer$/, "/appareils/:grantId/retirer"],
    [/^\/api\/auth\/.+$/, "/api/auth/*"],
  ];

// Receives the pathname only (never a query string) and returns a member of ROUTE_TEMPLATES.
export function routeTemplate(pathname: string): RouteTemplate {
  if (STATIC_TEMPLATES.has(pathname)) {
    return pathname as RouteTemplate;
  }
  for (const [pattern, template] of PARAMETRISED_TEMPLATES) {
    if (pattern.test(pathname)) {
      return template;
    }
  }
  return "other";
}
