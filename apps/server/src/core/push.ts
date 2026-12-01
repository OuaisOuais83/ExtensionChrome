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
import {
  listSubscriptions,
  type OutcomeRecord,
  type PushOutcome,
  recordOutcomes,
  type SubscriptionRow,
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
  };
}

const TTL_SECONDS = 86400;
const TIMEOUT_MS = 5000;

// One POST to the browser's push service. The status mapping is refined by the hardening task.
export async function sendPush(
  config: PushConfig,
  row: Pick<SubscriptionRow, "endpoint" | "p256dh" | "auth">,
  payload: ArrivalPayload,
  topic: string,
): Promise<PushOutcome> {
  try {
    const subscription = {
      endpoint: row.endpoint,
      expirationTime: null,
      keys: { p256dh: row.p256dh, auth: row.auth },
    };
    const { headers } = await vapidHeaders(subscription, config);
    const body = await encryptNotification(
      subscription,
      new TextEncoder().encode(JSON.stringify(payload)),
    );
    const response = await fetch(row.endpoint, {
      method: "POST",
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        authorization: headers.authorization,
        ttl: String(TTL_SECONDS),
        urgency: "high",
        topic,
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
      },
    });
    return response.status === 201 ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

interface ArrivalRow {
  recipient_id: string;
  sender_email: string;
}

// Subscriptions one dispatch contacts at most.
const MAX_FANOUT = 10;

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
      MAX_FANOUT,
    );
    if (subscriptions.length === 0) {
      return;
    }
    const payload = arrivalPayload(
      env.PRODUCT_NAME,
      message.sender_email,
      messageId,
    );
    const outcomes: OutcomeRecord[] = [];
    for (const row of subscriptions) {
      const outcome = await sendPush(config, row, payload, "arrivee");
      outcomes.push({ id: row.id, userId: message.recipient_id, outcome });
      logEvent({
        event: "push_send",
        pushKind: "arrivee",
        pushService: row.service,
        pushOutcome: outcome,
      });
    }
    await recordOutcomes(env.DB, outcomes, Date.now());
  } catch {
    // Best effort: the e-mail is the safety net and the send already answered.
  }
}
