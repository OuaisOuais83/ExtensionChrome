// Progress on the actions of a brief and the consent to share it (plan 10-10, BRIEF-03, 10-CONTEXT
// F8 and G20, UI-SPEC D158 and D165). The sender attaches the actions; only the RECIPIENT ticks them
// and decides whether the sender may see the progress, on the web, through same-origin POSTs. No MCP
// tool reaches either write: this module is imported by the web pages and by the sender's read
// models only.
//
// The recipient is in the WHERE of every write (a stranger, the sender and an unknown id change
// nothing and tell nothing). The progress is a bitmask in message.actions_done (bit i - 1 is action
// i), bounded in SQL by `(1 << action_count) - 1`, so no caller can set a bit outside the actions
// the brief has. The sender reads it only through progressForSender, whose WHERE holds the consent:
// before consent nothing comes back, not a count, not a date.
//
// Nothing here stores or returns the text of an action (the text lives in the sealed brief), and
// nothing here logs: the pages log closed outcomes only.
import { ACTION_LIMITS } from "@relay/shared";
import { MESSAGE_ID_PATTERN } from "./message-state.ts";

// What the recipient may change: a canonical form 4 brief with actions, accepted (or handed to
// their Claude), still valid, its text still held. The twin of the reading page that shows the
// checklist.
const WRITABLE = `id = ?1 AND recipient_id = ?2 AND state IN ('accepted', 'read')
            AND expires_at > ?3 AND ciphertext IS NOT NULL AND canon_v = 4 AND action_count > 0`;

// What the recipient may always withdraw (quick fix 2026-12-03, finding 2): their own brief with
// actions, whatever its state, its text or its validity. Withdrawing only ever takes something away
// from the sender, so no closure of the brief may keep it from its recipient.
const WITHDRAWABLE = `id = ?1 AND recipient_id = ?2 AND canon_v = 4 AND action_count > 0`;

// The columns of the progress, cleared in the same batch as every closure of a brief: a recall, the
// acceptance of a newer version that erases it, the retention purge (quick fix 2026-12-03, finding 2).
// A closed brief keeps no consent and no ticks: its sender sees nothing of it any more, and its
// recipient no longer has the checklist to change them.
export const CLEAR_PROGRESS_SET =
  "progress_shared_at = NULL, actions_done = 0, progress_updated_at = NULL";

// What the sender may read: a consent on a brief that is still open for its recipient (accepted or
// handed to their Claude, within its validity, not replaced by an accepted newer version). The
// twin of the closures that clear the progress, for the time before the hourly purge aligns the row.
const OPEN_FOR_SENDER = `state IN ('accepted', 'read') AND expires_at > ?3 AND superseded_at IS NULL`;

// The bitmask of a set of 1-based positions. Anything that is not an integer from 1 to the maximum
// number of actions is ignored (the SQL bound then drops what the brief does not have).
export function positionsToMask(positions: readonly number[]): number {
  let mask = 0;
  for (const position of positions) {
    if (
      Number.isInteger(position) &&
      position >= 1 &&
      position <= ACTION_LIMITS.items.max
    ) {
      mask |= 1 << (position - 1);
    }
  }
  return mask;
}

// The 1-based positions set in a mask, within the number of actions.
export function maskToPositions(mask: number, total: number): number[] {
  const positions: number[] = [];
  for (let position = 1; position <= total; position += 1) {
    if ((mask & (1 << (position - 1))) !== 0) {
      positions.push(position);
    }
  }
  return positions;
}

// Replaces the set of ticked actions by exactly these positions (unticking is the same call with
// fewer). One conditional UPDATE; true when the row matched the WHERE, false for everything else.
// The time of the last change moves only when the set changed, so saving the same ticks again says
// nothing new.
export async function markProgress(
  db: D1Database,
  id: string,
  recipientId: string,
  positions: readonly number[],
  now: number,
): Promise<boolean> {
  if (!MESSAGE_ID_PATTERN.test(id)) {
    return false;
  }
  const mask = positionsToMask(positions);
  const result = await db
    .prepare(
      `UPDATE message
          SET actions_done = (?4 & ((1 << action_count) - 1)),
              progress_updated_at = CASE
                WHEN actions_done = (?4 & ((1 << action_count) - 1)) THEN progress_updated_at
                ELSE ?3 END
        WHERE ${WRITABLE}`,
    )
    .bind(id, recipientId, now, mask)
    .run();
  return (result.meta.changes ?? 0) === 1;
}

// Grants (share = true) or withdraws the consent of the recipient to show the progress to the
// sender. The date of the first consent is kept while it lasts; a withdrawal clears it, and the
// sender sees nothing again. A grant needs an open brief (WRITABLE); a withdrawal is always
// possible on the recipient's own brief with actions (WITHDRAWABLE, finding 2 of 2026-12-03).
export async function setConsent(
  db: D1Database,
  id: string,
  recipientId: string,
  share: boolean,
  now: number,
): Promise<boolean> {
  if (!MESSAGE_ID_PATTERN.test(id)) {
    return false;
  }
  const result = share
    ? await db
        .prepare(
          `UPDATE message SET progress_shared_at = coalesce(progress_shared_at, ?3)
            WHERE ${WRITABLE}`,
        )
        .bind(id, recipientId, now)
        .run()
    : await db
        .prepare(
          `UPDATE message SET progress_shared_at = NULL WHERE ${WITHDRAWABLE}`,
        )
        .bind(id, recipientId)
        .run();
  return (result.meta.changes ?? 0) === 1;
}

interface ProgressRow {
  action_count: number;
  actions_done: number;
  progress_shared_at: number | null;
  progress_updated_at: number | null;
}

export interface RecipientProgress {
  total: number;
  // The ticked positions, 1-based, ascending.
  done: number[];
  // When the recipient agreed to share, null while they do not.
  sharedAt: number | null;
}

// What the recipient's own page shows: their ticks and their consent. Recipient in the WHERE.
export async function progressForRecipient(
  db: D1Database,
  id: string,
  recipientId: string,
): Promise<RecipientProgress | null> {
  if (!MESSAGE_ID_PATTERN.test(id)) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT action_count, actions_done, progress_shared_at, progress_updated_at
         FROM message
        WHERE id = ?1 AND recipient_id = ?2 AND canon_v = 4 AND action_count > 0`,
    )
    .bind(id, recipientId)
    .first<ProgressRow>();
  if (!row) {
    return null;
  }
  return {
    total: row.action_count,
    done: maskToPositions(row.actions_done, row.action_count),
    sharedAt: row.progress_shared_at,
  };
}

export interface SenderProgress {
  total: number;
  // The ticked positions, 1-based, ascending.
  done: number[];
  // The time of the last change; null when the recipient shared before ticking anything.
  updatedAt: number | null;
}

// What the sender may see: nothing at all (null) unless the recipient consented. The consent is a
// condition of the query itself, so no caller can read a count or a date by forgetting a check
// (T-10-46). It answers only while the brief is open for its recipient (finding 2 of 2026-12-03):
// a recalled, expired or replaced brief shows its sender nothing, even before the hourly purge
// clears the row. A read-once text erased by its read keeps the brief open: the progress is numbers
// only, and it goes with the message row.
export async function progressForSender(
  db: D1Database,
  id: string,
  senderId: string,
  now: number,
): Promise<SenderProgress | null> {
  if (!MESSAGE_ID_PATTERN.test(id)) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT action_count, actions_done, progress_shared_at, progress_updated_at
         FROM message
        WHERE id = ?1 AND sender_id = ?2 AND canon_v = 4 AND action_count > 0
          AND progress_shared_at IS NOT NULL AND ${OPEN_FOR_SENDER}`,
    )
    .bind(id, senderId, now)
    .first<ProgressRow>();
  if (!row) {
    return null;
  }
  return {
    total: row.action_count,
    done: maskToPositions(row.actions_done, row.action_count),
    updatedAt: row.progress_updated_at,
  };
}
