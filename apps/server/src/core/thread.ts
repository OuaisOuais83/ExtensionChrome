// The thread of a message, as one of its two people sees it (plan 08-04, UI-SPEC D122). A reply is
// a message of its own, linked to the message it answers by reply_to_id and to the root of the
// chain by thread_id (NULL on the root). By construction the recipient of a reply is the sender of
// its parent, so every message of a thread was sent or received by both people of the pair.
//
// Metadata only: an id, a direction, the other person's verified address, the creation time and the
// state. The sealed payload, its keys and its receipt are never selected here, and nothing a person
// wrote can reach an item. The viewer is in the WHERE of both reads: a stranger, an unknown id and
// a malformed one match no row, so the answer is an empty list and no oracle.
import {
  effectiveState,
  MESSAGE_ID_PATTERN,
  type SentState,
} from "./message-state.ts";

export interface ThreadItem {
  id: string;
  // The viewer sent this message (otherwise the viewer received it).
  mine: boolean;
  // The verified address of the other person of the message.
  otherEmail: string;
  createdAt: number;
  // Through the read-time rule: a message past its validity is « expired ».
  state: SentState;
  // The message the page is about.
  isCurrent: boolean;
}

interface ThreadDbRow {
  id: string;
  mine: number;
  other_email: string;
  created_at: number;
  state: string;
  expires_at: number;
}

// The items of the thread of `messageId` that `viewerId` sent or received, oldest first, at most 50.
// An empty list when the message is not one of the viewer's.
export async function threadFor(
  db: D1Database,
  messageId: string,
  viewerId: string,
  now: number,
): Promise<ThreadItem[]> {
  if (!MESSAGE_ID_PATTERN.test(messageId)) {
    return [];
  }
  // The root of the chain: the thread id of a reply, the id of a root. The viewer is in the WHERE.
  const own = await db
    .prepare(
      `SELECT m."id" AS id, m.thread_id
         FROM message m
        WHERE m."id" = ?1 AND (m.sender_id = ?2 OR m.recipient_id = ?2)`,
    )
    .bind(messageId, viewerId)
    .first<{ id: string; thread_id: string | null }>();
  if (!own) {
    return [];
  }
  const root = own.thread_id ?? own.id;
  const result = await db
    .prepare(
      `SELECT m."id" AS id, (m.sender_id = ?2) AS mine,
              CASE WHEN m.sender_id = ?2 THEN r."email" ELSE s."email" END AS other_email,
              m.created_at, m.state, m.expires_at
         FROM message m
         JOIN "user" s ON s."id" = m.sender_id
         JOIN "user" r ON r."id" = m.recipient_id
        WHERE (m."id" = ?1 OR m.thread_id = ?1)
          AND (m.sender_id = ?2 OR m.recipient_id = ?2)
        ORDER BY m.created_at, m."id"
        LIMIT 50`,
    )
    .bind(root, viewerId)
    .all<ThreadDbRow>();
  return result.results.map((row) => ({
    id: row.id,
    mine: row.mine === 1,
    otherEmail: row.other_email,
    createdAt: row.created_at,
    state: effectiveState(row, now),
    isCurrent: row.id === messageId,
  }));
}
