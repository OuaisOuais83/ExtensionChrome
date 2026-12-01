// The ONLY module allowed to call console. Everything that leaves the Worker as a log line
// goes through logEvent(), which accepts a strict whitelist of metadata fields and nothing
// else: no content, no query string, no identifier, no secret.
import { z } from "zod";
import { emitAllowed } from "./console-guard.ts";

// Single source for the route enum and the matcher below. The seam is complete for phases 2 and
// 3 (sign-in, install, devices, contacts, invitations, messages, pending-send confirmation and the Better Auth endpoints):
// a later phase adds its own routes here and in routeTemplate(), nowhere else. Parametrised
// segments (grant id, invitation token, display ticket, request id, message id, Better Auth
// sub-path) are folded into the template and never reach a log line. Never log an e-mail, a
// name, a token, a ticket, a message or invitation id, or any brief text.
//
// Phase 04.1 (plan 04.1-01) adds the whole seam of the notification work: two routes, four events
// (reminder_pref, push_send, push_subscription, push_cleanup) and closed-enum fields. Never an
// endpoint, a push key, an e-mail, a subscription or message id, or a push-service response body
// in any phase-04.1 event: the later plans of the phase log through this seam and do not edit it.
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
  "/contacts",
  "/contacts/invitations",
  "/contacts/invitations/lien/:ticket",
  "/contacts/demandes/:id",
  "/contacts/demandes/:id/:action",
  "/invitations/:token",
  "/invitations/:token/:action",
  "/messages",
  "/messages/:id",
  "/messages/:id/:action",
  "/messages/:id/original.md",
  "/confirmer/:id",
  "/confirmer/:id/:action",
  "/envois-en-attente",
  "/notifications",
  "/notifications/:action",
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
    "message_send",
    "message_decision",
    "contact_step",
    "notification",
    "vault_rewrap",
    "console_suppressed",
    "tool_outcome",
    "rate_limit",
    "pending_decision",
    "reminder_pref",
    "push_send",
    "push_subscription",
    "push_cleanup",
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
  decision: z
    .enum(["approve", "deny", "account_changed", "no_session"])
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
  sendOutcome: z
    .enum([
      "sent",
      "duplicate",
      "refused_unknown",
      "refused_ambiguous",
      "refused_invalid",
      "refused_conflict",
      "refused_account",
      "failed",
    ])
    .optional(),
  messageDecision: z
    .enum(["accepted", "refused", "already_decided"])
    .optional(),
  contactStep: z
    .enum([
      "invitation_created",
      "invitation_displayed",
      "invitation_display_refused",
      "invitation_accepted",
      "invitation_declined",
      "request_confirmed",
      "request_rejected",
      "rate_limited",
      "cap_reached",
    ])
    .optional(),
  notifyKind: z
    .enum([
      "message_received",
      "contact_request",
      "contact_confirmed",
      "send_pending",
    ])
    .optional(),
  notifyOutcome: z.enum(["queued", "suppressed", "sent", "failed"]).optional(),
  // Phase 4 (closed enums only, never a count, an id, an address or a size).
  toolOutcome: z
    .enum([
      "ok",
      "refused",
      "failed",
      "not_found",
      "not_accepted",
      "page_out_of_range",
      "taint_failed",
      "held",
      "held_existing",
      "replayed",
      "limited",
    ])
    .optional(),
  limitCode: z
    .enum([
      "limite_appels",
      "limite_envois_heure",
      "limite_envois_jour",
      "limite_destinataires_jour",
      "limite_destinataire",
      "limite_en_attente_destinataire",
      "limite_attentes",
      "limite_demandes_heure",
    ])
    .optional(),
  pendingDecision: z
    .enum([
      "confirmed",
      "duplicate",
      "cancelled",
      "expired",
      "already_decided",
      "refused_cap",
      "recipient_invalid",
      "content_mismatch",
      "origin_refused",
      "not_found",
    ])
    .optional(),
  // Phase 04.1 (enums and one integer only; never an endpoint, a key, an id or an address).
  // Carried by the tool_outcome line: whether the count line was appended to the answer.
  reminderLine: z.enum(["shown", "failed"]).optional(),
  reminderChange: z
    .enum([
      "off",
      "on",
      "unchanged",
      "off_refused_tainted",
      "off_refused_unreadable",
    ])
    .optional(),
  reminderVia: z.enum(["claude", "web"]).optional(),
  pushKind: z.enum(["arrivee", "essai"]).optional(),
  pushService: z.enum(["google", "mozilla", "apple", "microsoft"]).optional(),
  pushOutcome: z
    .enum([
      "sent",
      "gone",
      "rejected",
      "rate_limited",
      "failed",
      "timeout",
      "too_large",
      "endpoint_refused",
      "not_configured",
    ])
    .optional(),
  subscriptionChange: z
    .enum([
      "created",
      "updated",
      "moved",
      "replaced",
      "refused_endpoint",
      "refused_invalid",
      "refused_rate",
      "deleted",
      "deleted_all",
      "unbound_signout",
      "origin_refused",
    ])
    .optional(),
  purgedSubscriptions: z.number().int().nonnegative().optional(),
  rewrapped: z.number().int().nonnegative().optional(),
  remaining: z.number().int().nonnegative().optional(),
  orphaned: z.number().int().nonnegative().optional(),
  consoleLevel: z
    .enum(["log", "info", "warn", "error", "debug", "trace", "dir", "table"])
    .optional(),
});

export type LogEvent = z.input<typeof LogEventSchema>;

export function logEvent(event: LogEvent): void {
  const parsed = LogEventSchema.safeParse(event);
  // emitAllowed is the only path that passes the console guard (src/console-guard.ts).
  if (parsed.success) {
    emitAllowed(() => console.log(JSON.stringify(parsed.data)));
  } else {
    // Never echo the rejected payload or the validation issues: they may carry content.
    emitAllowed(() => console.log('{"event":"log_rejected"}'));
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
  "/contacts",
  "/contacts/invitations",
  "/messages",
  "/envois-en-attente",
  "/notifications",
]);

const PARAMETRISED_TEMPLATES: ReadonlyArray<readonly [RegExp, RouteTemplate]> =
  [
    [/^\/p\/[^/]+$/, "/p/:file"],
    [/^\/spike\/sonde\/[^/]+$/, "/spike/sonde/:id"],
    [/^\/spike\/corpus\/[^/]+$/, "/spike/corpus/:size"],
    [/^\/appareils\/[^/]+\/retirer$/, "/appareils/:grantId/retirer"],
    [/^\/api\/auth\/.+$/, "/api/auth/*"],
    // Most specific first: the first match wins.
    [
      /^\/contacts\/invitations\/lien\/[^/]+$/,
      "/contacts/invitations/lien/:ticket",
    ],
    [/^\/contacts\/demandes\/[^/]+\/[^/]+$/, "/contacts/demandes/:id/:action"],
    [/^\/contacts\/demandes\/[^/]+$/, "/contacts/demandes/:id"],
    [/^\/invitations\/[^/]+\/[^/]+$/, "/invitations/:token/:action"],
    [/^\/invitations\/[^/]+$/, "/invitations/:token"],
    [/^\/messages\/[^/]+\/original\.md$/, "/messages/:id/original.md"],
    [/^\/messages\/[^/]+\/[^/]+$/, "/messages/:id/:action"],
    [/^\/messages\/[^/]+$/, "/messages/:id"],
    // Phase 4: every segment under /confirmer/ folds into a template, never a raw id.
    [/^\/confirmer\/[^/]+\/[^/]+$/, "/confirmer/:id/:action"],
    [/^\/confirmer\/[^/]+$/, "/confirmer/:id"],
    // Phase 04.1: exactly one segment after /notifications/ (rappels, abonnements, ...).
    [/^\/notifications\/[^/]+$/, "/notifications/:action"],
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
