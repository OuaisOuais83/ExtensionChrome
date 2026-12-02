// The withdrawal of a skill by its sender (plan 09-09, SKILL-01, decisions E11, S15, B2, B3; threats
// T-09-45 to T-09-48).
//
// Why recall's « too late » does not apply to a skill (E11, S15): a brief that a Claude has read cannot be
// taken back, because the text is already in that conversation; a skill is different: it may be
// installed in the person's Claude and keep acting long after it was read, so the sender needs a way to
// say « stop », and the recipient needs to be told. The withdrawal therefore works in every open state,
// even after a read (and past the 30-day validity while an install holds the skill), and it is its own act:
// the generic recall of a brief or a reply never matches a skill.
//
// ONE batch, the sender in every WHERE:
//   1. the message becomes « recalled », its content and its key wraps are erased (the sender never
//      reads it again, and nobody can open it: HopBrief holds no copy but the one the recipient keeps);
//   2. the pending arrival e-mail of that message, if it was not sent yet, is suppressed;
//   3. the install of that message, if there is one that still holds, gets withdrawn_at. Its sealed
//      copy is KEPT (S9): the page must still say which skill to deactivate. withdrawn_at lifts nothing:
//      the hold of the recipient ends only on removed_at (their own act) or replaced_at (S11, T-09-45);
//   4. one skill_withdrawn notification is queued for the owner of that install (metadata only, B2).
// Every statement after the first acts only when the first one recalled this very row at this very
// instant, so a double submit, a stranger and a message that was not recalled change nothing and queue
// nothing.
import { MESSAGE_ID_PATTERN } from "./message-state.ts";
import {
  notificationId,
  notificationStatement,
  readNotification,
} from "./notify.ts";

export type WithdrawOutcome =
  // This call withdrew the skill.
  | "withdrawn"
  // Refused, already withdrawn, past its validity with no install holding it, or its install already
  // closed (marked removed or replaced): nothing to withdraw.
  | "already_closed"
  // No such skill for this sender: unknown, malformed, a brief or a reply, someone else's.
  | "not_found";

export interface WithdrawResult {
  outcome: WithdrawOutcome;
  // The e-mail row to dispatch after the answer; null when none was queued (no install holds the
  // skill, or the row was already there and handled).
  notificationId: string | null;
}

export async function withdrawSkill(
  db: D1Database,
  input: { messageId: string; senderId: string; now: number },
): Promise<WithdrawResult> {
  const { messageId, senderId, now } = input;
  const none = (outcome: WithdrawOutcome): WithdrawResult => ({
    outcome,
    notificationId: null,
  });
  if (!MESSAGE_ID_PATTERN.test(messageId)) {
    return none("not_found");
  }
  // The recipient is known before the batch (it never changes); the sender is in the WHERE, so a skill
  // that is not this sender's is a plain « not found », like a brief or a reply.
  const row = await db
    .prepare(
      `SELECT recipient_id FROM message
        WHERE id = ?1 AND sender_id = ?2 AND canon_v = 3 AND reply_to_id IS NULL`,
    )
    .bind(messageId, senderId)
    .first<{ recipient_id: string }>();
  if (!row) {
    return none("not_found");
  }
  const recalledHere = `EXISTS (SELECT 1 FROM message
                         WHERE id = ?1 AND sender_id = ?2 AND state = 'recalled'
                           AND recalled_at = ?3)`;
  const refId = messageId;
  const ntfId = await notificationId("skill_withdrawn", refId);
  const [recall] = await db.batch([
    // Open and not erased, or kept open by an install that still holds the skill (then past its
    // validity too): the state words of the sender's page are effectiveState, this is its twin.
    db
      .prepare(
        `UPDATE message
            SET state = 'recalled', recalled_at = ?3, ciphertext = NULL, purged_at = ?3
          WHERE id = ?1 AND sender_id = ?2 AND canon_v = 3 AND reply_to_id IS NULL
            AND state IN ('delivered', 'accepted', 'read', 'expired')
            AND ((state <> 'expired' AND expires_at > ?3 AND purged_at IS NULL)
                 OR EXISTS (SELECT 1 FROM skill_install i
                             WHERE i.message_id = message."id"
                               AND i.removed_at IS NULL AND i.replaced_at IS NULL))`,
      )
      .bind(messageId, senderId, now),
    db
      .prepare(
        `DELETE FROM message_key WHERE message_id = ?1 AND ${recalledHere}`,
      )
      .bind(messageId, senderId, now),
    db
      .prepare(
        `UPDATE notification SET state = 'suppressed'
          WHERE kind = 'message_received' AND ref_id = ?1 AND state = 'pending'
            AND ${recalledHere}`,
      )
      .bind(messageId, senderId, now),
    // The copy of the install is kept (S9); only the date is written, and never removed_at or
    // replaced_at (S11).
    db
      .prepare(
        `UPDATE skill_install SET withdrawn_at = ?3
          WHERE message_id = ?1 AND sender_id = ?2 AND withdrawn_at IS NULL
            AND removed_at IS NULL AND replaced_at IS NULL
            AND ${recalledHere}`,
      )
      .bind(messageId, senderId, now),
    notificationStatement(db, {
      id: ntfId,
      kind: "skill_withdrawn",
      refId,
      userId: row.recipient_id,
      actorId: senderId,
      now,
    }),
  ]);
  if ((recall?.meta.changes ?? 0) === 1) {
    // The row exists only when an install held the skill in this very batch (B2): none for a skill
    // that was never decided.
    const queued = await readNotification(db, "skill_withdrawn", refId);
    return {
      outcome: "withdrawn",
      notificationId: queued?.state === "pending" ? queued.id : null,
    };
  }
  return none("already_closed");
}
