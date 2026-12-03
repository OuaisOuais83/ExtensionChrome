// The hourly retention steps of phase 5 (plan 05-07, RECV-07; UI-SPEC D41, D43, D44, P32). They run
// inside runEgressMaintenance, the single home of time-based erasure.
//
// The hourly run ONLY aligns stored state and destroys bytes. What a page or a tool shows about a
// message or a request is decided at read time (effectiveState, the expires_at predicates of the
// claim queries), so nothing visible depends on whether this run has passed: it never grants
// anything and never withdraws anything a reader was already refused.
//
// Every statement is bounded to RETENTION_BATCH rows per run (the next hour takes the rest), and
// no statement here touches the read window, the held sends or the quota buckets, nor deletes a
// message row: the row, its hash and its dates stay for idempotency and for the sender's status
// (03-RESEARCH Pitfall 2). Only the bytes and their wraps go.

import { CLEAR_PROGRESS_SET } from "./action-progress.ts";

// At most this many rows per statement and per run: a backlog never exceeds the Worker's budget.
export const RETENTION_BATCH = 500;

// Messages that no reader can open any more: their bytes have no use.
const CLOSED_STATES = "('refused', 'expired', 'recalled')";
const OPEN_STATES = "('delivered', 'accepted', 'read')";

export interface PurgeResult {
  // Messages whose stored state was aligned to « expired » (expires_at unchanged).
  expired: number;
  // Messages whose ciphertext was destroyed.
  purged: number;
}

// One batch, so that the alignment and the erasure of a run see each other and either all happen
// or none does:
//   1. a delivered, accepted or read message past its validity becomes « expired »;
//   2. every refused, expired or recalled message loses its ciphertext (purged_at is the run time);
//   3. their key wraps are deleted;
//   4. the pending arrival e-mail of a closed message is suppressed (nothing announces it);
//   5. the consent and the ticks on the actions of a closed or replaced brief are cleared (quick fix
//      2026-12-03, finding 2): an expiry clears them like a recall or a replacement does in their
//      own batch, and a row closed by an earlier release is cleaned up too.
export async function purgeClosedMessages(
  db: D1Database,
  now: number,
): Promise<PurgeResult> {
  const [align, erase] = await db.batch([
    db
      .prepare(
        `UPDATE message SET state = 'expired'
          WHERE id IN (SELECT id FROM message
                        WHERE state IN ${OPEN_STATES} AND expires_at <= ?1
                        LIMIT ?2)`,
      )
      .bind(now, RETENTION_BATCH),
    db
      .prepare(
        `UPDATE message SET ciphertext = NULL, purged_at = ?1
          WHERE id IN (SELECT id FROM message
                        WHERE state IN ${CLOSED_STATES} AND ciphertext IS NOT NULL
                        LIMIT ?2)`,
      )
      .bind(now, RETENTION_BATCH),
    db
      .prepare(
        `DELETE FROM message_key
          WHERE rowid IN (SELECT k.rowid FROM message_key k
                            JOIN message m ON m.id = k.message_id
                           WHERE m.ciphertext IS NULL AND m.state IN ${CLOSED_STATES}
                           LIMIT ?1)`,
      )
      .bind(RETENTION_BATCH),
    db
      .prepare(
        `UPDATE notification SET state = 'suppressed'
          WHERE id IN (SELECT n.id FROM notification n
                         JOIN message m ON m.id = n.ref_id
                        WHERE n.kind = 'message_received' AND n.state = 'pending'
                          AND m.state IN ${CLOSED_STATES}
                        LIMIT ?1)`,
      )
      .bind(RETENTION_BATCH),
    db
      .prepare(
        `UPDATE message SET ${CLEAR_PROGRESS_SET}
          WHERE id IN (SELECT id FROM message
                        WHERE canon_v = 4 AND action_count > 0
                          AND (state IN ${CLOSED_STATES} OR superseded_at IS NOT NULL)
                          AND (progress_shared_at IS NOT NULL OR actions_done <> 0
                               OR progress_updated_at IS NOT NULL)
                        LIMIT ?1)`,
      )
      .bind(RETENTION_BATCH),
  ]);
  return {
    expired: align?.meta.changes ?? 0,
    purged: erase?.meta.changes ?? 0,
  };
}

export interface ClaimExpiryResult {
  expiredRequests: number;
}

// Every claimed, unconfirmed contact request whose invitation is past its validity becomes
// « expired », silenced or not (a silenced claim is a claimed row with silenced_at set), and its
// pending e-mail is suppressed. An open link past its validity is left as it is: every surface
// already treats it as invalid, and its purge belongs to phase 6.
export async function expireUnconfirmedClaims(
  db: D1Database,
  now: number,
): Promise<ClaimExpiryResult> {
  const [expired] = await db.batch([
    db
      .prepare(
        `UPDATE contact_invitation SET state = 'expired', resolved_at = ?1
          WHERE id IN (SELECT id FROM contact_invitation
                        WHERE state = 'claimed' AND expires_at <= ?1
                        LIMIT ?2)`,
      )
      .bind(now, RETENTION_BATCH),
    db
      .prepare(
        `UPDATE notification SET state = 'suppressed'
          WHERE id IN (SELECT n.id FROM notification n
                         JOIN contact_invitation i ON i.id = n.ref_id
                        WHERE n.kind = 'contact_request' AND n.state = 'pending'
                          AND i.state = 'expired'
                        LIMIT ?1)`,
      )
      .bind(RETENTION_BATCH),
  ]);
  return { expiredRequests: expired?.meta.changes ?? 0 };
}
