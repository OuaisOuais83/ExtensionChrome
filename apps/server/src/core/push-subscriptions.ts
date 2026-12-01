// Browser push subscriptions (plan 04.1-04, NOTIF-02): the only module that writes
// push_subscription. Every statement is scoped by user_id, except the endpoint move of an upsert
// (a browser keeps one subscription per endpoint: the account that enables notifications last
// owns it). Never logs an endpoint or a key.
//
// The endpoint is client-supplied and the Worker later POSTs to it: serviceOf is the allow-list
// that keeps that request on the four browser push services (SSRF, T-04.1-01).
import { z } from "zod";
import { LIMITS } from "./policy/limits.ts";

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

function decodeBase64Url(text: string): Uint8Array {
  const standard = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(standard + "=".repeat((4 - (standard.length % 4)) % 4));
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    out[index] = binary.charCodeAt(index);
  }
  return out;
}

// What a browser holds: p256dh is a 65-byte uncompressed P-256 point that imports as one, auth a
// 16-byte secret. A value that fails here could never be encrypted to, so it is refused at write.
async function keysAreValid(keys: {
  p256dh: string;
  auth: string;
}): Promise<boolean> {
  try {
    const point = decodeBase64Url(keys.p256dh);
    if (point.length !== 65 || point[0] !== 0x04) {
      return false;
    }
    if (decodeBase64Url(keys.auth).length !== 16) {
      return false;
    }
    await crypto.subtle.importKey(
      "raw",
      point,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      [],
    );
    return true;
  } catch {
    return false;
  }
}

export async function parseSubscription(
  json: unknown,
): Promise<ParsedSubscription> {
  const checked = SubscriptionSchema.safeParse(json);
  if (!checked.success || !(await keysAreValid(checked.data.keys))) {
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
  change: "created" | "updated" | "moved" | "replaced";
}

// One batch, two statements, in this order:
//   1. when this user already holds the maximum and the endpoint is not one of theirs, delete
//      their least recently successful row (never-succeeded rows first, then oldest success);
//   2. the upsert keyed on the UNIQUE endpoint, written only when the endpoint is the user's own
//      or the user is under the cap. D1 serialises writes, so two racing subscriptions cannot
//      both take the last slot, and a moved endpoint cannot push a full account over the cap.
// The change class comes from a read just before (created, updated, moved) and from the delete
// (replaced). A new endpoint inserts, an endpoint of the same user replaces its keys, an endpoint
// of another user moves to this one (research Pitfall 11).
export async function upsertSubscription(
  db: D1Database,
  userId: string,
  parsed: ParsedOk,
  now: number,
): Promise<UpsertResult> {
  const { sub, service } = parsed;
  const limit = LIMITS.pushSubscriptionsPerUser;
  const before = await db
    .prepare("SELECT user_id FROM push_subscription WHERE endpoint = ?1")
    .bind(sub.endpoint)
    .first<{ user_id: string }>();
  const expiresAt =
    typeof sub.expirationTime === "number"
      ? Math.trunc(sub.expirationTime)
      : null;
  const evict = db
    .prepare(
      `DELETE FROM push_subscription
        WHERE id = (SELECT id FROM push_subscription
                     WHERE user_id = ?1
                     ORDER BY last_success_at IS NOT NULL, last_success_at, created_at
                     LIMIT 1)
          AND NOT EXISTS (SELECT 1 FROM push_subscription
                           WHERE endpoint = ?2 AND user_id = ?1)
          AND (SELECT count(*) FROM push_subscription WHERE user_id = ?1) >= ?3
       RETURNING id`,
    )
    .bind(userId, sub.endpoint, limit);
  const write = db
    .prepare(
      `INSERT INTO push_subscription
         (id, user_id, endpoint, p256dh, auth, service, created_at, expires_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
        WHERE EXISTS (SELECT 1 FROM push_subscription WHERE endpoint = ?3 AND user_id = ?2)
           OR (SELECT count(*) FROM push_subscription WHERE user_id = ?2) < ?9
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
      limit,
    );
  const [evicted, written] = await db.batch<{ id: string }>([evict, write]);
  const row = written?.results[0];
  if (!row) {
    throw new Error("subscription_not_written");
  }
  if ((evicted?.results.length ?? 0) > 0) {
    return { id: row.id, change: "replaced" };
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

// One row of this user, by id; never another user's (the id may come from a cookie).
export async function getSubscriptionForUser(
  db: D1Database,
  userId: string,
  id: string,
): Promise<SubscriptionRow | null> {
  return db
    .prepare(
      `SELECT id, endpoint, p256dh, auth, service
         FROM push_subscription
        WHERE id = ?1 AND user_id = ?2`,
    )
    .bind(id, userId)
    .first<SubscriptionRow>();
}

// What the settings page shows of a browser: the allow-listed service, never an endpoint or a key.
export interface BrowserRow {
  id: string;
  service: PushService;
  createdAt: number;
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
}

// The user's browsers for the page, oldest first (at most the per-user cap).
export async function listBrowsers(
  db: D1Database,
  userId: string,
): Promise<BrowserRow[]> {
  const rows = await db
    .prepare(
      `SELECT id, service, created_at AS createdAt,
              last_success_at AS lastSuccessAt, last_failure_at AS lastFailureAt
         FROM push_subscription
        WHERE user_id = ?1
        ORDER BY created_at, id
        LIMIT ?2`,
    )
    .bind(userId, LIMITS.pushSubscriptionsPerUser)
    .all<BrowserRow>();
  return rows.results;
}

// Deletes one row of this user. True when a row was removed.
export async function deleteSubscription(
  db: D1Database,
  userId: string,
  id: string,
): Promise<boolean> {
  const result = await db
    .prepare("DELETE FROM push_subscription WHERE id = ?1 AND user_id = ?2")
    .bind(id, userId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

// Deletes every row of this user (the global switch). Returns how many were removed.
export async function deleteAllSubscriptions(
  db: D1Database,
  userId: string,
): Promise<number> {
  const result = await db
    .prepare("DELETE FROM push_subscription WHERE user_id = ?1")
    .bind(userId)
    .run();
  return result.meta.changes ?? 0;
}

// Decision N14: a subscription that failed this many sends in a row is given up.
export const PURGE_FAILURE_COUNT = 5;
const PURGE_BATCH = 500;

// The hourly purge: rows past the expirationTime the browser announced and rows that keep failing,
// at most 500 per run (selected by rowid) so that one run stays small. Returns the number deleted.
export async function purgeSubscriptions(
  db: D1Database,
  now: number,
): Promise<number> {
  const result = await db
    .prepare(
      `DELETE FROM push_subscription
        WHERE rowid IN (SELECT rowid FROM push_subscription
                         WHERE (expires_at IS NOT NULL AND expires_at <= ?1)
                            OR failure_count >= ?2
                         LIMIT ?3)`,
    )
    .bind(now, PURGE_FAILURE_COUNT, PURGE_BATCH)
    .run();
  return result.meta.changes ?? 0;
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
