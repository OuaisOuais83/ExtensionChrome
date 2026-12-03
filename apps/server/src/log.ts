// The ONLY module allowed to call console. Everything that leaves the Worker as a log line
// goes through logEvent(), which accepts a strict whitelist of metadata fields and nothing
// else: no content, no query string, no identifier, no secret.
import { SKILL_RULES } from "@relay/shared";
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
//
// Phase 5 (plan 05-01) adds the whole seam of the sender's follow-up: five routes (/envois,
// /envois/:id, /envois/:id/:action, /contacts/:id, /contacts/:id/:action), three events
// (message_recall, contact_change, purge) and closed-enum or integer fields. Never an id, an
// e-mail, a size or any text in a phase-5 event: a count says how many rows, never which.
//
// Phase 6 (plan 06-02) adds the seam of the invitation by magic link: seven routes (/i/:token,
// /i/:token/:action, /invitation, /invitation-fermee, /premiers-pas/:id, /partager/:id,
// /partager/:id/retirer), four events (invitation_create, invitation_step, invitation_maintenance,
// invitation_config) and closed-enum or integer fields. Never a link token, a backup code, an
// invited address, a hint, an invitation or message id, or a name in a phase-6 event: the
// token-bearing paths fold into their template and a count says how many rows, never which.
//
// Phase 8 (plan 08-01) adds the reply to the send event: sendKind (brief | reply) and two refusal
// outcomes (refused_reply_unavailable, refused_reply_not_accepted). Closed enums only, never an
// id, a size or any text; the thread link and the reply text never reach a log line.
//
// Phase 9 (plan 09-01) adds the seam of the skill sharing: sendKind gains skill, five events
// (skill_share, skill_install, skill_zip, skill_withdraw, skill_removed), a closed skillRule enum
// (the rule codes of the validator and the web-only pas_skill_md), closed outcomes for each event,
// a surface (tool | web) and four route templates (/skills, /skills/envoyer, /skills/:id,
// /skills/:id/:action). Never a skill name, description, text, size, hash, install id or sender: a
// rule code says which rule refused, never which text.
//
// Phase 10 (plan 10-01) adds the seam of the brief comfort work (versions, send lists, actions,
// read once, templates): sendKind gains version, four events (list_change, list_send, read_once,
// action_progress) with closed outcomes and integer memberCount / sentCount, toolOutcome gains
// superseded, sendOutcome gains refused_version_unavailable, refused_version_identical and
// refused_option, and four route templates (/listes, /listes/:id, /listes/:id/:action,
// /briefs/nouveau). Never a list name, a template id, an action text, a brief text, a member
// address or an id: a count says how many, never which, and the list id folds into its template.
//
// Phase 11 (plan 11-01) adds the seam of the other assistants: a closed `assistant` field (claude,
// chatgpt, lechat, local, other, legacy) for the authorize_decision and mcp_request events and
// three route templates (/assistants, /assistants/chatgpt, /assistants/le-chat). Never a redirect
// URI, a host, a client name, a client id or a callback id: the kind says which family, never which
// client, and it is derived from the verified redirect host elsewhere.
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
  "/contacts/:id",
  "/contacts/:id/:action",
  "/invitations/:token",
  "/invitations/:token/:action",
  "/messages",
  "/messages/:id",
  "/messages/:id/:action",
  "/messages/:id/original.md",
  "/confirmer/:id",
  "/confirmer/:id/:action",
  "/envois-en-attente",
  "/envois",
  "/envois/:id",
  "/envois/:id/:action",
  "/notifications",
  "/notifications/:action",
  "/i/:token",
  "/i/:token/:action",
  "/invitation",
  "/invitation-fermee",
  "/premiers-pas/:id",
  "/partager/:id",
  "/partager/:id/retirer",
  "/apparence",
  "/mentions-legales",
  "/robots.txt",
  "/skills",
  "/skills/envoyer",
  "/skills/:id",
  "/skills/:id/:action",
  "/listes",
  "/listes/:id",
  "/listes/:id/:action",
  "/briefs/nouveau",
  "/assistants",
  "/assistants/chatgpt",
  "/assistants/le-chat",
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
    "message_recall",
    "contact_change",
    "purge",
    "invitation_create",
    "invitation_step",
    "invitation_maintenance",
    "invitation_config",
    "skill_share",
    "skill_install",
    "skill_zip",
    "skill_withdraw",
    "skill_removed",
    "list_change",
    "list_send",
    "read_once",
    "action_progress",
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
  // Phase 11 (plan 11-01): the assistant family of a grant. Closed enum, « legacy » for a grant
  // written before phase 11; never a host, a URL or a client name.
  assistant: z
    .enum(["claude", "chatgpt", "lechat", "local", "other", "legacy"])
    .optional(),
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
      // Phase-11 review F4: props that cannot prove their age; refused, nothing revoked.
      "refused_unreadable_props",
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
      "refused_reply_unavailable",
      "refused_reply_not_accepted",
      "refused_version_unavailable",
      "refused_version_identical",
      "refused_option",
      "failed",
    ])
    .optional(),
  // Phase 8 (plan 08-01): which kind of message a message_send event is about. Closed enum: never
  // an id, a size or any text.
  sendKind: z.enum(["brief", "reply", "skill", "version"]).optional(),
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
      "skill_withdrawn",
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
      "superseded",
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
  // Phase 5 (enums and counts only; never an id, an address, a size or a text).
  recallOutcome: z
    .enum([
      "recalled",
      "too_late",
      "already_closed",
      "not_found",
      "origin_refused",
    ])
    .optional(),
  contactChange: z.enum(["removed", "blocked", "unblocked"]).optional(),
  changeOutcome: z.enum(["changed", "unchanged", "origin_refused"]).optional(),
  purgeOutcome: z.enum(["ok", "partial"]).optional(),
  purgedMessages: z.number().int().nonnegative().optional(),
  expiredMessages: z.number().int().nonnegative().optional(),
  expiredRequests: z.number().int().nonnegative().optional(),
  retriedNotifications: z.number().int().nonnegative().optional(),
  rewrapped: z.number().int().nonnegative().optional(),
  remaining: z.number().int().nonnegative().optional(),
  orphaned: z.number().int().nonnegative().optional(),
  // Phase 6 (enums and counts only; never a token, a code, an address, a hint, an id or a name).
  inviteOutcome: z
    .enum([
      "created",
      "replay",
      "exists",
      "accepted_awaiting",
      "held",
      "exists_withheld",
      "cap_day",
      "cap_young",
      "cap_open",
      "service",
      "closed",
      "invalid_address",
      "own_address",
    ])
    .optional(),
  inviteStep: z
    .enum([
      "code_request",
      "claim",
      "decline",
      "report",
      "retire",
      "confirm",
      "sender_decline",
      "backup_code",
    ])
    .optional(),
  stepOutcome: z
    .enum(["changed", "unchanged", "origin_refused", "rate_limited"])
    .optional(),
  configProblem: z.enum(["flag_off", "legal_unresolved"]).optional(),
  expiredInvitations: z.number().int().nonnegative().optional(),
  erasedInvitations: z.number().int().nonnegative().optional(),
  purgedInvitations: z.number().int().nonnegative().optional(),
  purgedReports: z.number().int().nonnegative().optional(),
  // Phase 9 (closed enums only; never a skill name, text, size, hash, id or address).
  skillRule: z.enum([...SKILL_RULES, "pas_skill_md"]).optional(),
  skillShareOutcome: z
    .enum([
      "held",
      "refused_rule",
      "refused_contact",
      "refused_cap",
      "duplicate",
      "failed",
    ])
    .optional(),
  skillInstallOutcome: z
    .enum(["installed", "refused", "already_decided", "not_found", "failed"])
    .optional(),
  skillZipOutcome: z.enum(["served", "refused"]).optional(),
  skillWithdrawOutcome: z
    .enum(["withdrawn", "already_closed", "not_found"])
    .optional(),
  surface: z.enum(["tool", "web"]).optional(),
  // Phase 10 (closed enums and integer counts only; never a list name, a template id, an action
  // text, a member address or an id).
  listOutcome: z
    .enum([
      "created",
      "renamed",
      "members_set",
      "deleted",
      "refused_cap",
      "refused_name",
      "refused_member",
    ])
    .optional(),
  listSendOutcome: z
    .enum([
      "held",
      "confirmed",
      "partial",
      "refused_changed",
      "refused_capacity",
      "refused_empty",
      "refused_unknown",
    ])
    .optional(),
  memberCount: z.number().int().nonnegative().optional(),
  sentCount: z.number().int().nonnegative().optional(),
  readOnceOutcome: z.enum(["consumed", "already_read"]).optional(),
  progressOutcome: z.enum(["marked", "shared", "unshared"]).optional(),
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
  "/envois",
  "/notifications",
  "/invitation",
  "/invitation-fermee",
  "/apparence",
  "/mentions-legales",
  "/robots.txt",
  "/skills",
  "/skills/envoyer",
  "/listes",
  "/briefs/nouveau",
  "/assistants",
  "/assistants/chatgpt",
  "/assistants/le-chat",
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
    // Phase 5: the contact page of the viewer's own row (ct_ prefix), after the two fixed
    // /contacts/... families above so that they keep their names; the action form first.
    [/^\/contacts\/ct_[^/]+\/[^/]+$/, "/contacts/:id/:action"],
    [/^\/contacts\/ct_[^/]+$/, "/contacts/:id"],
    [/^\/invitations\/[^/]+\/[^/]+$/, "/invitations/:token/:action"],
    [/^\/invitations\/[^/]+$/, "/invitations/:token"],
    [/^\/messages\/[^/]+\/original\.md$/, "/messages/:id/original.md"],
    [/^\/messages\/[^/]+\/[^/]+$/, "/messages/:id/:action"],
    [/^\/messages\/[^/]+$/, "/messages/:id"],
    // Phase 4: every segment under /confirmer/ folds into a template, never a raw id.
    [/^\/confirmer\/[^/]+\/[^/]+$/, "/confirmer/:id/:action"],
    [/^\/confirmer\/[^/]+$/, "/confirmer/:id"],
    // Phase 5: the sender's pages; /envois-en-attente (phase 4) is a different first segment and
    // keeps its own static template.
    [/^\/envois\/[^/]+\/[^/]+$/, "/envois/:id/:action"],
    [/^\/envois\/[^/]+$/, "/envois/:id"],
    // Phase 04.1: exactly one segment after /notifications/ (rappels, abonnements, ...).
    [/^\/notifications\/[^/]+$/, "/notifications/:action"],
    // Phase 6: the token is anchored on 40 lowercase hex, an id on 32, so a path that only
    // resembles them stays in 'other'; the action form (its four words) comes first.
    [
      /^\/i\/[0-9a-f]{40}\/(?:code|accepter|refuser|signaler)$/,
      "/i/:token/:action",
    ],
    [/^\/i\/[0-9a-f]{40}$/, "/i/:token"],
    [/^\/premiers-pas\/[0-9a-f]{32}$/, "/premiers-pas/:id"],
    [/^\/partager\/[0-9a-f]{32}\/retirer$/, "/partager/:id/retirer"],
    [/^\/partager\/[0-9a-f]{32}$/, "/partager/:id"],
    // Phase 9: an installed skill is sk_ and 22 base64url characters; /skills/envoyer is a static
    // template and never matches the id form, and the action form comes first.
    [/^\/skills\/sk_[A-Za-z0-9_-]{22}\/[^/]+$/, "/skills/:id/:action"],
    [/^\/skills\/sk_[A-Za-z0-9_-]{22}$/, "/skills/:id"],
    // Phase 10: a send list is ls_ and 22 base64url characters; the action form comes first.
    [/^\/listes\/ls_[A-Za-z0-9_-]{22}\/[^/]+$/, "/listes/:id/:action"],
    [/^\/listes\/ls_[A-Za-z0-9_-]{22}$/, "/listes/:id"],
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
