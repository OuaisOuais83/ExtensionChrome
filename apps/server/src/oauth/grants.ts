// Lifetime of a connection and the D1 mirror of its grants (plan 02-07: AUTH-04, AUTH-05).
//
// OAUTH_KV holds the grants and tokens but is eventually consistent and cannot say when a
// Claude was last seen. connector_grant (D1, strongly consistent) mirrors each grant: created,
// last seen on a token refresh, revoked. Two places consult it, so a revocation does not wait
// for KV propagation: the token-exchange callback below (refresh) and the /mcp handler.
//
// Nothing here logs an identifier: events carry an outcome only.
import {
  OAuthError,
  type OAuthHelpers,
  type TokenExchangeCallbackOptions,
} from "@cloudflare/workers-oauth-provider";
import { GrantAgeSchema, GrantMetadataSchema } from "../auth/account.ts";
import { logEvent } from "../log.ts";
import type { AssistantKind } from "./assistant.ts";

// Research assumption A2 (reversible configuration, owner to confirm): a Claude that comes back
// after a day refreshes without a new consent, a connection that is used stays alive, and one
// that is never used for 90 days ends. The absolute cap forces a new consent once a year.
export const ACCESS_TOKEN_TTL = 3600;
export const REFRESH_TOKEN_TTL = 90 * 86400;
export const REFRESH_TOKEN_IDLE_TTL = 90 * 86400;
export const ABSOLUTE_GRANT_CAP_MS = 365 * 86400 * 1000;

// Rows shown on /appareils. Beyond it the page says so.
export const CONNECTED_CLAUDES_LIMIT = 50;

// The library draws a grant id of 16 characters from [A-Za-z0-9_-] (generateRandomString(16));
// a test pins this against unwrapToken. Anything else is not a grant id and never reaches D1.
const GRANT_ID = /^[A-Za-z0-9_-]{16}$/;
const MAX_LIST_PAGES = 5;
const KV_LIST_LIMIT = 1000;

export function isGrantId(value: string): boolean {
  return GRANT_ID.test(value);
}

// Access and refresh tokens are `{userId}:{grantId}:{secret}` (library type comment). The user id
// must be the one of the verified props, so a token cannot name a grant of another account.
export function grantIdFromToken(token: string, userId: string): string | null {
  const parts = token.split(":");
  if (parts.length !== 3) {
    return null;
  }
  const [tokenUser, grantId] = parts;
  if (tokenUser !== userId || grantId === undefined || !isGrantId(grantId)) {
    return null;
  }
  return grantId;
}

export type GrantState = "active" | "revoked" | "unknown";

// One prepared statement; a D1 failure propagates so each caller can map it to 503.
export async function checkGrantActive(
  db: D1Database,
  userId: string,
  grantId: string,
): Promise<GrantState> {
  const row = await db
    .prepare(
      "SELECT revoked_at FROM connector_grant WHERE grant_id = ?1 AND user_id = ?2",
    )
    .bind(grantId, userId)
    .first<{ revoked_at: number | null }>();
  if (!row) {
    return "unknown";
  }
  return row.revoked_at === null ? "active" : "revoked";
}

// A D1 failure must never read as a dead grant (invalid_grant makes the library delete it):
// the client is told to retry, the grant survives (research Pattern 6, T-02-40).
function unavailable(): OAuthError {
  return new OAuthError("temporarily_unavailable", {
    description: "Temporarily unavailable",
    statusCode: 503,
  });
}

function refused(outcome: "refused_revoked" | "refused_absolute_cap") {
  logEvent({
    event: "grant_refresh",
    grantType: "refresh_token",
    grantOutcome: outcome,
  });
  return new OAuthError("invalid_grant", { description: "Grant not found" });
}

// `tokenExchangeCallback` of the provider. Props are never changed (nothing is returned).
export async function onTokenExchange(
  options: Pick<
    TokenExchangeCallbackOptions<Env>,
    "grantType" | "userId" | "grantId" | "props" | "env"
  >,
): Promise<void> {
  const { grantType, userId, grantId, env } = options;
  const now = Date.now();

  if (grantType === "authorization_code") {
    try {
      await env.DB.prepare(
        "INSERT OR IGNORE INTO connector_grant (grant_id, user_id, created_at, last_seen_at) VALUES (?1, ?2, ?3, ?3)",
      )
        .bind(grantId, userId, now)
        .run();
    } catch {
      logEvent({
        event: "grant_refresh",
        grantType: "authorization_code",
        grantOutcome: "d1_unavailable",
      });
      throw unavailable();
    }
    logEvent({
      event: "grant_refresh",
      grantType: "authorization_code",
      grantOutcome: "recorded",
    });
    return;
  }

  if (grantType !== "refresh_token") {
    return;
  }

  // Absolute cap from the consent, independent of how often the Claude refreshes. The age is
  // read with a tolerant schema (phase-11 review F4): props written by another build (an unknown
  // key, a kind this build does not know) keep refreshing after a rollback. Only a real age proof
  // (a finite authorizedAt beyond the cap) revokes the grant. Props that cannot prove their age
  // fail closed without invalid_grant (the library would delete the grant) and revoke nothing:
  // the client is told to retry, so a roll-forward that can read them again finds the grant alive.
  const age = GrantAgeSchema.safeParse(options.props);
  const authorizedAt = age.success ? Date.parse(age.data.authorizedAt) : NaN;
  if (!Number.isFinite(authorizedAt)) {
    logEvent({
      event: "grant_refresh",
      grantType: "refresh_token",
      grantOutcome: "refused_unreadable_props",
    });
    throw unavailable();
  }
  if (now - authorizedAt > ABSOLUTE_GRANT_CAP_MS) {
    await markRevoked(env.DB, userId, grantId, now);
    throw refused("refused_absolute_cap");
  }

  let state: GrantState;
  try {
    state = await checkGrantActive(env.DB, userId, grantId);
  } catch {
    logEvent({
      event: "grant_refresh",
      grantType: "refresh_token",
      grantOutcome: "d1_unavailable",
    });
    throw unavailable();
  }
  if (state !== "active") {
    throw refused("refused_revoked");
  }

  try {
    await env.DB.prepare(
      "UPDATE connector_grant SET last_seen_at = ?3 WHERE grant_id = ?1 AND user_id = ?2 AND revoked_at IS NULL",
    )
      .bind(grantId, userId, now)
      .run();
  } catch {
    logEvent({
      event: "grant_refresh",
      grantType: "refresh_token",
      grantOutcome: "d1_unavailable",
    });
    throw unavailable();
  }
  logEvent({
    event: "grant_refresh",
    grantType: "refresh_token",
    grantOutcome: "refreshed",
  });
}

// Keeps the trace of a revocation (T-02-42). Best effort: the library deletes the grant anyway.
async function markRevoked(
  db: D1Database,
  userId: string,
  grantId: string,
  now: number,
): Promise<void> {
  try {
    await db
      .prepare(
        "UPDATE connector_grant SET revoked_at = ?3 WHERE grant_id = ?1 AND user_id = ?2 AND revoked_at IS NULL",
      )
      .bind(grantId, userId, now)
      .run();
  } catch {
    // The refusal still answers; the mirror row is only the audit trail.
  }
}

export interface ConnectedClaude {
  grantId: string;
  // Application name from the grant metadata (cut to 64 at write), « Application » if unreadable.
  client: string;
  surface: "hosted" | "local";
  // The client registered itself through DCR (its id is not an https URL of a CIMD document): its
  // name is declared by the client and never verified, whatever kind its redirect URI gives
  // (phase-11 review F1). The page says so on the row.
  declaredName: boolean;
  // The assistant the grant was given to (phase 11, G3). From the phase-11 review (F3) on, every
  // grant stores its kind, Claude's included. A grant without one was written before phase 11:
  // a local one keeps today's line (null); a hosted one reads as « claude » only when its stored
  // domain (the CIMD host) is exactly claude.ai or claude.com, else « legacy-unverified » (its
  // destination was never recorded). The name only labels the row, it decides nothing; the
  // model-facing words of a grant without a kind stay Claude's (props, src/mcp/handler.ts).
  assistant: AssistantKind | "legacy-unverified" | null;
  // Epoch milliseconds from the D1 mirror.
  createdAt: number;
  // Last token refresh; null when the Claude never refreshed since the connection.
  lastSeenAt: number | null;
}

// The CIMD hosts of Claude's client metadata document. Exact strings: the stored domain is the
// hostname the library verified, so a look-alike never matches.
const CLAUDE_DOMAINS: ReadonlySet<string> = new Set([
  "claude.ai",
  "claude.com",
]);

// A hosted grant written before phase 11 stored no kind and no redirect URI: only a domain of
// Claude proves it was a Claude grant (phase-11 review F3).
function legacyHostedKind(
  domain: string | undefined,
): "claude" | "legacy-unverified" {
  return domain !== undefined && CLAUDE_DOMAINS.has(domain)
    ? "claude"
    : "legacy-unverified";
}

interface MirrorRow {
  grant_id: string;
  created_at: number;
  last_seen_at: number;
  revoked_at: number | null;
}

// Every active connected Claude of the account, most recent activity first. A grant counts only
// when it exists in KV, has a mirror row (an authorization never exchanged for tokens is not a
// connected Claude) and that row is not revoked: D1 wins over KV that may lag (Pitfall 7).
async function activeClaudes(
  env: Pick<Env, "DB">,
  oauth: Pick<OAuthHelpers, "listUserGrants">,
  userId: string,
): Promise<ConnectedClaude[]> {
  const grants: Awaited<ReturnType<OAuthHelpers["listUserGrants"]>>["items"] =
    [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    const result = await oauth.listUserGrants(userId, {
      limit: KV_LIST_LIMIT,
      ...(cursor === undefined ? {} : { cursor }),
    });
    grants.push(...result.items);
    cursor = result.cursor;
    if (cursor === undefined) {
      break;
    }
  }

  const { results } = await env.DB.prepare(
    "SELECT grant_id, created_at, last_seen_at, revoked_at FROM connector_grant WHERE user_id = ?1",
  )
    .bind(userId)
    .all<MirrorRow>();
  const mirror = new Map(results.map((row) => [row.grant_id, row]));

  const claudes: ConnectedClaude[] = [];
  for (const grant of grants) {
    const row = mirror.get(grant.id);
    if (!row || row.revoked_at !== null) {
      continue;
    }
    const label = GrantMetadataSchema.safeParse(grant.metadata);
    const surface = label.success ? label.data.surface : "hosted";
    const stored = label.success ? label.data.assistant : undefined;
    claudes.push({
      grantId: grant.id,
      client: label.success ? label.data.client : "Application",
      surface,
      declaredName: !grant.clientId.startsWith("https://"),
      assistant:
        stored ??
        (surface === "local"
          ? null
          : legacyHostedKind(label.success ? label.data.domain : undefined)),
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at === row.created_at ? null : row.last_seen_at,
    });
  }
  claudes.sort(
    (a, b) =>
      (b.lastSeenAt ?? b.createdAt) - (a.lastSeenAt ?? a.createdAt) ||
      b.createdAt - a.createdAt,
  );
  return claudes;
}

export async function listConnectedClaudes(
  env: Pick<Env, "DB">,
  oauth: Pick<OAuthHelpers, "listUserGrants">,
  userId: string,
): Promise<{ items: ConnectedClaude[]; truncated: boolean }> {
  const all = await activeClaudes(env, oauth, userId);
  return {
    items: all.slice(0, CONNECTED_CLAUDES_LIMIT),
    truncated: all.length > CONNECTED_CLAUDES_LIMIT,
  };
}

// One grant of the account, for the confirmation page; null for anything that is not an active
// grant of this user (unknown, foreign, revoked, malformed id).
export async function findConnectedClaude(
  env: Pick<Env, "DB">,
  oauth: Pick<OAuthHelpers, "listUserGrants">,
  userId: string,
  grantId: string,
): Promise<ConnectedClaude | null> {
  if (!isGrantId(grantId)) {
    return null;
  }
  const all = await activeClaudes(env, oauth, userId);
  return all.find((claude) => claude.grantId === grantId) ?? null;
}

// `userId` is the session user, never a form field: the library keys grants by user, so another
// account's grant id cannot match (IDOR-safe by construction, T-02-37). D1 is written first, the
// strongly consistent cut-off, then the library deletes the grant and its tokens from KV.
export async function revokeConnectedClaude(
  env: Pick<Env, "DB">,
  oauth: Pick<OAuthHelpers, "listUserGrants" | "revokeGrant">,
  userId: string,
  grantId: string,
): Promise<"revoked" | "not_found"> {
  const found = await findConnectedClaude(env, oauth, userId, grantId);
  if (!found) {
    return "not_found";
  }
  await env.DB.prepare(
    "UPDATE connector_grant SET revoked_at = ?3 WHERE grant_id = ?1 AND user_id = ?2 AND revoked_at IS NULL",
  )
    .bind(grantId, userId, Date.now())
    .run();
  await oauth.revokeGrant(grantId, userId);
  logEvent({ event: "grant_revoked" });
  return "revoked";
}
