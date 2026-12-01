// The sender's side of an invitation that holds a brief (plan 06-03, decision P12; UI-SPEC D56,
// D66). The invited person accepted: a phase-3 contact request exists and the brief is still
// sealed on the invitation. The sender's confirmation is the one moment it is released: the
// contact statements of phase 3 run first, and in the very same batch the brief becomes a message
// in state accepted for the invitee, with its key wrap, and the invitation's bytes are erased.
// No arrival notice is written: the invitee is told by the contact_confirmed notice alone (D66).
import {
  confirmRequestStatements,
  INVITATION_ID_PATTERN,
} from "../contacts.ts";
import { MESSAGE_TTL_MS } from "../send-message.ts";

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
