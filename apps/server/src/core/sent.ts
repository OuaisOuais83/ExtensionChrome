// What a sender may see of the messages they sent, and the one thing they may do to a message that
// has not reached the recipient's Claude: recall it (UI-SPEC P22 to P24b, D37 to D41, D52, D53;
// plan 05-01). Every query carries the signed-in user as sender: the recipient, a stranger and an
// unknown id match no row, so the pages built on it are no oracle.
//
// The sealed payload is never read here: the module reports metadata and states, and the only
// thing it does to the payload is destroy it, in the same batch as the state change. It does not
// touch the read window of the recipient or any held send (D52): a recall changes a message, never
// what the reader of that message has already taken from it.
import {
  effectiveState,
  isRecallable,
  MESSAGE_ID_PATTERN,
  type SentState,
} from "./message-state.ts";

// The 50 most recent messages are listed; one more is read to know whether there are others.
export const SENT_PAGE_SIZE = 50;

export interface SentRow {
  id: string;
  // The recipient's verified address.
  recipientEmail: string;
  // The name the recipient chose, raw, only while they are still an active contact of the sender;
  // null otherwise. Third-party text: a caller shows it in an untrusted box with its label.
  recipientName: string | null;
  recipientActive: boolean;
  // Through effectiveState: a message past its validity is « expired » here.
  state: SentState;
  createdAt: number;
  sizeChars: number;
  acceptedAt: number | null;
  refusedAt: number | null;
  readAt: number | null;
  recalledAt: number | null;
  expiresAt: number;
  contentSha256: string;
  recallable: boolean;
}

interface SentDbRow {
  id: string;
  recipient_email: string;
  recipient_name: string;
  recipient_active: number;
  state: string;
  created_at: number;
  size_chars: number;
  accepted_at: number | null;
  refused_at: number | null;
  read_at: number | null;
  recalled_at: number | null;
  expires_at: number;
  content_sha256: string;
}

// The contact row of the sender for the recipient, active only: an ended contact keeps its
// messages in the list, but its chosen name is no longer shown.
const SENT_QUERY = `SELECT m."id" AS id, u."email" AS recipient_email, u."name" AS recipient_name,
          (c.contact_user_id IS NOT NULL) AS recipient_active, m.state, m.created_at,
          m.size_chars, m.accepted_at, m.refused_at, m.read_at, m.recalled_at, m.expires_at,
          m.content_sha256
     FROM message m
     JOIN "user" u ON u."id" = m.recipient_id
     LEFT JOIN contact c ON c.owner_id = m.sender_id AND c.contact_user_id = m.recipient_id
                        AND c.status = 'active'`;

function toSentRow(row: SentDbRow, now: number): SentRow {
  const recipientActive = row.recipient_active === 1;
  return {
    id: row.id,
    recipientEmail: row.recipient_email,
    recipientName: recipientActive ? row.recipient_name : null,
    recipientActive,
    state: effectiveState(row, now),
    createdAt: row.created_at,
    sizeChars: row.size_chars,
    acceptedAt: row.accepted_at,
    refusedAt: row.refused_at,
    readAt: row.read_at,
    recalledAt: row.recalled_at,
    expiresAt: row.expires_at,
    contentSha256: row.content_sha256,
    recallable: isRecallable(row, now),
  };
}

export interface SentList {
  rows: SentRow[];
  more: boolean;
  // Whether the sender has at least one active contact: the empty list offers « Inviter un
  // contact » only to someone who has none.
  hasContact: boolean;
}

export async function listSent(
  db: D1Database,
  senderId: string,
  now: number,
): Promise<SentList> {
  const [list, contacts] = await db.batch<SentDbRow | { n: number }>([
    db
      .prepare(
        `${SENT_QUERY}
    WHERE m.sender_id = ?1
    ORDER BY m.created_at DESC, m."id"
    LIMIT ${SENT_PAGE_SIZE + 1}`,
      )
      .bind(senderId),
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM contact WHERE owner_id = ?1 AND status = 'active'",
      )
      .bind(senderId),
  ]);
  const found = (list?.results ?? []) as SentDbRow[];
  const rows = found.map((row) => toSentRow(row, now));
  const count = (contacts?.results[0] as { n: number } | undefined)?.n ?? 0;
  return {
    rows: rows.slice(0, SENT_PAGE_SIZE),
    more: rows.length > SENT_PAGE_SIZE,
    hasContact: count > 0,
  };
}

// One sent message, or null for an unknown id, a malformed one and every message that belongs to
// someone else (the recipient included). The format is checked before any query.
export async function getSentView(
  db: D1Database,
  id: string,
  senderId: string,
  now: number,
): Promise<SentRow | null> {
  if (!MESSAGE_ID_PATTERN.test(id)) {
    return null;
  }
  const row = await db
    .prepare(`${SENT_QUERY} WHERE m."id" = ?1 AND m.sender_id = ?2`)
    .bind(id, senderId)
    .first<SentDbRow>();
  return row ? toSentRow(row, now) : null;
}

export type RecallOutcome =
  | "recalled"
  // A connected Claude has already been handed the text: it cannot be taken back (D39).
  | "too_late"
  // Refused, recalled, past its validity, or no longer in an open state.
  | "already_closed"
  // No such message for this sender (unknown, malformed, someone else's).
  | "not_found";

export interface RecallResult {
  changed: boolean;
  outcome: RecallOutcome;
}

// One db.batch is one transaction (UI-SPEC P24b, D41, D53). The first statement is the decision:
// the sender, the open state, the absence of a read and the validity are all in its WHERE, so a
// double submit, a stranger, a read that landed first and an expired message change nothing. The
// two others act only when that statement recalled this very row at this very instant, so a wrap
// or a notification of a message that was not recalled is never touched.
export async function recallMessage(
  db: D1Database,
  id: string,
  senderId: string,
  now: number,
): Promise<RecallResult> {
  if (!MESSAGE_ID_PATTERN.test(id)) {
    return { changed: false, outcome: "not_found" };
  }
  const recalledHere = `EXISTS (SELECT 1 FROM message
                         WHERE id = ?1 AND sender_id = ?2 AND state = 'recalled'
                           AND recalled_at = ?3)`;
  const [recall] = await db.batch([
    db
      .prepare(
        `UPDATE message
            SET state = 'recalled', recalled_at = ?3, ciphertext = NULL, purged_at = ?3
          WHERE id = ?1 AND sender_id = ?2 AND state IN ('delivered', 'accepted')
            AND read_at IS NULL AND expires_at > ?3`,
      )
      .bind(id, senderId, now),
    db
      .prepare(
        `DELETE FROM message_key WHERE message_id = ?1 AND ${recalledHere}`,
      )
      .bind(id, senderId, now),
    db
      .prepare(
        `UPDATE notification SET state = 'suppressed'
          WHERE kind = 'message_received' AND ref_id = ?1 AND state = 'pending'
            AND ${recalledHere}`,
      )
      .bind(id, senderId, now),
  ]);
  if ((recall?.meta.changes ?? 0) === 1) {
    return { changed: true, outcome: "recalled" };
  }
  // Nothing changed: one read says why, for the log and for the page that answers.
  const row = await db
    .prepare(
      "SELECT state, read_at FROM message WHERE id = ?1 AND sender_id = ?2",
    )
    .bind(id, senderId)
    .first<{ state: string; read_at: number | null }>();
  if (!row) {
    return { changed: false, outcome: "not_found" };
  }
  if (row.read_at !== null || row.state === "read") {
    return { changed: false, outcome: "too_late" };
  }
  return { changed: false, outcome: "already_closed" };
}
