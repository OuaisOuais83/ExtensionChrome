// Browser push subscriptions (plan 04.1-04, NOTIF-02): the only module that writes
// push_subscription. Every statement is scoped by user_id, except the endpoint move of an upsert
// (a browser keeps one subscription per endpoint: the account that enables notifications last
// owns it). Never logs an endpoint or a key.
//
// The endpoint is client-supplied and the Worker later POSTs to it: serviceOf is the allow-list
// that keeps that request on the four browser push services (SSRF, T-04.1-01).
import { z } from "zod";

export type PushService = "google" | "mozilla" | "apple" | "microsoft";

const MAX_ENDPOINT_LENGTH = 1024;

// Matches on the parsed URL hostname, by exact equality or a dot-prefixed suffix: never a
// substring test or a regex on the raw string (look-alike hosts such as
// fcm.googleapis.com.evil.test or evilfcm.googleapis.com must fail).
export function serviceOf(endpoint: string): PushService | null {
  if (endpoint.length > MAX_ENDPOINT_LENGTH) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  // An empty port is the default one (443 is normalised away by the parser).
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.port !== ""
  ) {
    return null;
  }
  const host = url.hostname;
  if (host === "fcm.googleapis.com") {
    return "google";
  }
  if (host === "updates.push.services.mozilla.com") {
    return "mozilla";
  }
  if (host === "web.push.apple.com" || host.endsWith(".push.apple.com")) {
    return "apple";
  }
  if (host.endsWith(".notify.windows.com")) {
    return "microsoft";
  }
  return null;
}

// PushSubscription.toJSON(): base64url keys without padding.
const BASE64URL = /^[A-Za-z0-9_-]+$/;

const SubscriptionSchema = z.strictObject({
  endpoint: z.string().min(1),
  expirationTime: z.number().finite().nullable().optional(),
  keys: z.strictObject({
    p256dh: z.string().length(87).regex(BASE64URL),
    auth: z.string().length(22).regex(BASE64URL),
  }),
});

export type SubscriptionJson = z.infer<typeof SubscriptionSchema>;

export type ParsedSubscription =
  | { ok: true; sub: SubscriptionJson; service: PushService }
  | { ok: false; reason: "endpoint" | "invalid" };

type ParsedOk = Extract<ParsedSubscription, { ok: true }>;

export async function parseSubscription(
  json: unknown,
): Promise<ParsedSubscription> {
  const checked = SubscriptionSchema.safeParse(json);
  if (!checked.success) {
    return { ok: false, reason: "invalid" };
  }
  const service = serviceOf(checked.data.endpoint);
  if (service === null) {
    return { ok: false, reason: "endpoint" };
  }
  return { ok: true, sub: checked.data, service };
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function newSubscriptionId(): string {
  return `psh_${base64Url(crypto.getRandomValues(new Uint8Array(16)))}`;
}

export interface UpsertResult {
  id: string;
  change: "created" | "updated" | "moved";
}

// One statement keyed on the UNIQUE endpoint. The change class comes from a read just before:
// a new endpoint inserts, an endpoint of the same user replaces its keys, an endpoint of another
// user moves to this one (research Pitfall 11).
export async function upsertSubscription(
  db: D1Database,
  userId: string,
  parsed: ParsedOk,
  now: number,
): Promise<UpsertResult> {
  const { sub, service } = parsed;
  const before = await db
    .prepare("SELECT user_id FROM push_subscription WHERE endpoint = ?1")
    .bind(sub.endpoint)
    .first<{ user_id: string }>();
  const expiresAt =
    typeof sub.expirationTime === "number"
      ? Math.trunc(sub.expirationTime)
      : null;
  const row = await db
    .prepare(
      `INSERT INTO push_subscription
         (id, user_id, endpoint, p256dh, auth, service, created_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT (endpoint) DO UPDATE SET
         user_id = excluded.user_id,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         service = excluded.service,
         expires_at = excluded.expires_at,
         failure_count = 0,
         last_failure_at = NULL
       RETURNING id`,
    )
    .bind(
      newSubscriptionId(),
      userId,
      sub.endpoint,
      sub.keys.p256dh,
      sub.keys.auth,
      service,
      now,
      expiresAt,
    )
    .first<{ id: string }>();
  if (!row) {
    throw new Error("subscription_not_written");
  }
  return {
    id: row.id,
    change:
      before === null
        ? "created"
        : before.user_id === userId
          ? "updated"
          : "moved",
  };
}

export interface SubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  service: PushService;
}

// Most recently successful first, never-succeeded last.
export async function listSubscriptions(
  db: D1Database,
  userId: string,
  limit: number,
): Promise<SubscriptionRow[]> {
  const rows = await db
    .prepare(
      `SELECT id, endpoint, p256dh, auth, service
         FROM push_subscription
        WHERE user_id = ?1
        ORDER BY last_success_at IS NULL, last_success_at DESC, created_at
        LIMIT ?2`,
    )
    .bind(userId, limit)
    .all<SubscriptionRow>();
  return rows.results;
}

export type PushOutcome =
  | "sent"
  | "gone"
  | "rejected"
  | "rate_limited"
  | "failed"
  | "timeout"
  | "too_large"
  | "endpoint_refused";

export interface OutcomeRecord {
  id: string;
  userId: string;
  outcome: PushOutcome;
}

// Every result of one dispatch in one batch: sent resets the failure count, gone deletes the
// subscription (the push service said it no longer exists), any other outcome counts a failure.
export async function recordOutcomes(
  db: D1Database,
  outcomes: readonly OutcomeRecord[],
  now: number,
): Promise<void> {
  if (outcomes.length === 0) {
    return;
  }
  await db.batch(
    outcomes.map(({ id, userId, outcome }) => {
      if (outcome === "sent") {
        return db
          .prepare(
            `UPDATE push_subscription
                SET last_success_at = ?3, failure_count = 0
              WHERE id = ?1 AND user_id = ?2`,
          )
          .bind(id, userId, now);
      }
      if (outcome === "gone") {
        return db
          .prepare(
            "DELETE FROM push_subscription WHERE id = ?1 AND user_id = ?2",
          )
          .bind(id, userId);
      }
      return db
        .prepare(
          `UPDATE push_subscription
              SET failure_count = failure_count + 1, last_failure_at = ?3
            WHERE id = ?1 AND user_id = ?2`,
        )
        .bind(id, userId, now);
    }),
  );
}
