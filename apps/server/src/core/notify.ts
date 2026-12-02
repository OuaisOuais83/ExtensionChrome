// The notification outbox (plan 03-05, RECV-01). A notification is a row written in the same D1
// batch as the thing it announces, and sent after the tool has answered: the e-mail is a
// courtesy, the page is the source of truth, so a failing provider can never fail a send.
//
// The row holds no address and no text: the addresses are read from "user" when the mail goes
// out. Its state says what happened: pending (to send), sending (claimed), sent, failed (error
// class only, never the provider's words) or suppressed (throttled: the message stays delivered).
import {
  buildContactConfirmedMail,
  buildContactRequestMail,
  buildMessageReceivedMail,
  buildSendPendingMail,
  buildSkillWithdrawnMail,
} from "../email/notifications.ts";
import { type EmailTransport, selectSender } from "../email/sender.ts";
import { logEvent } from "../log.ts";
import { invitationForRequest } from "./invite/sender.ts";

export type NotificationKind =
  | "message_received"
  | "contact_request"
  | "contact_confirmed"
  | "send_pending"
  | "skill_withdrawn";

export type NotificationState =
  | "pending"
  | "sending"
  | "sent"
  | "failed"
  | "suppressed";

export interface NotificationRef {
  id: string;
  state: NotificationState;
}

// Decision A9: one message_received e-mail per sender and recipient per 10 minutes, and at most
// ten per recipient per hour. The contact kinds are never throttled (UI-SPEC P17). A held send
// (plan 04-09, UI-SPEC D33) is announced at most once per 10 minutes per user.
const PAIR_WINDOW_MS = 10 * 60 * 1000;
const PENDING_WINDOW_MS = 10 * 60 * 1000;
const HOUR_WINDOW_MS = 60 * 60 * 1000;
const HOURLY_CAP = 10;

const encoder = new TextEncoder();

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

// Deterministic: a repeat of the same event maps to the same row (PRIMARY KEY and UNIQUE
// (kind, ref_id)), which is what makes a duplicate send add nothing.
export async function notificationId(
  kind: NotificationKind,
  refId: string,
): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      encoder.encode(`relay/ntf/v1|${kind}|${refId}`),
    ),
  );
  return `ntf_${base64Url(digest).slice(0, 22)}`;
}

export interface NotificationArgs {
  id: string;
  kind: NotificationKind;
  refId: string;
  userId: string;
  actorId: string | null;
  now: number;
}

// One INSERT ... SELECT, meant to be appended to the batch of the event it announces. The state
// is computed here, inside the statement, so that two sends racing each other see each other's
// rows. The WHERE EXISTS on the referenced row means an ignored parent never leaves a
// notification behind: a message for message_received; an open held request of the same user
// (and no actor: the service is the author) for send_pending; for the contact kinds the
// invitation must be in the very state the e-mail reports (claimed by the actor for
// contact_request, and not silenced: a claim by a person the inviter blocked is never announced;
// confirmed for the invitee by the actor for contact_confirmed), so an e-mail never announces a
// change that did not happen. A skill withdrawal (plan 09-09, B2) is keyed by the message id: its row
// is written only when the install of that message, owned by the notified user and sent by the actor,
// was marked withdrawn at this very instant (?6) and still holds (neither removed nor replaced), so
// only the batch that withdrew it leaves the row behind.
export function notificationStatement(
  db: D1Database,
  args: NotificationArgs,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR IGNORE INTO notification
         (id, kind, ref_id, user_id, actor_id, state, attempts, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5,
         CASE WHEN ?2 = 'message_received' AND (
             EXISTS (SELECT 1 FROM notification
                      WHERE kind = ?2 AND user_id = ?4 AND actor_id IS ?5
                        AND state IN ('pending', 'sending', 'sent')
                        AND created_at > ?6 - ${PAIR_WINDOW_MS})
             OR (SELECT count(*) FROM notification
                  WHERE kind = ?2 AND user_id = ?4
                    AND state IN ('pending', 'sending', 'sent')
                    AND created_at > ?6 - ${HOUR_WINDOW_MS}) >= ${HOURLY_CAP}
           ) THEN 'suppressed'
         WHEN ?2 = 'send_pending' AND EXISTS (
             SELECT 1 FROM notification
              WHERE kind = ?2 AND user_id = ?4
                AND state IN ('pending', 'sending', 'sent')
                AND created_at > ?6 - ${PENDING_WINDOW_MS}
           ) THEN 'suppressed'
         ELSE 'pending' END,
         0, ?6
        WHERE (?2 = 'message_received'
                 AND EXISTS (SELECT 1 FROM message WHERE id = ?3))
           OR (?2 = 'send_pending' AND ?5 IS NULL
                 AND EXISTS (SELECT 1 FROM pending_send
                              WHERE id = ?3 AND user_id = ?4 AND status = 'pending'))
           OR (?2 = 'contact_request'
                 AND EXISTS (SELECT 1 FROM contact_invitation
                              WHERE id = ?3 AND state = 'claimed'
                                AND silenced_at IS NULL
                                AND inviter_id = ?4 AND invitee_id IS ?5))
           OR (?2 = 'contact_confirmed'
                 AND EXISTS (SELECT 1 FROM contact_invitation
                              WHERE id = ?3 AND state = 'confirmed'
                                AND invitee_id = ?4 AND inviter_id IS ?5))
           OR (?2 = 'skill_withdrawn' AND ?5 IS NOT NULL
                 AND EXISTS (SELECT 1 FROM skill_install i
                              WHERE i.message_id = ?3 AND i.user_id = ?4 AND i.sender_id = ?5
                                AND i.withdrawn_at = ?6
                                AND i.removed_at IS NULL AND i.replaced_at IS NULL))`,
    )
    .bind(args.id, args.kind, args.refId, args.userId, args.actorId, args.now);
}

// What the batch left behind, read back so that the caller knows whether to dispatch.
export function readNotification(
  db: D1Database,
  kind: NotificationKind,
  refId: string,
): Promise<NotificationRef | null> {
  return db
    .prepare(
      "SELECT id, state FROM notification WHERE kind = ?1 AND ref_id = ?2",
    )
    .bind(kind, refId)
    .first<NotificationRef>();
}

type ErrorClass =
  | "transport_invalid"
  | "send_failed"
  | "data_missing"
  | "kind_unsupported";

// Carries a class and nothing else: no provider text, no address.
class NotifyError extends Error {
  readonly errorClass: ErrorClass;
  constructor(errorClass: ErrorClass) {
    super(errorClass);
    this.errorClass = errorClass;
  }
}

interface ReceivedRow {
  size_chars: number;
  message_id: string;
  sender_email: string;
  recipient_email: string;
}

interface ContactRow {
  invitation_id: string;
  recipient_email: string;
  shown_email: string;
}

type Mail = { to: string; subject: string; text: string; html: string };

async function buildReceivedMail(env: Env, id: string): Promise<Mail> {
  const row = await env.DB.prepare(
    `SELECT m.size_chars AS size_chars, m.id AS message_id,
            s.email AS sender_email, r.email AS recipient_email
       FROM notification n
       JOIN message m ON m.id = n.ref_id
       JOIN "user" r ON r.id = n.user_id
       JOIN "user" s ON s.id = n.actor_id
      WHERE n.id = ?1`,
  )
    .bind(id)
    .first<ReceivedRow>();
  if (!row) {
    throw new NotifyError("data_missing");
  }
  return buildMessageReceivedMail({
    productName: env.PRODUCT_NAME,
    baseUrl: env.PUBLIC_BASE_URL,
    to: row.recipient_email,
    senderEmail: row.sender_email,
    sizeChars: row.size_chars,
    messageId: row.message_id,
  });
}

// Both contact kinds read the same way: the notification's user is the recipient, its actor is
// the other person whose verified address the mail shows.
async function buildContactMail(
  env: Env,
  id: string,
  kind: "contact_request" | "contact_confirmed",
): Promise<Mail> {
  const row = await env.DB.prepare(
    `SELECT n.ref_id AS invitation_id, r.email AS recipient_email, a.email AS shown_email
       FROM notification n
       JOIN "user" r ON r.id = n.user_id
       JOIN "user" a ON a.id = n.actor_id
      WHERE n.id = ?1`,
  )
    .bind(id)
    .first<ContactRow>();
  if (!row) {
    throw new NotifyError("data_missing");
  }
  const common = {
    productName: env.PRODUCT_NAME,
    baseUrl: env.PUBLIC_BASE_URL,
    to: row.recipient_email,
  };
  // A request born from an invitation that holds a brief gets the invitation variant of the same
  // kind (plan 06-10, UI-SPEC D66); the id on the row is the request's, the guide's is the
  // invitation's. A plain phase-3 request keeps its own text.
  const invitation = await invitationForRequest(env.DB, row.invitation_id);
  if (kind === "contact_request") {
    return buildContactRequestMail({
      ...common,
      inviteeEmail: row.shown_email,
      invitationId: row.invitation_id,
      ...(invitation === null ? {} : { variant: "invitation" as const }),
    });
  }
  return buildContactConfirmedMail({
    ...common,
    inviterEmail: row.shown_email,
    ...(invitation === null ? {} : { guideInvitationId: invitation.id }),
  });
}

// A held send: only the user's address is read. Nothing about the request (recipient, size,
// title, text) is loaded, so the mail cannot carry any of it.
async function buildSendPendingMessage(env: Env, id: string): Promise<Mail> {
  const row = await env.DB.prepare(
    `SELECT r.email AS recipient_email
       FROM notification n
       JOIN "user" r ON r.id = n.user_id
      WHERE n.id = ?1`,
  )
    .bind(id)
    .first<{ recipient_email: string }>();
  if (!row) {
    throw new NotifyError("data_missing");
  }
  return buildSendPendingMail({
    productName: env.PRODUCT_NAME,
    base: env.PUBLIC_BASE_URL,
    to: row.recipient_email,
  });
}

interface WithdrawnRow {
  recipient_email: string;
  sender_email: string;
  sent_at: number;
  install_id: string;
}

// A withdrawn skill (plan 09-09, UI-SPEC D146): the sender's verified address, the day the skill was
// sent and the install id for the link. The name, the description and the text are never loaded, so
// the mail cannot carry any of them.
async function buildSkillWithdrawnMessage(env: Env, id: string): Promise<Mail> {
  const row = await env.DB.prepare(
    `SELECT r.email AS recipient_email, s.email AS sender_email, m.created_at AS sent_at,
            i."id" AS install_id
       FROM notification n
       JOIN "user" r ON r.id = n.user_id
       JOIN "user" s ON s.id = n.actor_id
       JOIN message m ON m.id = n.ref_id
       JOIN skill_install i ON i.message_id = m.id AND i.user_id = n.user_id
      WHERE n.id = ?1`,
  )
    .bind(id)
    .first<WithdrawnRow>();
  if (!row) {
    throw new NotifyError("data_missing");
  }
  return buildSkillWithdrawnMail({
    productName: env.PRODUCT_NAME,
    baseUrl: env.PUBLIC_BASE_URL,
    to: row.recipient_email,
    senderEmail: row.sender_email,
    sentAt: row.sent_at,
    installId: row.install_id,
  });
}

function buildMail(
  env: Env,
  id: string,
  kind: NotificationKind,
): Promise<Mail> {
  if (kind === "message_received") {
    return buildReceivedMail(env, id);
  }
  if (kind === "send_pending") {
    return buildSendPendingMessage(env, id);
  }
  if (kind === "skill_withdrawn") {
    return buildSkillWithdrawnMessage(env, id);
  }
  if (kind === "contact_request" || kind === "contact_confirmed") {
    return buildContactMail(env, id, kind);
  }
  throw new NotifyError("kind_unsupported");
}

async function mark(
  db: D1Database,
  id: string,
  outcome: "sent" | "failed",
  errorClass: ErrorClass | null,
): Promise<void> {
  try {
    if (outcome === "sent") {
      await db
        .prepare(
          "UPDATE notification SET state = 'sent', sent_at = ?2 WHERE id = ?1",
        )
        .bind(id, Date.now())
        .run();
    } else {
      await db
        .prepare(
          "UPDATE notification SET state = 'failed', error_class = ?2 WHERE id = ?1",
        )
        .bind(id, errorClass)
        .run();
    }
  } catch {
    // The row stays 'sending': a later sweep (phase 5) owns the recovery.
  }
}

// A test seam, never set by production code (decision P13): a callback awaited for a
// message_received row after the claim and after the mail is built, right before the closed-message
// re-check. A test runs there what a real race would run in that window (a recall).
export interface DispatchOptions {
  beforeProviderCall?: () => Promise<void>;
}

// The arrival e-mail announces a message that waits for a decision. The last read before the
// provider call: the message is still delivered, within its validity and still holding its text
// (the same three facts dispatchArrivalPush re-reads). One read, then the provider; a recall
// committed after it, while the provider's HTTP request is in flight, is the accepted residual
// (T-05-13): that one e-mail carries no content and the message can no longer be opened.
async function stillAnnounceable(env: Env, id: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 AS open
       FROM notification n JOIN message m ON m.id = n.ref_id
      WHERE n.id = ?1 AND m.state = 'delivered' AND m.expires_at > ?2
        AND m.ciphertext IS NOT NULL`,
  )
    .bind(id, Date.now())
    .first<{ open: number }>();
  return row !== null;
}

async function deliver(
  env: Env,
  id: string,
  options: DispatchOptions,
): Promise<void> {
  // The claim is the only gate: a repeat, a race or a suppressed row finds nothing to claim.
  const claimed = await env.DB.prepare(
    `UPDATE notification SET state = 'sending', attempts = attempts + 1
      WHERE id = ?1 AND state = 'pending' RETURNING kind`,
  )
    .bind(id)
    .first<{ kind: NotificationKind }>();
  if (!claimed) {
    return;
  }
  let transport: EmailTransport | undefined;
  try {
    let sender: ReturnType<typeof selectSender>;
    try {
      sender = selectSender(env);
    } catch {
      throw new NotifyError("transport_invalid");
    }
    transport = sender.transport;
    const mail = await buildMail(env, id, claimed.kind);
    if (claimed.kind === "message_received") {
      await options.beforeProviderCall?.();
      if (!(await stillAnnounceable(env, id))) {
        // No e-mail announces a closed message, including one whose row was already « sending »
        // when the recall landed (the recall batch only suppresses pending rows).
        await env.DB.prepare(
          "UPDATE notification SET state = 'suppressed' WHERE id = ?1 AND state = 'sending'",
        )
          .bind(id)
          .run();
        logEvent({
          event: "notification",
          notifyKind: claimed.kind,
          notifyOutcome: "suppressed",
          emailTransport: transport,
        });
        return;
      }
    }
    try {
      await sender.send({ ...mail, idempotencyKey: id });
    } catch {
      throw new NotifyError("send_failed");
    }
  } catch (error) {
    const errorClass =
      error instanceof NotifyError ? error.errorClass : "send_failed";
    await mark(env.DB, id, "failed", errorClass);
    logEvent({
      event: "notification",
      notifyKind: claimed.kind,
      notifyOutcome: "failed",
      emailTransport: transport,
    });
    return;
  }
  await mark(env.DB, id, "sent", null);
  logEvent({
    event: "notification",
    notifyKind: claimed.kind,
    notifyOutcome: "sent",
    emailTransport: transport,
  });
}

// Runs inside waitUntil, after the tool answered. Never throws: whatever goes wrong ends as a
// 'failed' row with an error class, or, when even that cannot be written, as nothing at all.
export async function dispatchNotification(
  env: Env,
  id: string,
  options: DispatchOptions = {},
): Promise<void> {
  try {
    await deliver(env, id, options);
  } catch {
    // Nothing to report: a message never carries an exception text into a log.
  }
}

// The recovery sweep of the hourly run (plan 05-07, decision P10). An arrival or contact e-mail
// whose row stayed « pending » (the tool answered but the dispatch never ran) or « sending » (the
// Worker stopped between the claim and the provider) for more than 5 minutes is sent again:
//   - a request e-mail whose invitation is no longer a live claim (expired, answered, silenced) is
//     suppressed instead of sent;
//   - a « sending » row that tried fewer than 3 times goes back to « pending »;
//   - the 20 oldest « pending » rows are dispatched, one by one, through the normal path: its claim
//     makes a repeat harmless, the closed-message re-check suppresses an e-mail about a recalled,
//     refused or expired message, and the provider's idempotency key (the row id) absorbs a mail
//     that had in fact left.
// A held-send notification is not retried: its request lives 30 minutes. A skill withdrawal is retried
// like an arrival: the person must learn that a skill they may have imported was withdrawn.
const STUCK_AFTER_MS = 5 * 60 * 1000;
const STUCK_BATCH = 20;
const STUCK_KINDS =
  "('message_received', 'contact_request', 'contact_confirmed', 'skill_withdrawn')";

export async function retryStuckNotifications(
  env: Env,
  now: number,
): Promise<{ retried: number }> {
  const cutoff = now - STUCK_AFTER_MS;
  // The first two steps are courtesies to the third: one failing never stops the dispatch.
  try {
    await env.DB.prepare(
      `UPDATE notification SET state = 'suppressed'
        WHERE id IN (SELECT n.id FROM notification n
                       LEFT JOIN contact_invitation i ON i.id = n.ref_id
                      WHERE n.kind = 'contact_request' AND n.state IN ('pending', 'sending')
                        AND n.created_at <= ?1
                        AND (i.id IS NULL OR i.state <> 'claimed' OR i.silenced_at IS NOT NULL
                             OR i.expires_at <= ?2)
                      LIMIT ?3)`,
    )
      .bind(cutoff, now, STUCK_BATCH)
      .run();
  } catch {
    // Left for the next run.
  }
  try {
    await env.DB.prepare(
      `UPDATE notification SET state = 'pending'
        WHERE id IN (SELECT id FROM notification
                      WHERE state = 'sending' AND created_at <= ?1 AND attempts < 3
                        AND kind IN ${STUCK_KINDS}
                      LIMIT ?2)`,
    )
      .bind(cutoff, STUCK_BATCH)
      .run();
  } catch {
    // Left for the next run.
  }
  const stuck = await env.DB.prepare(
    `SELECT id FROM notification
      WHERE state = 'pending' AND created_at <= ?1 AND kind IN ${STUCK_KINDS}
      ORDER BY created_at, id LIMIT ?2`,
  )
    .bind(cutoff, STUCK_BATCH)
    .all<{ id: string }>();
  for (const row of stuck.results) {
    await dispatchNotification(env, row.id);
  }
  logEvent({ event: "purge", retriedNotifications: stuck.results.length });
  return { retried: stuck.results.length };
}
