// The single home of the in-Claude reminder rule (plan 04.1-01, research Pattern 1, decisions N3
// and N6). The owner's rule, « Je l'ai fait » and « Stop »: a message already decided is never
// counted, the same reminder is not repeated at every answer, and the user can switch it off.
//
// Concretely: a delivered message is « due » when it was never signalled, or was signalled at
// least REMIND_INTERVAL_MS ago, and the user has not switched reminders off. The first tool answer
// after something becomes due carries one trailing count line (the number of ALL messages awaiting
// the user's decision); afterwards the line stays silent until another message arrives or 24 hours
// pass. Only counts and the stamp are read or written here: never a ciphertext, a title or a name.
import { AWAITING_DECISION } from "./messages.ts";

// Owner-tunable. Not a cap, so it does not belong in LIMITS.
export const REMIND_INTERVAL_MS = 24 * 60 * 60 * 1000;

// The most rows a single tool answer can list (list_inbox shows at most 50).
const MAX_SIGNALLED = 50;

export interface ReminderClaim {
  // Messages stamped by the claim: the line is shown when at least one was.
  claimed: number;
  // All of the user's messages awaiting their decision (the number the line states).
  total: number;
}

// ONE batch, in this order:
//   1. (only when ids were given) stamp the rows a tool answer listed, whatever their state, so a
//      message listed once is « déjà signalé » next time (decision N3 b); ids of other recipients
//      are ignored by the recipient condition;
//   2. the claim: stamp the due, undecided messages and return their ids; a conditional UPDATE, so
//      two concurrent calls cannot both claim the same row;
//   3. the total of undecided messages.
// The ids travel as one JSON array bound once, so the statement text never depends on the input.
export async function claimReminder(
  db: D1Database,
  userId: string,
  now: number,
  signalledIds: readonly string[] = [],
): Promise<ReminderClaim> {
  const statements: D1PreparedStatement[] = [];
  const ids = signalledIds.slice(0, MAX_SIGNALLED);
  if (ids.length > 0) {
    statements.push(
      db
        .prepare(
          `UPDATE message SET reminded_at = ?2
            WHERE recipient_id = ?1 AND id IN (SELECT value FROM json_each(?3))`,
        )
        .bind(userId, now, JSON.stringify(ids)),
    );
  }
  const claimAt = statements.length;
  statements.push(
    db
      .prepare(
        `UPDATE message AS m SET reminded_at = ?2
          WHERE m.recipient_id = ?1 AND ${AWAITING_DECISION}
            AND (m.reminded_at IS NULL OR m.reminded_at <= ?3 - ?4)
            AND NOT EXISTS (
              SELECT 1 FROM reminder_pref p WHERE p.user_id = ?1 AND p.enabled = 0
            )
        RETURNING id`,
      )
      .bind(userId, now, now, REMIND_INTERVAL_MS),
  );
  statements.push(
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM message m
          WHERE m.recipient_id = ?1 AND ${AWAITING_DECISION}`,
      )
      .bind(userId, now),
  );
  const results = await db.batch(statements);
  const claimed = results[claimAt]?.results.length ?? 0;
  const total =
    (results[claimAt + 1]?.results[0] as { n: number } | undefined)?.n ?? 0;
  return { claimed, total };
}

export type ReminderVia = "claude" | "web";

export interface ReminderPref {
  enabled: boolean;
  // When the stored state was last changed; null while the user never changed the default.
  updatedAt: number | null;
  via: ReminderVia | null;
}

// The preference of one user. No row means the default, reminders on.
export async function getReminderPref(
  db: D1Database,
  userId: string,
): Promise<ReminderPref> {
  const row = await db
    .prepare(
      "SELECT enabled, updated_at, updated_via FROM reminder_pref WHERE user_id = ?1",
    )
    .bind(userId)
    .first<{ enabled: number; updated_at: number; updated_via: ReminderVia }>();
  if (!row) {
    return { enabled: true, updatedAt: null, via: null };
  }
  return {
    enabled: row.enabled === 1,
    updatedAt: row.updated_at,
    via: row.updated_via,
  };
}

// The single writer of reminder_pref, for the tool of Claude (04.1-02) and for the web page
// (04.1-03). One statement, and it writes only when the stored state differs from the request
// (decision N7): « on » with no row writes nothing (on is the default), a request for the state
// already stored writes nothing. `changed` says whether a row was written.
export async function setReminderPref(
  db: D1Database,
  userId: string,
  enabled: boolean,
  via: ReminderVia,
  now: number,
): Promise<{ changed: boolean }> {
  const statement = enabled
    ? db
        .prepare(
          `UPDATE reminder_pref SET enabled = 1, updated_at = ?2, updated_via = ?3
            WHERE user_id = ?1 AND enabled = 0`,
        )
        .bind(userId, now, via)
    : db
        .prepare(
          `INSERT INTO reminder_pref (user_id, enabled, updated_at, updated_via)
           VALUES (?1, 0, ?2, ?3)
           ON CONFLICT(user_id) DO UPDATE
             SET enabled = 0, updated_at = excluded.updated_at, updated_via = excluded.updated_via
             WHERE reminder_pref.enabled <> 0`,
        )
        .bind(userId, now, via);
  const result = await statement.run();
  return { changed: (result.meta.changes ?? 0) > 0 };
}
