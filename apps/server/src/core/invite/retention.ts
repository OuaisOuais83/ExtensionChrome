// The hourly maintenance of invitations (plan 06-11, INV-03; research decisions P8 and P9, Pitfall
// 9; UI-SPEC D77). It runs inside runEgressMaintenance, next to the phase-5 steps.
//
// Like the phase-5 steps it only aligns stored state and destroys bytes. What a page or a tool shows
// of an invitation is decided at read time (effectiveInvitationState, senderFacingState), so nothing
// visible depends on whether this run has passed: an invitation past its expires_at is already
// expired on every surface, and this run makes the storage say the same and removes the sealed brief
// and its wrap.
//
// The four steps are independent: each is one bounded statement in its own try/catch, so a failing
// one never skips another, and each handles at most RETENTION_BATCH rows per run (the next hour takes
// the rest). The suppression list is never touched here: an address that asked not to be invited
// again stays suppressed until the person withdraws in writing (Art. 21). Nothing but integer counts
// is logged.
import { logEvent } from "../../log.ts";
import { RETENTION_BATCH } from "../retention.ts";
import { INVITE_LIMITS } from "./config.ts";

export interface InvitationMaintenanceResult {
  // Pending or claimed rows past their validity, aligned to « expired » with their bytes erased.
  expired: number;
  // Closed rows that still held bytes (a safety net: every closing path erases in its own batch).
  erased: number;
  // Rows deleted, whatever their state, once their validity ended purgeGraceMs ago.
  purged: number;
  // Report records older than the retention window.
  purgedReports: number;
}

// Every column that holds something of the brief goes at once, with the time of the erasure.
const ERASE = "ciphertext = NULL, wrap = NULL, wrap_ref = NULL";

export async function maintainInvitations(
  db: D1Database,
  now: number,
): Promise<InvitationMaintenanceResult> {
  let partial = false;
  const step = async (sql: string, ...binds: unknown[]): Promise<number> => {
    try {
      const result = await db
        .prepare(sql)
        .bind(...binds)
        .run();
      return result.meta.changes ?? 0;
    } catch {
      // The error can carry request data and is never logged: the outcome is.
      partial = true;
      return 0;
    }
  };

  // (1) A pending or claimed invitation past its validity becomes « expired » and loses its bytes
  // in the same statement. Read-time expiry already says so everywhere; this aligns the storage.
  const expired = await step(
    `UPDATE brief_invitation
        SET state = 'expired', resolved_at = ?1, ${ERASE}, erased_at = ?1
      WHERE id IN (SELECT id FROM brief_invitation
                    WHERE state IN ('pending', 'claimed') AND expires_at <= ?1
                    LIMIT ?2)`,
    now,
    RETENTION_BATCH,
  );
  // (2) Safety net: a closed row that still holds any byte of the brief is erased.
  const erased = await step(
    `UPDATE brief_invitation
        SET ${ERASE}, erased_at = COALESCE(erased_at, ?1)
      WHERE id IN (SELECT id FROM brief_invitation
                    WHERE state NOT IN ('pending', 'claimed')
                      AND (ciphertext IS NOT NULL OR wrap IS NOT NULL OR wrap_ref IS NOT NULL)
                    LIMIT ?2)`,
    now,
    RETENTION_BATCH,
  );
  // (3) The row itself goes seven days after its validity ended, whatever its state: the keyed hash
  // and the hint of a person who never had an account do not outlive their purpose.
  const purged = await step(
    `DELETE FROM brief_invitation
      WHERE id IN (SELECT id FROM brief_invitation
                    WHERE expires_at + ?1 <= ?2
                    LIMIT ?3)`,
    INVITE_LIMITS.purgeGraceMs,
    now,
    RETENTION_BATCH,
  );
  // (4) A report is kept ninety days: long enough for the suspension window it feeds.
  const purgedReports = await step(
    `DELETE FROM invitation_report
      WHERE invitation_id IN (SELECT invitation_id FROM invitation_report
                               WHERE created_at <= ?1
                               LIMIT ?2)`,
    now - INVITE_LIMITS.reportRetentionMs,
    RETENTION_BATCH,
  );

  logEvent({
    event: "invitation_maintenance",
    expiredInvitations: expired,
    erasedInvitations: erased,
    purgedInvitations: purged,
    purgedReports,
    // Present only when a step failed, so that an hour without a count can be told from a failure.
    ...(partial ? { purgeOutcome: "partial" as const } : {}),
  });
  return { expired, erased, purged, purgedReports };
}
