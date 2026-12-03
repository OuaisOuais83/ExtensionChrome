// The egress policy (plan 04-01). Nothing here is decided by the model: whether a send leaves is
// a fact of D1 (the user read a received message recently) and of a human decision on the web.
//
// Taint is keyed by user (all grants), slides forward on every read and is written BEFORE any
// content leaves the server (research Pattern 4, Pitfall 5). A send asked while the user is
// tainted is held: its payload is sealed by the Vault under the subject "pnd_" + id and purged at
// decision or expiry. Only the human, on /confirmer/:id, can release it.
import {
  BRIEF_ACTIONS_CANON_VERSION,
  type Brief,
  type BriefDigest,
  briefDigest,
  CANON_VERSION,
  canonicalContent,
  canonVersionOf,
  isTemplateId,
  type MessageContent,
  REPLY_CANON_VERSION,
  SKILL_CANON_VERSION,
  sealedPayloadOf,
} from "@relay/shared";
import { z } from "zod";
import { logEvent } from "../../log.ts";
import { type Keyring, type KeyWrap, open, seal } from "../../vault/vault.ts";
import { maintainInvitations } from "../invite/retention.ts";
import { MESSAGE_ID_PATTERN } from "../message-state.ts";
import {
  type NotificationRef,
  notificationId,
  notificationStatement,
  readNotification,
} from "../notify.ts";
import { expireUnconfirmedClaims, purgeClosedMessages } from "../retention.ts";
import { MUTUAL_ACTIVE } from "../send-list.ts";
import type { BriefOptions, PreparedSend } from "../send-message.ts";
import {
  admitBucket,
  cleanupBuckets,
  LIMITS,
  nextWindowStart,
  releaseBucket,
  windowStart,
} from "./limits.ts";

// Owner decision O1 (2026-11-30): 2 hours, sliding, per user. The one constant of the window.
export const TAINT_TTL_MS = 2 * 3600 * 1000;
// A held send stays valid for 30 minutes.
export const PENDING_TTL_MS = 30 * 60 * 1000;

const HOUR_MS = 3600 * 1000;
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// « 1 heure », « 2 heures », « 1 minute », « 30 minutes », and a whole number of days from two: singular at 1, ASCII
// space. Used by the model-facing texts and by the pages, so no duration is written twice. Whole
// days start at two: exactly one day stays « 24 heures », the words of the reminder interval of
// phase 04.1 (« une fois toutes les 24 heures »), which « 1 jour » would turn into bad French.
export function fmtDuration(ms: number): string {
  if (ms >= 2 * DAY_MS && ms % DAY_MS === 0) {
    return `${ms / DAY_MS} jours`;
  }
  if (ms >= HOUR_MS && ms % HOUR_MS === 0) {
    const hours = ms / HOUR_MS;
    return `${hours} ${hours === 1 ? "heure" : "heures"}`;
  }
  const minutes = Math.max(1, Math.round(ms / MINUTE_MS));
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

// The Vault subject of a held payload; the id is 32 lowercase hex characters.
export function pendingSubject(id: string): string {
  return `pnd_${id}`;
}

const PENDING_ID = /^[0-9a-f]{32}$/;

export function isPendingId(value: string): boolean {
  return PENDING_ID.test(value);
}

// One statement. The window only ever moves forward (max), so two reads racing each other cannot
// shorten it. Throws on any failure: the caller answers without content (fail closed).
export async function markTainted(
  db: D1Database,
  userId: string,
  // null for a taint that has no single source message (the listing, when its constant is flipped).
  sourceSenderId: string | null,
  now: number,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO read_taint (user_id, tainted_until, set_at, source_sender_id)
       VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT(user_id) DO UPDATE SET
         tainted_until = max(read_taint.tainted_until, excluded.tainted_until),
         set_at = excluded.set_at,
         source_sender_id = coalesce(excluded.source_sender_id, read_taint.source_sender_id)`,
    )
    .bind(userId, now + TAINT_TTL_MS, now, sourceSenderId)
    .run();
}

// Why a user's sends are held (decision S11, plan 09-08): "read" while the 2 h window of an
// open_message is open (its source sender kept), else "skill" while the user has at least one
// received skill installed and neither marked removed nor replaced (decision E10: no time limit, only
// the person's act or a newer install ends it; a withdrawal by the sender does not). null when
// nothing holds. The read comes first: its sentence is true while it lasts, and it is the one that
// carries the source sender of the « même expéditeur » line.
export type TaintCause = "read" | "skill";

// One statement for both sources, so the answer is one consistent snapshot. Throws on any failure:
// every caller answers without content (fail closed, T-09-42).
export async function readTaint(
  db: D1Database,
  userId: string,
  now: number,
): Promise<{
  tainted: boolean;
  sourceSenderId: string | null;
  cause: TaintCause | null;
}> {
  const row = await db
    .prepare(
      `SELECT
         (SELECT tainted_until FROM read_taint WHERE user_id = ?1) AS tainted_until,
         (SELECT source_sender_id FROM read_taint WHERE user_id = ?1) AS source_sender_id,
         EXISTS (SELECT 1 FROM skill_install
                  WHERE user_id = ?1 AND removed_at IS NULL AND replaced_at IS NULL) AS skill_active`,
    )
    .bind(userId)
    .first<{
      tainted_until: number | null;
      source_sender_id: string | null;
      skill_active: number;
    }>();
  if (!row) {
    // The statement always returns one row: anything else is a failure, never « not held ».
    throw new Error("taint_unreadable");
  }
  if (row.tainted_until !== null && row.tainted_until > now) {
    return {
      tainted: true,
      sourceSenderId: row.source_sender_id,
      cause: "read",
    };
  }
  if (row.skill_active === 1) {
    return { tainted: true, sourceSenderId: null, cause: "skill" };
  }
  return { tainted: false, sourceSenderId: null, cause: null };
}

function randomHex32(): string {
  let out = "";
  for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

// D1 binds an ArrayBuffer as a BLOB.
function blob(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

// A held request: created now, or the identical request that was already open.
export interface HeldRequest {
  kind: "held";
  pendingId: string;
  expiresAt: number;
  // An identical request was already open: nothing new was created.
  existing: boolean;
  // The recipient is the sender of the message the window comes from (stored as source_sender_id).
  sameSender: boolean;
  // The send_pending notification written with a NEW request (UI-SPEC D33): null for a request
  // that already existed and when the row could not be read back. The caller dispatches it when
  // its state is pending.
  notification: NotificationRef | null;
  // Why the send was held (plan 09-08): set by the egress wrapper, never by holdSend. Held steps
  // that word the reason read it; a held step that ignores it keeps its phase-4 text.
  cause?: HoldCause;
}

// "always" is a tool declared holdPolicy "always" (reply_to_message, share_skill).
export type HoldCause = TaintCause | "always";

export type Held = HeldRequest;

// A held send to an address that is no contact (plan 06-09, decision P4, UI-SPEC D75): the typed
// address lives only inside the sealed payload; the request carries its keyed HMAC beside it, which
// is what the dedupe index and the confirmation compare. No recipient exists for it.
export interface InvitationHoldInput {
  senderId: string;
  inviteeHmac: string;
  address: string;
  brief: Brief;
  digest: BriefDigest;
}

// A held send to a send list (plan 10-09, decisions F6, G16): the list is named by its id, never by
// its members; the members are resolved when the human looks at the confirmation page and again when
// they confirm. The row has the list and neither a recipient nor an invitee (exactly one of the
// three), and the content and options of an ordinary brief.
export interface ListHoldInput {
  senderId: string;
  listId: string;
  content: MessageContent;
  canonical: string;
  digest: BriefDigest;
  options: BriefOptions;
}

export type HoldTarget = PreparedSend | InvitationHoldInput | ListHoldInput;

export function isInvitationHold(
  target: HoldTarget,
): target is InvitationHoldInput {
  return "inviteeHmac" in target;
}

export function isListHold(target: HoldTarget): target is ListHoldInput {
  return "listId" in target;
}

// The version of the sealed envelope of a held invitation: { v, address, brief }.
const INVITATION_ENVELOPE_V = 1;

// A held request refused by a cap (owner decision O2): nothing was created and no slot is kept.
//
// « options_differ » (plan 10-03, W1) is not a cap: an identical request (same recipient, same
// text) is already open with other options (read once, template). It is never merged with this
// one, which would silently turn a read-once brief into a plain one (or the reverse): the caller
// is told, with a fixed sentence, and nothing is created.
export interface HoldRefused {
  kind: "refused";
  code: "limite_attentes" | "limite_demandes_heure" | "options_differ";
  // The start of the next window, for the hourly cap.
  retryAt?: number;
}

// The one log line of a refused hold: a cap is a rate_limit with its code, an options mismatch a
// refused_option send. Closed enums only (decision F12).
export function logHoldRefusal(refusal: HoldRefused): void {
  if (refusal.code === "options_differ") {
    logEvent({ event: "message_send", sendOutcome: "refused_option" });
    return;
  }
  logEvent({ event: "rate_limit", limitCode: refusal.code });
}

export type HoldResult = HeldRequest | HoldRefused;

// Closes the open requests past their validity and purges their sealed payload (decision R9,
// research Pitfall 8): status 'expired', ciphertext, wrap and wrap_ref NULL. One user's, or every
// user's when no user is given. Decided rows (confirmed, refused) already have NULL payload columns.
export async function expirePendings(
  db: D1Database,
  now: number,
  userId?: string,
): Promise<void> {
  const statement =
    userId === undefined
      ? db.prepare(
          `UPDATE pending_send
              SET status = 'expired', decided_at = ?1, ciphertext = NULL, wrap = NULL, wrap_ref = NULL
            WHERE status = 'pending' AND expires_at <= ?1`,
        )
      : db.prepare(
          `UPDATE pending_send
              SET status = 'expired', decided_at = ?1, ciphertext = NULL, wrap = NULL, wrap_ref = NULL
            WHERE user_id = ?2 AND status = 'pending' AND expires_at <= ?1`,
        );
  await (userId === undefined
    ? statement.bind(now)
    : statement.bind(now, userId)
  ).run();
}

// The egress part of the hourly maintenance (the scheduled handler of src/index.ts): held sends
// past their validity are purged, and so are the rate windows nobody can read any more (phase 4);
// messages past their validity are aligned and the bytes of every closed message are destroyed,
// and unconfirmed contact requests past their invitation are closed (phase 5, ./retention.ts);
// invitations that hold a brief are expired, erased and purged last (phase 6, ../invite/retention.ts).
// Each step runs in its own try/catch, so one failing never skips another; the error itself is
// never logged (it can carry request data), only the outcome and integer counts.
export async function runEgressMaintenance(
  db: D1Database,
  now: number,
): Promise<void> {
  let purgeOutcome: "ok" | "partial" = "ok";
  const step = async <T>(job: () => Promise<T>): Promise<T | null> => {
    try {
      return await job();
    } catch {
      purgeOutcome = "partial";
      return null;
    }
  };
  await step(() => expirePendings(db, now));
  await step(() => cleanupBuckets(db, now));
  const messages = await step(() => purgeClosedMessages(db, now));
  const claims = await step(() => expireUnconfirmedClaims(db, now));
  logEvent({
    event: "purge",
    purgedMessages: messages?.purged ?? 0,
    expiredMessages: messages?.expired ?? 0,
    expiredRequests: claims?.expiredRequests ?? 0,
    purgeOutcome,
  });
  // Phase 6: the expiry and erasure of held invitation briefs, the purge of invitation rows and of
  // reports (plan 06-11). After the phase-5 steps, in a try/catch of its own: it logs its own line
  // and never throws, and nothing it does can skip a step above.
  try {
    await maintainInvitations(db, now);
  } catch {
    // Nothing to report: the error can carry request data.
  }
}

// The identical open request of this user, if any (same recipient, or same invited address, and
// same text).
async function findOpenIdentical(
  db: D1Database,
  target: HoldTarget,
  now: number,
): Promise<{
  id: string;
  expires_at: number;
  read_once: number;
  template: string | null;
  supersedes_id: string | null;
} | null> {
  if (isListHold(target)) {
    return db
      .prepare(
        `SELECT id, expires_at, read_once, template, supersedes_id FROM pending_send
          WHERE user_id = ?1 AND list_id = ?2 AND content_sha256 = ?3
            AND status = 'pending' AND expires_at > ?4`,
      )
      .bind(target.senderId, target.listId, target.digest.sha256, now)
      .first<{
        id: string;
        expires_at: number;
        read_once: number;
        template: string | null;
        supersedes_id: string | null;
      }>();
  }
  if (isInvitationHold(target)) {
    return db
      .prepare(
        `SELECT id, expires_at, read_once, template, supersedes_id FROM pending_send
          WHERE user_id = ?1 AND invitee_hmac = ?2 AND content_sha256 = ?3
            AND status = 'pending' AND expires_at > ?4`,
      )
      .bind(target.senderId, target.inviteeHmac, target.digest.sha256, now)
      .first<{
        id: string;
        expires_at: number;
        read_once: number;
        template: string | null;
        supersedes_id: string | null;
      }>();
  }
  return db
    .prepare(
      `SELECT id, expires_at, read_once, template, supersedes_id FROM pending_send
        WHERE user_id = ?1 AND recipient_id = ?2 AND content_sha256 = ?3
          AND status = 'pending' AND expires_at > ?4`,
    )
    .bind(target.senderId, target.recipient.userId, target.digest.sha256, now)
    .first<{
      id: string;
      expires_at: number;
      read_once: number;
      template: string | null;
      supersedes_id: string | null;
    }>();
}

// An open request answers a new hold only when its options are the same ones (plan 10-03, W1): the
// text alone is the dedupe key of the index, so two requests that differ only by their options
// cannot coexist, and the second must be refused rather than merged. A held invitation carries no
// option (an option applies only to a confirmed contact). A new version (plan 10-06) is an option of
// the same kind: it is never merged with the plain brief of the same text, nor with the version of
// another message.
function sameOptions(
  open: {
    read_once: number;
    template: string | null;
    supersedes_id: string | null;
  },
  target: HoldTarget,
): boolean {
  if (isInvitationHold(target)) {
    return (
      open.read_once === 0 &&
      open.template === null &&
      open.supersedes_id === null
    );
  }
  return (
    (open.read_once === 1) === target.options.readOnce &&
    (open.template ?? null) === target.options.template &&
    (open.supersedes_id ?? null) ===
      (isListHold(target) ? null : (target.version?.previousId ?? null))
  );
}

// Holds a prepared send for the human decision, within the caps of owner decision O2:
//   1. the user's stale requests are closed (the dedupe index would otherwise keep an expired
//      request alive);
//   2. an identical open request is returned, without taking a slot (dedupe comes before caps);
//   3. a slot of the hourly creation bucket is taken (5 per UTC hour, one atomic statement);
//   4. the request is inserted only while fewer than 3 are open (one conditional statement);
//   5. a slot taken for a request that was not created is given back.
export async function holdSend(
  db: D1Database,
  ring: Keyring,
  prepared: HoldTarget,
  sourceSenderId: string | null,
  now: number,
): Promise<HoldResult> {
  await expirePendings(db, now, prepared.senderId);
  const invitation = isInvitationHold(prepared) ? prepared : null;
  // The reply shape exists only for a contact: an address that is no contact is nobody's sender.
  const sameSender =
    !isInvitationHold(prepared) &&
    !isListHold(prepared) &&
    sourceSenderId !== null &&
    sourceSenderId === prepared.recipient.userId;

  const identical = await findOpenIdentical(db, prepared, now);
  if (identical) {
    if (!sameOptions(identical, prepared)) {
      return { kind: "refused", code: "options_differ" };
    }
    return {
      kind: "held",
      pendingId: identical.id,
      expiresAt: identical.expires_at,
      existing: true,
      sameSender,
      notification: null,
    };
  }

  const bucketKey = `u:${prepared.senderId}:pending:hour`;
  const hour = windowStart(now, "hour");
  const slot = await admitBucket(
    db,
    bucketKey,
    hour,
    LIMITS.pendingCreationsPerHour,
  );
  if (slot === null) {
    return {
      kind: "refused",
      code: "limite_demandes_heure",
      retryAt: nextWindowStart(now, "hour"),
    };
  }

  // True while the slot taken above belongs to a request that may exist: it is given back once.
  let slotHeld = true;
  try {
    const pendingId = randomHex32();
    // The same Vault call and the same AAD (the pending id) for both variants; only the payload
    // differs: the six brief fields, or the versioned envelope of a held invitation.
    const sealed = await seal(
      ring,
      pendingSubject(pendingId),
      isInvitationHold(prepared)
        ? JSON.stringify({
            v: INVITATION_ENVELOPE_V,
            address: prepared.address,
            brief: prepared.brief,
          })
        : sealedPayloadOf(prepared.content),
    );
    const wrap = sealed.wraps[0];
    if (!wrap) {
      throw new Error("vault_keyring_invalid");
    }
    const expiresAt = now + PENDING_TTL_MS;
    // A key chosen by the caller is kept so that the confirmed send is the same send; a key
    // derived from the content ("auto:...") is derived again at confirmation.
    const idemKey =
      isInvitationHold(prepared) ||
      isListHold(prepared) ||
      prepared.idemKey.startsWith("auto:")
        ? null
        : prepared.idemKey;
    // The request and its notification are one batch: the notification statement only writes its
    // row when the request above it exists, so a refused or twin insert leaves nothing behind.
    const insert = db
      .prepare(
        `INSERT OR IGNORE INTO pending_send
           (id, user_id, recipient_id, recipient_contact_id, content_sha256, size_chars, idem_key,
            ciphertext, wrap_ref, wrap, created_at, expires_at, status, source_sender_id,
            invitee_hmac, reply_to_id, canon_v, read_once, template, supersedes_id, list_id)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'pending', ?13, ?15, ?16, ?17,
                ?18, ?19, ?20, ?21
          WHERE (SELECT COUNT(*) FROM pending_send
                  WHERE user_id = ?2 AND status = 'pending' AND expires_at > ?11) < ?14`,
      )
      .bind(
        pendingId,
        prepared.senderId,
        isInvitationHold(prepared) || isListHold(prepared)
          ? null
          : prepared.recipient.userId,
        isInvitationHold(prepared) || isListHold(prepared)
          ? null
          : prepared.recipient.contactId,
        prepared.digest.sha256,
        prepared.digest.sizeChars,
        idemKey,
        blob(sealed.ciphertext),
        wrap.keyRef,
        blob(wrap.wrapped),
        now,
        expiresAt,
        sourceSenderId,
        LIMITS.openPendings,
        invitation ? invitation.inviteeHmac : null,
        isInvitationHold(prepared) || isListHold(prepared)
          ? null
          : (prepared.replyTo?.parentId ?? null),
        // The version of the held payload (plan 09-03, T-09-13): 1 brief or invitation, 2 reply,
        // 3 skill. openPending refuses a payload whose sealed version disagrees.
        isInvitationHold(prepared)
          ? CANON_VERSION
          : canonVersionOf(prepared.content),
        // The options of the brief (plan 10-03): read once and the template; a held invitation
        // carries none.
        !isInvitationHold(prepared) && prepared.options.readOnce ? 1 : 0,
        isInvitationHold(prepared) ? null : prepared.options.template,
        // The version a held new version replaces (plan 10-06); null for every other request.
        isInvitationHold(prepared) || isListHold(prepared)
          ? null
          : (prepared.version?.previousId ?? null),
        // The list a held list send targets (plan 10-09); null for every other request.
        isListHold(prepared) ? prepared.listId : null,
      );
    const [inserted] = await db.batch([
      insert,
      notificationStatement(db, {
        id: await notificationId("send_pending", pendingId),
        kind: "send_pending",
        refId: pendingId,
        userId: prepared.senderId,
        actorId: null,
        now,
      }),
    ]);
    if ((inserted?.meta.changes ?? 0) > 0) {
      return {
        kind: "held",
        pendingId,
        expiresAt,
        existing: false,
        sameSender,
        notification: await readNotification(
          db,
          "send_pending",
          pendingId,
        ).catch(() => null),
      };
    }
    // Nothing was inserted: either the open cap is reached or an identical twin won the race
    // (the dedupe index ignored this insert). The slot was not used for a new request.
    slotHeld = false;
    await releaseBucket(db, bucketKey, hour);
    const twin = await findOpenIdentical(db, prepared, now);
    if (twin) {
      if (!sameOptions(twin, prepared)) {
        return { kind: "refused", code: "options_differ" };
      }
      return {
        kind: "held",
        pendingId: twin.id,
        expiresAt: twin.expires_at,
        existing: true,
        sameSender,
        notification: null,
      };
    }
    return { kind: "refused", code: "limite_attentes" };
  } catch (error) {
    if (slotHeld) {
      await releaseBucket(db, bucketKey, hour);
    }
    throw error;
  }
}

export interface PendingRow {
  id: string;
  userId: string;
  // Null for a held invitation (it has an invitee HMAC instead, never both).
  recipientId: string | null;
  recipientContactId: string | null;
  // The recipient's verified e-mail, read from "user"; null for a held invitation.
  recipientEmail: string | null;
  inviteeHmac: string | null;
  contentSha256: string;
  sizeChars: number;
  idemKey: string | null;
  ciphertext: unknown;
  wrapRef: string | null;
  wrap: unknown;
  createdAt: number;
  expiresAt: number;
  status: "pending" | "confirmed" | "refused" | "expired";
  decidedAt: number | null;
  messageId: string | null;
  sourceSenderId: string | null;
  // The id of the message a held reply answers; null for a brief.
  replyToId: string | null;
  // The canonical-form version of the held payload (1 brief, 2 reply, 3 skill); null on a row held
  // before migration 0016.
  canonV: number | null;
}

interface PendingDbRow {
  id: string;
  user_id: string;
  recipient_id: string | null;
  recipient_contact_id: string | null;
  recipient_email: string | null;
  invitee_hmac: string | null;
  content_sha256: string;
  size_chars: number;
  idem_key: string | null;
  ciphertext: unknown;
  wrap_ref: string | null;
  wrap: unknown;
  created_at: number;
  expires_at: number;
  status: PendingRow["status"];
  decided_at: number | null;
  message_id: string | null;
  source_sender_id: string | null;
  reply_to_id: string | null;
  canon_v: number | null;
}

// The owner is part of the WHERE: an unknown id, a malformed id and another user's id all give
// null, so the page built on it is no oracle (T-04-08).
export async function getPendingForOwner(
  db: D1Database,
  id: string,
  userId: string,
): Promise<PendingRow | null> {
  if (!PENDING_ID.test(id)) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT p.id, p.user_id, p.recipient_id, p.recipient_contact_id, u."email" AS recipient_email,
              p.invitee_hmac, p.content_sha256, p.size_chars, p.idem_key, p.ciphertext, p.wrap_ref,
              p.wrap, p.created_at, p.expires_at, p.status, p.decided_at, p.message_id,
              p.source_sender_id, p.reply_to_id, p.canon_v
         FROM pending_send p LEFT JOIN "user" u ON u."id" = p.recipient_id
        WHERE p.id = ?1 AND p.user_id = ?2`,
    )
    .bind(id, userId)
    .first<PendingDbRow>();
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    userId: row.user_id,
    recipientId: row.recipient_id,
    recipientContactId: row.recipient_contact_id,
    recipientEmail: row.recipient_email,
    inviteeHmac: row.invitee_hmac,
    contentSha256: row.content_sha256,
    sizeChars: row.size_chars,
    idemKey: row.idem_key,
    ciphertext: row.ciphertext,
    wrapRef: row.wrap_ref,
    wrap: row.wrap,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    status: row.status,
    decidedAt: row.decided_at,
    messageId: row.message_id,
    sourceSenderId: row.source_sender_id,
    replyToId: row.reply_to_id,
    canonV: row.canon_v,
  };
}

// The human's « no »: one conditional UPDATE, the payload purged with it. A request that is
// already decided or past its validity changes nothing.
export async function cancelPending(
  db: D1Database,
  id: string,
  userId: string,
  now: number,
): Promise<{ changed: boolean }> {
  if (!PENDING_ID.test(id)) {
    return { changed: false };
  }
  const result = await db
    .prepare(
      `UPDATE pending_send
          SET status = 'refused', decided_at = ?1, ciphertext = NULL, wrap = NULL, wrap_ref = NULL
        WHERE id = ?2 AND user_id = ?3 AND status = 'pending' AND expires_at > ?1`,
    )
    .bind(now, id, userId)
    .run();
  return { changed: (result.meta.changes ?? 0) > 0 };
}

// One open request of the pending list (UI-SPEC P19): the recipient's verified e-mail and the
// facts of the request. For a contact request the payload columns are never selected, so nothing
// sender-chosen or model-written can reach the list. A held invitation (plan 06-09) is titled with
// the exact typed address: its sealed envelope is opened here, and only its address is kept.
export interface OpenPending {
  id: string;
  // « version » (plan 10-06): a held new version of a brief already sent. « list » (plan 10-09): a
  // held send to a send list, which has no recipient e-mail (the page titles it with the count).
  kind: "contact" | "invitation" | "reply" | "skill" | "version" | "list";
  // The verified e-mail of a contact request; the typed address of a held invitation, or null when
  // its envelope cannot be opened (the row stays listed so that the person can still close it).
  recipientEmail: string | null;
  sizeChars: number;
  createdAt: number;
  expiresAt: number;
  // The number of a held version once sent (kind « version » only).
  versionNo?: number;
  // The members who would receive a held list send now (kind « list » only): a count, never a name.
  memberCount?: number;
}

// The user's open requests, most recent first. Stale ones are closed (and purged) first, so the
// list never shows a request that can no longer be decided.
export async function listOpenPendings(
  db: D1Database,
  userId: string,
  now: number,
  ring: Keyring | null = null,
): Promise<OpenPending[]> {
  await expirePendings(db, now, userId);
  const result = await db
    .prepare(
      `SELECT p.id AS id, u."email" AS recipient_email, p.size_chars AS size_chars,
              p.created_at AS created_at, p.expires_at AS expires_at,
              p.invitee_hmac AS invitee_hmac, p.reply_to_id AS reply_to_id,
              p.canon_v AS canon_v, p.supersedes_id AS supersedes_id, p.list_id AS list_id,
              (SELECT count(*) FROM send_list_member m
                 JOIN contact c ON c.id = m.contact_id AND c.owner_id = p.user_id
                WHERE m.list_id = p.list_id AND ${MUTUAL_ACTIVE}) AS member_count,
              (SELECT coalesce(MAX(t.version_no), 1) FROM message t
                WHERE t.version_of = coalesce(vm.version_of, vm."id")
                  AND t.sender_id = p.user_id) AS version_top,
              CASE WHEN p.invitee_hmac IS NULL THEN NULL ELSE p.ciphertext END AS ciphertext,
              CASE WHEN p.invitee_hmac IS NULL THEN NULL ELSE p.wrap_ref END AS wrap_ref,
              CASE WHEN p.invitee_hmac IS NULL THEN NULL ELSE p.wrap END AS wrap
         FROM pending_send p LEFT JOIN "user" u ON u."id" = p.recipient_id
         LEFT JOIN message vm ON vm."id" = p.supersedes_id AND vm.sender_id = p.user_id
        WHERE p.user_id = ?1 AND p.status = 'pending' AND p.expires_at > ?2
        ORDER BY p.created_at DESC, p.id DESC`,
    )
    .bind(userId, now)
    .all<{
      id: string;
      recipient_email: string | null;
      size_chars: number;
      created_at: number;
      expires_at: number;
      invitee_hmac: string | null;
      reply_to_id: string | null;
      canon_v: number | null;
      supersedes_id: string | null;
      list_id: string | null;
      member_count: number;
      version_top: number | null;
      ciphertext: unknown;
      wrap_ref: string | null;
      wrap: unknown;
    }>();
  const rows: OpenPending[] = [];
  for (const row of result.results) {
    let recipientEmail = row.recipient_email;
    if (row.invitee_hmac !== null) {
      const opened =
        ring === null
          ? null
          : await openPending(ring, {
              id: row.id,
              ciphertext: row.ciphertext,
              wrapRef: row.wrap_ref,
              wrap: row.wrap,
              inviteeHmac: row.invitee_hmac,
            });
      recipientEmail = opened?.ok ? (opened.address ?? null) : null;
    }
    rows.push({
      id: row.id,
      kind:
        row.invitee_hmac !== null
          ? "invitation"
          : row.list_id !== null
            ? "list"
            : row.canon_v === SKILL_CANON_VERSION
              ? "skill"
              : row.reply_to_id !== null
                ? "reply"
                : row.supersedes_id !== null
                  ? "version"
                  : "contact",
      recipientEmail,
      sizeChars: row.size_chars,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      ...(row.supersedes_id === null || row.invitee_hmac !== null
        ? {}
        : { versionNo: (row.version_top ?? 1) + 1 }),
      ...(row.list_id === null ? {} : { memberCount: row.member_count }),
    });
  }
  return rows;
}

// The count behind the nav item. Read-only (every signed-in page asks for it): the validity
// filter is in the WHERE, no write happens here. Keyed by the session user.
export async function countOpenPendings(
  db: D1Database,
  userId: string,
  now: number,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM pending_send
        WHERE user_id = ?1 AND status = 'pending' AND expires_at > ?2`,
    )
    .bind(userId, now)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

const SealedPendingSchema = z.strictObject({
  v: z.literal(CANON_VERSION),
  title: z.string(),
  objective: z.string(),
  context: z.string(),
  decisions: z.string(),
  constraints: z.string(),
  openQuestions: z.string(),
});

// The payload of a held brief with actions (plan 10-03): the same shape the message seals.
const SealedActionsSchema = z.strictObject({
  v: z.literal(BRIEF_ACTIONS_CANON_VERSION),
  title: z.string(),
  objective: z.string(),
  context: z.string(),
  decisions: z.string(),
  constraints: z.string(),
  openQuestions: z.string(),
  actions: z.array(z.string()).min(1).max(10),
});

// The payload of a held reply (plan 08-02): the same shape the message seals.
const SealedReplySchema = z.strictObject({
  v: z.literal(REPLY_CANON_VERSION),
  replyTo: z.string().regex(MESSAGE_ID_PATTERN),
  text: z.string(),
});

// The payload of a held skill (plan 09-03): the same shape the message seals.
const SealedSkillSchema = z.strictObject({
  v: z.literal(SKILL_CANON_VERSION),
  text: z.string(),
});

// The envelope of a held invitation (plan 06-09): the typed address and the six brief fields.
const SealedInvitationSchema = z.strictObject({
  v: z.literal(INVITATION_ENVELOPE_V),
  address: z.string().min(3).max(254),
  brief: SealedPendingSchema.omit({ v: true }),
});

function toBytes(value: unknown): Uint8Array {
  return new Uint8Array(value as ArrayBuffer | number[]);
}

// A stored canon_v must agree with the other columns of the held row before its payload is parsed:
// a skill has no reply link and no invitee, a reply has a link, a brief has no link (T-09-13).
function pendingCanonAgrees(
  canonV: number,
  row: { inviteeHmac?: string | null },
  replyToId: string | null,
): boolean {
  if (canonV === SKILL_CANON_VERSION) {
    return replyToId === null && !row.inviteeHmac;
  }
  if (canonV === REPLY_CANON_VERSION) {
    return replyToId !== null && !row.inviteeHmac;
  }
  // A brief with actions has no reply link and no invitee: an invitation carries no actions
  // (plan 10-03, threat T-10-11).
  if (canonV === BRIEF_ACTIONS_CANON_VERSION) {
    return replyToId === null && !row.inviteeHmac;
  }
  return canonV === CANON_VERSION && replyToId === null;
}

export type OpenedPending =
  | {
      ok: true;
      content: MessageContent;
      canonical: string;
      sha256: string;
      // The typed address of a held invitation (never set for a contact request).
      address?: string;
    }
  | { ok: false };

// Opens the held payload and recomputes the SHA-256 of its canonical text. The caller compares it
// with the stored hash before showing or sending anything. Any failure is { ok: false }. A row
// with an invitee HMAC holds the invitation envelope, any other row the six brief fields.
export async function openPending(
  ring: Keyring,
  row: Pick<PendingRow, "id" | "ciphertext" | "wrapRef" | "wrap"> & {
    inviteeHmac?: string | null;
    // The stored reply_to_id column: a sealed reply is opened only when its replyTo is this id, and
    // a sealed brief only when there is none.
    replyToId?: string | null;
    // The stored canon_v column (plan 09-03): 3 opens a skill and nothing else, with no reply link
    // and no invitee; 2 a reply, 1 a brief or an invitation; absent (a row held before migration
    // 0016) opens as a brief or a reply by its reply link, as it always did.
    canonV?: number | null;
  },
): Promise<OpenedPending> {
  try {
    if (row.ciphertext == null || row.wrap == null || row.wrapRef == null) {
      return { ok: false };
    }
    const wraps: KeyWrap[] = [
      { kind: "kms", keyRef: row.wrapRef, wrapped: toBytes(row.wrap) },
    ];
    const clear = await open(
      ring,
      pendingSubject(row.id),
      toBytes(row.ciphertext),
      wraps,
    );
    const parsed: unknown = JSON.parse(clear);
    let content: MessageContent;
    let address: string | undefined;
    const replyToId = row.replyToId ?? null;
    const canonV = row.canonV ?? null;
    if (canonV !== null && !pendingCanonAgrees(canonV, row, replyToId)) {
      return { ok: false };
    }
    if (canonV === SKILL_CANON_VERSION) {
      content = {
        kind: "skill",
        skill: { text: SealedSkillSchema.parse(parsed).text },
      };
    } else if (canonV === BRIEF_ACTIONS_CANON_VERSION) {
      const {
        v: _version,
        actions,
        ...fields
      } = SealedActionsSchema.parse(parsed);
      content = { kind: "brief", brief: fields, actions };
    } else if (row.inviteeHmac) {
      const envelope = SealedInvitationSchema.parse(parsed);
      content = { kind: "brief", brief: envelope.brief };
      address = envelope.address;
    } else if (replyToId !== null) {
      const sealedReply = SealedReplySchema.parse(parsed);
      if (sealedReply.replyTo !== replyToId) {
        return { ok: false };
      }
      content = {
        kind: "reply",
        reply: { replyTo: sealedReply.replyTo, text: sealedReply.text },
      };
    } else {
      const { v: _version, ...fields } = SealedPendingSchema.parse(parsed);
      content = { kind: "brief", brief: fields };
    }
    const canonical = canonicalContent(content);
    const digest = await briefDigest(canonical);
    return {
      ok: true,
      content,
      canonical,
      sha256: digest.sha256,
      ...(address === undefined ? {} : { address }),
    };
  } catch {
    return { ok: false };
  }
}

// What the confirmation page needs, read once (plan 04-07). The page shows nothing from this view
// until its variant is known; the sealed text is opened here and its hash proven before the view
// carries it, so a page built on it cannot show a text that does not match the stored hash.
export type PendingView =
  // Unknown id, malformed id, or another user's request: one answer, no oracle.
  | { kind: "not_found" }
  // The request is open but its text cannot be opened or does not match its hash.
  | { kind: "unreadable" }
  // Decided or expired: only facts, never the text (it is purged).
  | {
      kind: "decided";
      status: "confirmed" | "refused" | "expired";
      // Null for a held invitation: its address was sealed and is gone with the payload.
      recipientEmail: string | null;
      invitation: boolean;
      sizeChars: number;
      expiresAt: number;
      decidedAt: number | null;
      // When the confirmed message left (its creation time), otherwise null.
      sentAt: number | null;
      // Set for a held list send (plan 10-09): how many members got a message and how many did not
      // (null while the result was never recorded). No member and no address is stored.
      list: { sentCount: number | null; notSentCount: number | null } | null;
    }
  // An open held list send (plan 10-09): the owner's list (its name is the owner's own label, null if
  // the list is gone), the content and its options; the members are resolved by the page, never
  // stored. The sealed text is proven against its hash like any request's.
  | {
      kind: "list";
      id: string;
      listId: string;
      listName: string | null;
      sourceSenderEmail: string | null;
      createdAt: number;
      expiresAt: number;
      sizeChars: number;
      sha256: string;
      content: MessageContent;
      options: BriefOptions;
    }
  | {
      kind: "pending";
      id: string;
      recipientContactId: string;
      idemKey: string | null;
      recipient: {
        email: string;
        // The name the contact chose for themself: unverified, third-party text.
        name: string;
        contactSince: number | null;
      };
      // The verified e-mail of the sender of the message read last, when the request records one.
      sourceSenderEmail: string | null;
      // The recipient is that sender: the reply shape.
      sameSender: boolean;
      createdAt: number;
      expiresAt: number;
      sizeChars: number;
      sha256: string;
      content: MessageContent;
      // The options of a held brief (plan 10-03), read from the stored columns.
      options: BriefOptions;
      // Set for a held new version (plan 10-06): the version it replaces, its number once sent (the
      // highest of the chain plus one) and the day the replaced version was sent (null when that
      // message can no longer be read as the owner's own).
      version: {
        previousId: string;
        versionNo: number;
        previousCreatedAt: number | null;
      } | null;
      // Set for a held reply: the message it answers, as the replier received it (null fields when
      // that message can no longer be read).
      reply: {
        parentId: string;
        parentSenderEmail: string | null;
        parentReceivedAt: number | null;
      } | null;
    }
  // An open held invitation (plan 06-09): the exact typed address, opened from the sealed envelope,
  // unverified. The sealed text is proven against its hash like a contact request's.
  | {
      kind: "invitation";
      id: string;
      address: string;
      inviteeHmac: string;
      sourceSenderEmail: string | null;
      createdAt: number;
      expiresAt: number;
      sizeChars: number;
      sha256: string;
      brief: Brief;
    };

interface PendingViewRow {
  id: string;
  recipient_id: string | null;
  recipient_contact_id: string | null;
  invitee_hmac: string | null;
  content_sha256: string;
  size_chars: number;
  idem_key: string | null;
  ciphertext: unknown;
  wrap_ref: string | null;
  wrap: unknown;
  created_at: number;
  expires_at: number;
  status: PendingRow["status"];
  decided_at: number | null;
  source_sender_id: string | null;
  recipient_email: string | null;
  recipient_name: string | null;
  contact_since: number | null;
  source_email: string | null;
  sent_at: number | null;
  reply_to_id: string | null;
  canon_v: number | null;
  parent_sender_email: string | null;
  parent_received_at: number | null;
  read_once: number;
  template: string | null;
  supersedes_id: string | null;
  previous_created_at: number | null;
  version_top: number | null;
  list_id: string | null;
  list_name: string | null;
  sent_count: number | null;
  not_sent_count: number | null;
}

// One prepared statement, the owner in the WHERE. An open request past its validity is reported
// (and written) as expired. For an open request, the payload is opened under its own subject and
// the canonical text hashed again: any Vault error or difference from the stored hash is
// "unreadable". `ring` is null when the keyring cannot be built, which is unreadable too.
export async function getPendingView(
  db: D1Database,
  ring: Keyring | null,
  id: string,
  userId: string,
  now: number,
): Promise<PendingView> {
  if (!PENDING_ID.test(id)) {
    return { kind: "not_found" };
  }
  const row = await db
    .prepare(
      `SELECT p.id, p.recipient_id, p.recipient_contact_id, p.invitee_hmac, p.content_sha256,
              p.size_chars, p.idem_key, p.ciphertext, p.wrap_ref, p.wrap, p.created_at,
              p.expires_at, p.status, p.decided_at, p.source_sender_id,
              r."email" AS recipient_email, r."name" AS recipient_name,
              ct.created_at AS contact_since, s."email" AS source_email,
              m.created_at AS sent_at, p.reply_to_id AS reply_to_id, p.canon_v AS canon_v,
              ps."email" AS parent_sender_email, pm.created_at AS parent_received_at,
              p.read_once AS read_once, p.template AS template, p.supersedes_id AS supersedes_id,
              vm.created_at AS previous_created_at,
              p.list_id AS list_id, sl."name" AS list_name,
              p.sent_count AS sent_count, p.not_sent_count AS not_sent_count,
              (SELECT coalesce(MAX(t.version_no), 1) FROM message t
                WHERE t.version_of = coalesce(vm.version_of, vm."id")
                  AND t.sender_id = p.user_id) AS version_top
         FROM pending_send p
         LEFT JOIN send_list sl ON sl."id" = p.list_id AND sl.owner_id = p.user_id
         LEFT JOIN message vm ON vm."id" = p.supersedes_id AND vm.sender_id = p.user_id
         LEFT JOIN "user" r ON r."id" = p.recipient_id
         LEFT JOIN contact ct ON ct.id = p.recipient_contact_id AND ct.owner_id = p.user_id
         LEFT JOIN "user" s ON s."id" = p.source_sender_id
         LEFT JOIN message m ON m.id = p.message_id
         LEFT JOIN message pm ON pm.id = p.reply_to_id AND pm.recipient_id = p.user_id
         LEFT JOIN "user" ps ON ps."id" = pm.sender_id
        WHERE p.id = ?1 AND p.user_id = ?2`,
    )
    .bind(id, userId)
    .first<PendingViewRow>();
  if (!row) {
    return { kind: "not_found" };
  }
  const decided = (
    status: "confirmed" | "refused" | "expired",
    decidedAt: number | null,
  ): PendingView => ({
    kind: "decided",
    status,
    recipientEmail: row.recipient_email,
    invitation: row.invitee_hmac !== null,
    sizeChars: row.size_chars,
    expiresAt: row.expires_at,
    decidedAt,
    sentAt: status === "confirmed" ? row.sent_at : null,
    list:
      row.list_id === null
        ? null
        : { sentCount: row.sent_count, notSentCount: row.not_sent_count },
  });
  if (row.status === "confirmed" || row.status === "refused") {
    return decided(row.status, row.decided_at);
  }
  if (row.status === "expired") {
    return decided("expired", row.decided_at);
  }
  if (row.expires_at <= now) {
    // Only this request is closed here (the sweep and the next hold close the others).
    await db
      .prepare(
        `UPDATE pending_send
            SET status = 'expired', decided_at = ?1, ciphertext = NULL, wrap = NULL, wrap_ref = NULL
          WHERE id = ?2 AND user_id = ?3 AND status = 'pending' AND expires_at <= ?1`,
      )
      .bind(now, id, userId)
      .run();
    return decided("expired", now);
  }
  if (ring === null) {
    return { kind: "unreadable" };
  }
  const opened = await openPending(ring, {
    id: row.id,
    ciphertext: row.ciphertext,
    wrapRef: row.wrap_ref,
    wrap: row.wrap,
    inviteeHmac: row.invitee_hmac,
    replyToId: row.reply_to_id,
    canonV: row.canon_v,
  });
  if (!opened.ok || opened.sha256 !== row.content_sha256) {
    return { kind: "unreadable" };
  }
  if (row.invitee_hmac !== null) {
    if (opened.address === undefined || opened.content.kind !== "brief") {
      return { kind: "unreadable" };
    }
    return {
      kind: "invitation",
      id: row.id,
      address: opened.address,
      inviteeHmac: row.invitee_hmac,
      sourceSenderEmail: row.source_email,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      sizeChars: row.size_chars,
      sha256: row.content_sha256,
      brief: opened.content.brief,
    };
  }
  if (row.list_id !== null) {
    return {
      kind: "list",
      id: row.id,
      listId: row.list_id,
      listName: row.list_name,
      sourceSenderEmail: row.source_email,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      sizeChars: row.size_chars,
      sha256: row.content_sha256,
      content: opened.content,
      options: {
        readOnce: row.read_once === 1,
        template: isTemplateId(row.template) ? row.template : null,
      },
    };
  }
  if (
    row.recipient_id === null ||
    row.recipient_contact_id === null ||
    row.recipient_email === null
  ) {
    return { kind: "unreadable" };
  }
  return {
    kind: "pending",
    id: row.id,
    recipientContactId: row.recipient_contact_id,
    idemKey: row.idem_key,
    recipient: {
      email: row.recipient_email,
      name: row.recipient_name ?? "",
      contactSince: row.contact_since,
    },
    sourceSenderEmail: row.source_email,
    sameSender:
      row.source_sender_id !== null &&
      row.source_sender_id === row.recipient_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    sizeChars: row.size_chars,
    sha256: row.content_sha256,
    content: opened.content,
    options: {
      readOnce: row.read_once === 1,
      template: isTemplateId(row.template) ? row.template : null,
    },
    version:
      row.supersedes_id === null
        ? null
        : {
            previousId: row.supersedes_id,
            versionNo: (row.version_top ?? 1) + 1,
            previousCreatedAt: row.previous_created_at,
          },
    reply:
      row.reply_to_id === null
        ? null
        : {
            parentId: row.reply_to_id,
            parentSenderEmail: row.parent_sender_email,
            parentReceivedAt: row.parent_received_at,
          },
  };
}

// The recipient is no longer one of the user's contacts at the moment of the confirmation: the
// request is closed (status refused, payload purged) and nothing leaves. Only from "pending".
export async function markRecipientInvalid(
  db: D1Database,
  id: string,
  userId: string,
  now: number,
): Promise<{ changed: boolean }> {
  if (!PENDING_ID.test(id)) {
    return { changed: false };
  }
  const result = await db
    .prepare(
      `UPDATE pending_send
          SET status = 'refused', decided_at = ?1, ciphertext = NULL, wrap = NULL, wrap_ref = NULL
        WHERE id = ?2 AND user_id = ?3 AND status = 'pending'`,
    )
    .bind(now, id, userId)
    .run();
  return { changed: (result.meta.changes ?? 0) > 0 };
}
