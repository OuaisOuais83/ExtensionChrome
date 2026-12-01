// Web Push for an arrived brief (plan 04.1-04, NOTIF-02). The push is a courtesy beside the arrival
// e-mail, which stays the safety net: one attempt per subscription, no retry, no outbox row, and
// nothing here can change the answer of the tool that sent the brief.
//
// The payload is minimised to the verified sender e-mail and the message id, authored here (never
// the brief's title, size or text, never the sender's display name), encrypted to the browser keys
// (RFC 8291, aes128gcm) and padded to one full record by the library, so the push service sees
// neither the content nor its length. Never throws; never logs an endpoint, a key, an e-mail or a
// push-service response.
import { encryptNotification, vapidHeaders } from "@block65/webcrypto-web-push";
import { logEvent } from "../log.ts";
import { openInClaudePhrase } from "./claude-link.ts";
import { LIMITS } from "./policy/limits.ts";
import {
  getSubscriptionForUser,
  listSubscriptions,
  type OutcomeRecord,
  type PushOutcome,
  type PushService,
  purgeSubscriptions,
  recordOutcomes,
  type SubscriptionRow,
  serviceOf,
} from "./push-subscriptions.ts";

// RFC 8292: the VAPID key pair and the contact. The public key is the 65-byte uncompressed P-256
// point (87 base64url characters), the private one the JWK `d` (43 base64url characters).
export interface PushConfig {
  subject: string;
  publicKey: string;
  privateKey: string;
}

const PUBLIC_KEY_SHAPE = /^[A-Za-z0-9_-]{87}$/;
const PRIVATE_KEY_SHAPE = /^[A-Za-z0-9_-]{43}$/;

// null when a value is missing or malformed: nothing is then attempted (decision N10).
export function pushConfig(env: {
  VAPID_SUBJECT?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
}): PushConfig | null {
  const { VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = env;
  if (
    typeof VAPID_SUBJECT !== "string" ||
    VAPID_SUBJECT === "" ||
    typeof VAPID_PUBLIC_KEY !== "string" ||
    !PUBLIC_KEY_SHAPE.test(VAPID_PUBLIC_KEY) ||
    typeof VAPID_PRIVATE_KEY !== "string" ||
    !PRIVATE_KEY_SHAPE.test(VAPID_PRIVATE_KEY)
  ) {
    return null;
  }
  return {
    subject: VAPID_SUBJECT,
    publicKey: VAPID_PUBLIC_KEY,
    privateKey: VAPID_PRIVATE_KEY,
  };
}

export interface ArrivalPayload {
  v: 1;
  type: "arrivee";
  id: string;
  title: string;
  body: string;
  // The fixed phrase of the « Ouvrir dans Claude » action (see claude-link.ts), nothing else.
  ask: string;
}

// The service worker shows nothing when title or body exceed its own caps (UI-SPEC P51).
const TITLE_MAX = 80;
const BODY_MAX = 300;

// Plain spaces, no typographic helper: the text is read by the operating system, not a page.
export function arrivalPayload(
  productName: string,
  senderEmail: string,
  messageId: string,
): ArrivalPayload {
  const title = `Nouveau message sur ${productName}`;
  const full = `De ${senderEmail} (adresse vérifiée par ${productName}).`;
  return {
    v: 1,
    type: "arrivee",
    id: messageId,
    title: title.length <= TITLE_MAX ? title : productName.slice(0, TITLE_MAX),
    body: full.length <= BODY_MAX ? full : `De ${senderEmail}.`,
    ask: openInClaudePhrase(productName),
  };
}

// The test notification of the settings page (UI-SPEC P51, D85): no id, the click opens the page.
export interface TestPayload {
  v: 1;
  type: "essai";
  title: string;
  body: string;
}

export function testPayload(productName: string): TestPayload {
  const title = `Essai des notifications ${productName}`;
  return {
    v: 1,
    type: "essai",
    title: title.length <= TITLE_MAX ? title : productName.slice(0, TITLE_MAX),
    body: "Les notifications fonctionnent sur ce navigateur. Elles indiquent seulement l'adresse vérifiée de l'expéditeur, jamais le texte.",
  };
}

const TTL_SECONDS = 86400;
const TIMEOUT_MS = 5000;

// The library signs a 12-hour JWT per call, and Apple asks not to refresh it more than once an
// hour (research Pitfall 9): the authorization header is kept per push-service origin (the JWT
// audience) for 11 hours, in isolate memory. A separate isolate signs its own.
const VAPID_REUSE_MS = 11 * 3600 * 1000;
const vapidCache = new Map<string, { authorization: string; until: number }>();

// Test hook: forget every cached authorization.
export function clearVapidCache(): void {
  vapidCache.clear();
}

type PushSubscriptionInput = Parameters<typeof vapidHeaders>[0];

async function cachedAuthorization(
  config: PushConfig,
  subscription: PushSubscriptionInput,
): Promise<string> {
  const origin = new URL(subscription.endpoint).origin;
  // The public key is part of the key: a rotated pair never reuses the old signature.
  const key = `${origin}|${config.publicKey}`;
  const now = Date.now();
  const hit = vapidCache.get(key);
  if (hit && hit.until > now) {
    return hit.authorization;
  }
  const { headers } = await vapidHeaders(subscription, config);
  vapidCache.set(key, {
    authorization: headers.authorization,
    until: now + VAPID_REUSE_MS,
  });
  return headers.authorization;
}

// What a push service's status says about the subscription (RFC 8030, Apple's error table):
// 404 and 410 mean it no longer exists; everything else that is not a 201 is counted as a failure.
function outcomeOfStatus(status: number): PushOutcome {
  if (status === 201) {
    return "sent";
  }
  if (status === 404 || status === 410) {
    return "gone";
  }
  if (status === 413) {
    return "too_large";
  }
  if (status === 429) {
    return "rate_limited";
  }
  if (status === 400 || status === 403) {
    return "rejected";
  }
  return "failed";
}

// One POST to the browser's push service. The endpoint is re-checked against the allow-list right
// before the request (a row written by any other path never reaches fetch), redirects are not
// followed, the request is bounded to 5 seconds, and the answer's body is never read.
export async function sendPush(
  config: PushConfig,
  row: Pick<SubscriptionRow, "endpoint" | "p256dh" | "auth">,
  payload: ArrivalPayload | TestPayload,
  topic: string,
): Promise<PushOutcome> {
  if (serviceOf(row.endpoint) === null) {
    return "endpoint_refused";
  }
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const subscription = {
      endpoint: row.endpoint,
      expirationTime: null,
      keys: { p256dh: row.p256dh, auth: row.auth },
    };
    const authorization = await cachedAuthorization(config, subscription);
    const body = await encryptNotification(
      subscription,
      new TextEncoder().encode(JSON.stringify(payload)),
    );
    const response = await fetch(row.endpoint, {
      method: "POST",
      body,
      redirect: "manual",
      signal,
      headers: {
        authorization,
        ttl: String(TTL_SECONDS),
        urgency: "high",
        topic,
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
      },
    });
    // Release the connection without reading anything the push service wrote.
    try {
      await response.body?.cancel();
    } catch {
      // Nothing to do: the answer is already decided by its status.
    }
    return outcomeOfStatus(response.status);
  } catch {
    return signal.aborted ? "timeout" : "failed";
  }
}

interface ArrivalRow {
  recipient_id: string;
  sender_email: string;
}

export async function dispatchArrivalPush(
  env: Env,
  messageId: string,
): Promise<void> {
  try {
    const config = pushConfig(env);
    if (config === null) {
      logEvent({
        event: "push_send",
        pushKind: "arrivee",
        pushOutcome: "not_configured",
      });
      return;
    }
    const now = Date.now();
    // Only what the notice names is read: the sender's verified address and the recipient. A
    // message refused, recalled, expired or purged since the commit is not announced.
    const message = await env.DB.prepare(
      `SELECT m.recipient_id AS recipient_id, s.email AS sender_email
         FROM message m
         JOIN "user" s ON s.id = m.sender_id
        WHERE m.id = ?1 AND m.state = 'delivered'
          AND m.expires_at > ?2 AND m.ciphertext IS NOT NULL`,
    )
      .bind(messageId, now)
      .first<ArrivalRow>();
    if (!message) {
      return;
    }
    const subscriptions = await listSubscriptions(
      env.DB,
      message.recipient_id,
      LIMITS.pushSubscriptionsPerUser,
    );
    if (subscriptions.length === 0) {
      return;
    }
    const payload = arrivalPayload(
      env.PRODUCT_NAME,
      message.sender_email,
      messageId,
    );
    const settled = await Promise.allSettled(
      subscriptions.map((row) => sendPush(config, row, payload, "arrivee")),
    );
    const outcomes: OutcomeRecord[] = [];
    subscriptions.forEach((row, index) => {
      const result = settled[index];
      const outcome: PushOutcome =
        result?.status === "fulfilled" ? result.value : "failed";
      outcomes.push({ id: row.id, userId: message.recipient_id, outcome });
      // The service is the allow-listed one of the endpoint, never a stored label.
      const service: PushService | null =
        outcome === "endpoint_refused" ? null : serviceOf(row.endpoint);
      logEvent({
        event: "push_send",
        pushKind: "arrivee",
        ...(service === null ? {} : { pushService: service }),
        pushOutcome: outcome,
      });
    });
    await recordOutcomes(env.DB, outcomes, Date.now());
  } catch {
    // Best effort: the e-mail is the safety net and the send already answered.
  }
}

export type TestPushResult =
  | "sent"
  | "gone"
  | "failed"
  | "not_found"
  | "not_configured";

// One awaited test push to one subscription of this user (never another user's: the lookup is
// scoped by the user). One attempt, Topic essai, the outcome recorded like any other. Never throws.
export async function sendTestPush(
  env: Env,
  userId: string,
  subscriptionId: string,
  _now: number,
): Promise<TestPushResult> {
  try {
    const row = await getSubscriptionForUser(env.DB, userId, subscriptionId);
    if (row === null) {
      return "not_found";
    }
    const config = pushConfig(env);
    if (config === null) {
      logEvent({
        event: "push_send",
        pushKind: "essai",
        pushOutcome: "not_configured",
      });
      return "not_configured";
    }
    const outcome = await sendPush(
      config,
      row,
      testPayload(env.PRODUCT_NAME),
      "essai",
    );
    const service: PushService | null =
      outcome === "endpoint_refused" ? null : serviceOf(row.endpoint);
    logEvent({
      event: "push_send",
      pushKind: "essai",
      ...(service === null ? {} : { pushService: service }),
      pushOutcome: outcome,
    });
    await recordOutcomes(env.DB, [{ id: row.id, userId, outcome }], Date.now());
    return outcome === "sent" ? "sent" : outcome === "gone" ? "gone" : "failed";
  } catch {
    return "failed";
  }
}

// The hourly purge of the subscriptions that can no longer receive: one line, the count only.
export async function runPushMaintenance(
  db: D1Database,
  now: number,
): Promise<void> {
  const purged = await purgeSubscriptions(db, now);
  logEvent({ event: "push_cleanup", purgedSubscriptions: purged });
}
