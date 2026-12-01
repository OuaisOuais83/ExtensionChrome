// The sender's side of an invitation that holds a brief (plan 06-03, decision P12; UI-SPEC D56,
// D66). The invited person accepted: a phase-3 contact request exists and the brief is still
// sealed on the invitation. The sender's confirmation is the one moment it is released: the
// contact statements of phase 3 run first, and in the very same batch the brief becomes a message
// in state accepted for the invitee, with its key wrap, and the invitation's bytes are erased.
// No arrival notice is written: the invitee is told by the contact_confirmed notice alone (D66).
import {
  confirmRequestStatements,
  INVITATION_ID_PATTERN,
  LIST_LIMIT,
  rejectRequestStatement,
} from "../contacts.ts";
import { MESSAGE_TTL_MS } from "../send-message.ts";
import {
  dayCapOf,
  nextSlotAt,
  serviceLimited,
  windowCounts,
} from "./create.ts";
import { INVITE_ID_PATTERN } from "./crypto.ts";
import {
  effectiveInvitationState,
  type InvitationState,
  senderFacingState,
} from "./state.ts";

export interface InvitationOfRequest {
  id: string;
  senderId: string;
  messageId: string;
  state: string;
  claimedBy: string | null;
  expiresAt: number;
}

// The invitation a phase-3 contact request was born from, or null for a plain phase-3 request.
export async function invitationForRequest(
  db: D1Database,
  requestId: string,
): Promise<InvitationOfRequest | null> {
  if (!INVITATION_ID_PATTERN.test(requestId)) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT id, sender_id, message_id, state, claimed_by, expires_at
         FROM brief_invitation WHERE request_id = ?1`,
    )
    .bind(requestId)
    .first<{
      id: string;
      sender_id: string;
      message_id: string;
      state: string;
      claimed_by: string | null;
      expires_at: number;
    }>();
  return row
    ? {
        id: row.id,
        senderId: row.sender_id,
        messageId: row.message_id,
        state: row.state,
        claimedBy: row.claimed_by,
        expiresAt: row.expires_at,
      }
    : null;
}

// The Vault kind of the one wrap a held brief carries (seal returns exactly one, kind « kms »).
const KMS_KIND = "kms";

export async function confirmInvitationRequest(
  db: D1Database,
  requestId: string,
  senderId: string,
  now: number,
): Promise<{ changed: boolean; notificationId: string | null }> {
  if (!INVITATION_ID_PATTERN.test(requestId)) {
    return { changed: false, notificationId: null };
  }
  // The claimed request of this sender, with a brief still held for it. Every condition is
  // checked again inside the statements; this read only supplies the invitee for the notice.
  const claimed = await db
    .prepare(
      `SELECT ci.invitee_id AS invitee_id
         FROM contact_invitation ci
         JOIN brief_invitation bi ON bi.request_id = ci.id
        WHERE ci.id = ?1 AND ci.inviter_id = ?2 AND ci.state = 'claimed'
          AND ci.silenced_at IS NULL AND ci.expires_at > ?3
          AND bi.state = 'claimed' AND bi.ciphertext IS NOT NULL`,
    )
    .bind(requestId, senderId, now)
    .first<{ invitee_id: string }>();
  if (!claimed) {
    return { changed: false, notificationId: null };
  }
  const confirm = await confirmRequestStatements(
    db,
    requestId,
    senderId,
    claimed.invitee_id,
    now,
  );
  const results = await db.batch([
    ...confirm.statements,
    // (a) The message, only when THIS batch confirmed the request (same resolved_at) and both
    // directed contact rows are active: the brief reaches nobody the contact does not cover.
    db
      .prepare(
        `INSERT INTO message
           (id, sender_id, recipient_id, idem_key, state, content_sha256, size_chars, size_bytes,
            canon_v, ciphertext, created_at, expires_at, accepted_at, accepted_via)
         SELECT bi.message_id, bi.sender_id, bi.claimed_by, 'invite:' || bi.id, 'accepted',
                bi.content_sha256, bi.size_chars, bi.size_bytes, bi.canon_v, bi.ciphertext,
                bi.created_at, ?2 + ${MESSAGE_TTL_MS}, bi.claimed_at, 'web'
           FROM brief_invitation bi
          WHERE bi.request_id = ?1 AND bi.state = 'claimed' AND bi.ciphertext IS NOT NULL
            AND EXISTS (SELECT 1 FROM contact_invitation ci
                         WHERE ci.id = bi.request_id AND ci.state = 'confirmed'
                           AND ci.resolved_at = ?2)
            AND EXISTS (SELECT 1 FROM contact
                         WHERE owner_id = bi.sender_id AND contact_user_id = bi.claimed_by
                           AND status = 'active')
            AND EXISTS (SELECT 1 FROM contact
                         WHERE owner_id = bi.claimed_by AND contact_user_id = bi.sender_id
                           AND status = 'active')`,
      )
      .bind(requestId, now),
    // (b) The wrap is written only next to the ciphertext it opens (the phase-3 rule).
    db
      .prepare(
        `INSERT INTO message_key (message_id, kind, key_ref, wrapped, created_at)
         SELECT bi.message_id, '${KMS_KIND}', bi.wrap_ref, bi.wrap, ?2
           FROM brief_invitation bi
          WHERE bi.request_id = ?1 AND bi.state = 'claimed'
            AND bi.wrap IS NOT NULL AND bi.wrap_ref IS NOT NULL
            AND EXISTS (SELECT 1 FROM message m
                         WHERE m.id = bi.message_id AND m.ciphertext = bi.ciphertext)`,
      )
      .bind(requestId, now),
    // (c) The invitation closes and its bytes go, only once the message exists.
    db
      .prepare(
        `UPDATE brief_invitation
            SET state = 'confirmed', resolved_at = ?2, ciphertext = NULL, wrap = NULL,
                wrap_ref = NULL, erased_at = ?2, invitee_hmac = NULL, invitee_hint = NULL
          WHERE request_id = ?1 AND state = 'claimed'
            AND EXISTS (SELECT 1 FROM message WHERE id = brief_invitation.message_id)`,
      )
      .bind(requestId, now),
  ]);
  const changed = results[0]?.meta.changes === 1;
  return { changed, notificationId: changed ? confirm.notificationId : null };
}

// What the sender's confirmation page shows of an invitation-born request (plan 06-10, UI-SPEC P44,
// D56, D77): the claimer's verified address in full, the name they chose (untrusted), the dates and
// the size of the brief that waits. Never the text. `expired` says that the time ran out while the
// stored state still reads claimed: the page then sends the sender to the expired share page and
// no decision is taken.
export interface InvitationRequestView {
  expired: boolean;
  invitationId: string;
  inviteeEmail: string;
  inviteeName: string;
  claimedAt: number;
  sentAt: number;
  sizeChars: number;
  expiresAt: number;
}

// The invitation-born request of this sender that can still be decided, or that ran out its time
// (read-time expiry, D77). A silenced claim, a handled one, another sender's and an unknown or
// malformed id are one answer: null, the phase-3 404.
export async function getInvitationRequestView(
  db: D1Database,
  requestId: string,
  senderId: string,
  now: number,
): Promise<InvitationRequestView | null> {
  if (!INVITATION_ID_PATTERN.test(requestId)) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT bi.id AS id, bi.state AS state, bi.expires_at AS expires_at,
              bi.size_chars AS size_chars, bi.created_at AS created_at,
              COALESCE(bi.claimed_at, ci.claimed_at) AS claimed_at,
              ci.silenced_at AS silenced_at, u."email" AS email, u."name" AS name
         FROM brief_invitation bi
         JOIN contact_invitation ci ON ci.id = bi.request_id
         JOIN "user" u ON u."id" = bi.claimed_by
        WHERE bi.request_id = ?1 AND bi.sender_id = ?2 AND ci.inviter_id = ?2`,
    )
    .bind(requestId, senderId)
    .first<{
      id: string;
      state: string;
      expires_at: number;
      size_chars: number;
      created_at: number;
      claimed_at: number | null;
      silenced_at: number | null;
      email: string;
      name: string | null;
    }>();
  if (!row || row.silenced_at !== null) {
    return null;
  }
  const effective = effectiveInvitationState(row, now);
  if (effective !== "claimed" && effective !== "expired") {
    return null;
  }
  return {
    expired: effective === "expired",
    invitationId: row.id,
    inviteeEmail: row.email,
    inviteeName: row.name ?? "",
    claimedAt: Number(row.claimed_at ?? row.created_at),
    sentAt: row.created_at,
    sizeChars: row.size_chars,
    expiresAt: row.expires_at,
  };
}

// The sender refuses the request of an invitation (UI-SPEC D56, P44): the phase-3 refusal and the
// end of the invitation are one batch. The second statement acts only when the first one applied
// (same resolved_at), so the brief is erased exactly when the request was refused, and a request
// that is silenced, handled, expired or another sender's changes nothing. No notification is
// written: the invited person is not told of the refusal (decision P9).
export async function rejectInvitationRequest(
  db: D1Database,
  requestId: string,
  senderId: string,
  now: number,
): Promise<{ changed: boolean }> {
  if (!INVITATION_ID_PATTERN.test(requestId)) {
    return { changed: false };
  }
  const results = await db.batch([
    rejectRequestStatement(db, requestId, senderId, now),
    db
      .prepare(
        `UPDATE brief_invitation
            SET state = 'sender_declined', resolved_at = ?3, ciphertext = NULL, wrap = NULL,
                wrap_ref = NULL, erased_at = ?3
          WHERE request_id = ?1 AND sender_id = ?2 AND state = 'claimed' AND expires_at > ?3
            AND EXISTS (SELECT 1 FROM contact_invitation ci
                         WHERE ci.id = brief_invitation.request_id AND ci.state = 'rejected'
                           AND ci.resolved_at = ?3)`,
      )
      .bind(requestId, senderId, now),
  ]);
  return { changed: results[0]?.meta.changes === 1 };
}

// What the invited person's guide shows (plan 06-10, UI-SPEC P36, D64, D77): where the invitation
// stands for the person who claimed it. « waiting »: claimed, the sender has not decided and the
// time has not run out (a claim the sender silenced reads the same, D76). « released »: the sender
// confirmed and the brief is a message of theirs. « ended »: the sender refused, the time ran out
// (stored or read-time) or the invitation ended in any other way; one neutral word for all, so the
// page tells nothing about why.
export type GuideVariant = "waiting" | "released" | "ended";

export interface GuideView {
  variant: GuideVariant;
  // The sender's verified address (the invitee has claimed: it is theirs to see, as on P35).
  senderEmail: string;
  expiresAt: number;
  // The message the brief became once released; the page links it only for « released ».
  messageId: string;
  // The two were contacts before this confirmation (the « déjà » flash of the released variant).
  alreadyContacts: boolean;
  // At least one Claude is connected to the account. Not looked up for an ended invitation.
  connected: boolean;
}

// The invitation as its claimer sees it, or null for anybody else: the claimer is part of the WHERE,
// so another account, the sender and an unknown or malformed id are one answer (T-06-49). The
// connected-Claude predicate is the caller's (it needs the OAuth store, not only D1).
export async function getGuideView(
  db: D1Database,
  invitationId: string,
  userId: string,
  now: number,
  isConnected: (userId: string) => Promise<boolean>,
): Promise<GuideView | null> {
  if (!INVITE_ID_PATTERN.test(invitationId)) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT bi.state AS state, bi.expires_at AS expires_at, bi.message_id AS message_id,
              s."email" AS sender_email,
              EXISTS (SELECT 1 FROM contact c
                       WHERE c.owner_id = bi.claimed_by AND c.contact_user_id = bi.sender_id
                         AND c.status = 'active'
                         AND c.created_at < COALESCE(bi.resolved_at, 0)) AS already
         FROM brief_invitation bi
         JOIN "user" s ON s."id" = bi.sender_id
        WHERE bi.id = ?1 AND bi.claimed_by = ?2`,
    )
    .bind(invitationId, userId)
    .first<{
      state: string;
      expires_at: number;
      message_id: string;
      sender_email: string;
      already: number;
    }>();
  if (!row) {
    return null;
  }
  const effective = effectiveInvitationState(row, now);
  const variant: GuideVariant =
    effective === "claimed"
      ? "waiting"
      : effective === "confirmed"
        ? "released"
        : "ended";
  return {
    variant,
    senderEmail: row.sender_email,
    expiresAt: row.expires_at,
    messageId: row.message_id,
    alreadyContacts: row.already === 1,
    connected: variant === "ended" ? false : await isConnected(userId),
  };
}

// What the sender's web pages show of one invitation of theirs (plan 06-08, UI-SPEC P42, D74, D76,
// D77). The state is the sender-facing one: read-time expiry applied, an inert row and a silenced
// claim read as pending, a report reads as a refusal. The invited person's verified address is
// carried only for a claimed or confirmed invitation (a silenced claim is shown as pending and
// carries none).
export interface SenderInvitationRow {
  id: string;
  messageId: string;
  state: InvitationState;
  // The masked hint, or an empty string once it was erased (a confirmed invitation keeps none).
  hint: string;
  email: string | null;
  sizeChars: number;
  linkEpoch: number;
  createdAt: number;
  expiresAt: number;
  claimedAt: number | null;
  resolvedAt: number | null;
  requestId: string | null;
}

interface InvitationRecord {
  id: string;
  message_id: string;
  state: string;
  inert: number;
  invitee_hint: string | null;
  size_chars: number;
  link_epoch: number;
  created_at: number;
  expires_at: number;
  claimed_at: number | null;
  resolved_at: number | null;
  request_id: string | null;
  invitee_email: string | null;
  silenced_at: number | null;
}

const SENDER_COLUMNS = `bi.id, bi.message_id, bi.state, bi.inert, bi.invitee_hint, bi.size_chars,
       bi.link_epoch, bi.created_at, bi.expires_at, bi.claimed_at, bi.resolved_at,
       bi.request_id, u."email" AS invitee_email, ci.silenced_at AS silenced_at`;

const SENDER_JOINS = `FROM brief_invitation bi
       LEFT JOIN "user" u ON u."id" = bi.claimed_by
       LEFT JOIN contact_invitation ci ON ci.id = bi.request_id`;

function viewOf(record: InvitationRecord, now: number): SenderInvitationRow {
  const state = senderFacingState(
    {
      state: record.state,
      expires_at: record.expires_at,
      inert: record.inert,
      silenced: record.silenced_at !== null,
    },
    now,
  );
  const shown = state === "claimed" || state === "confirmed";
  return {
    id: record.id,
    messageId: record.message_id,
    state,
    hint: record.invitee_hint ?? "",
    email: shown ? record.invitee_email : null,
    sizeChars: record.size_chars,
    linkEpoch: record.link_epoch,
    createdAt: record.created_at,
    expiresAt: record.expires_at,
    claimedAt: record.claimed_at,
    resolvedAt: record.resolved_at,
    requestId: state === "claimed" ? record.request_id : null,
  };
}

// One invitation of this sender, for the share page. A malformed id never reaches the database; a
// foreign or unknown id is the same null (the sender is in the WHERE, T-06-36).
export async function getShareView(
  db: D1Database,
  id: string,
  senderId: string,
  now: number,
): Promise<SenderInvitationRow | null> {
  if (!INVITE_ID_PATTERN.test(id)) {
    return null;
  }
  const record = await db
    .prepare(
      `SELECT ${SENDER_COLUMNS} ${SENDER_JOINS}
        WHERE bi.id = ?1 AND bi.sender_id = ?2`,
    )
    .bind(id, senderId)
    .first<InvitationRecord>();
  return record ? viewOf(record, now) : null;
}

// The sender retires an invitation they cannot recall otherwise (decision P9, UI-SPEC D67): one
// statement moves a pending one, whose time has not run out, to revoked and erases the held brief,
// and the same batch closes the phase-3 request of a silenced claim. A silenced claim reads as
// pending on every sender view, so retiring it must work exactly like retiring a pending one;
// otherwise the button would tell the sender that a claim exists. A claim the sender can see
// (claimed, not silenced) is ended from the request page, never from here.
export async function retireInvitation(
  db: D1Database,
  id: string,
  senderId: string,
  now: number,
): Promise<{ changed: boolean }> {
  if (!INVITE_ID_PATTERN.test(id)) {
    return { changed: false };
  }
  const results = await db.batch([
    db
      .prepare(
        `UPDATE brief_invitation
            SET state = 'revoked', resolved_at = ?3, ciphertext = NULL, wrap = NULL,
                wrap_ref = NULL, erased_at = ?3
          WHERE id = ?1 AND sender_id = ?2 AND expires_at > ?3
            AND (state = 'pending'
                 OR (state = 'claimed'
                     AND EXISTS (SELECT 1 FROM contact_invitation ci
                                  WHERE ci.id = brief_invitation.request_id
                                    AND ci.silenced_at IS NOT NULL)))`,
      )
      .bind(id, senderId, now),
    db
      .prepare(
        `UPDATE contact_invitation SET state = 'revoked', resolved_at = ?3
          WHERE state = 'claimed' AND silenced_at IS NOT NULL
            AND id = (SELECT request_id FROM brief_invitation
                       WHERE id = ?1 AND sender_id = ?2 AND state = 'revoked'
                         AND resolved_at = ?3)`,
      )
      .bind(id, senderId, now),
  ]);
  return { changed: results[0]?.meta.changes === 1 };
}

// The invitations of this sender, newest first, one more than shown so the page can say there are
// more than it lists (the phase-3 note).
export async function listSenderInvitations(
  db: D1Database,
  senderId: string,
  now: number,
): Promise<{ rows: SenderInvitationRow[]; more: boolean }> {
  const result = await db
    .prepare(
      `SELECT ${SENDER_COLUMNS} ${SENDER_JOINS}
        WHERE bi.sender_id = ?1
        ORDER BY bi.created_at DESC, bi.id
        LIMIT ?2`,
    )
    .bind(senderId, LIST_LIMIT + 1)
    .all<InvitationRecord>();
  const rows = result.results.map((record) => viewOf(record, now));
  return { rows: rows.slice(0, LIST_LIMIT), more: rows.length > LIST_LIMIT };
}

export interface InvitationCounter {
  // Invitations this sender created in the last 24 hours (an inert one counts, as for the cap).
  count24h: number;
  // The cap of the rolling 24 hours that applies to this account (the smaller one while young).
  cap: number;
  // When the cap is reached: the first instant one more can be created.
  nextAt: number | null;
  // The suspension by reports and the service breaker, one flag: the page cannot tell which.
  serviceLimited: boolean;
}

// The helper of /contacts (INV-04): the count and the cap read with the conditions of the creation
// INSERT, so what the sender reads is what the tool enforces.
export async function invitationCounter(
  db: D1Database,
  sender: { id: string },
  now: number,
): Promise<InvitationCounter> {
  const [counts, cap] = await Promise.all([
    windowCounts(db, sender.id, now),
    dayCapOf(db, sender.id, now),
  ]);
  const day = counts?.day ?? 0;
  return {
    count24h: day,
    cap,
    nextAt: day >= cap ? await nextSlotAt(db, sender.id, now, day, cap) : null,
    serviceLimited: counts ? serviceLimited(counts) : false,
  };
}
