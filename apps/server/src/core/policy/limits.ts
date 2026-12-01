// The caps of the service (owner decision O2) and the one counter behind them (plan 04-06,
// research Pattern 5). A cap is decided in the database by a single statement, so that two
// concurrent calls can never both take the last slot.

// One object, owner-tunable, never per user. A phase-3 test that exceeds a cap gets fresh accounts
// instead of a higher cap.
export const LIMITS = {
  sendsPerHour: 10,
  sendsPerDay: 30,
  distinctRecipientsPerDay: 10,
  sendsPerRecipientPerDay: 10,
  waitingPerRecipient: 5,
  callsPerMinutePerGrant: 60,
  pendingCreationsPerHour: 5,
  openPendings: 3,
} as const;

export type WindowUnit = "minute" | "hour" | "day";

const UNIT_MS: Record<WindowUnit, number> = {
  minute: 60 * 1000,
  hour: 3600 * 1000,
  day: 24 * 3600 * 1000,
};

// Fixed UTC windows: epoch milliseconds are a whole number of UTC minutes, hours and days.
export function windowStart(now: number, unit: WindowUnit): number {
  return now - (now % UNIT_MS[unit]);
}

export function nextWindowStart(now: number, unit: WindowUnit): number {
  return windowStart(now, unit) + UNIT_MS[unit];
}

// Takes one slot of the window and returns the new count, or null when the window is full. The
// single UPSERT only increments below the limit: a full window changes nothing.
export async function admitBucket(
  db: D1Database,
  key: string,
  windowStartMs: number,
  limit: number,
): Promise<number | null> {
  if (limit <= 0) {
    return null;
  }
  const answer = await db
    .prepare(
      `INSERT INTO rate_bucket(key, window_start, count) VALUES (?1, ?2, 1)
       ON CONFLICT(key, window_start) DO UPDATE SET count = count + 1 WHERE count < ?3
       RETURNING count`,
    )
    .bind(key, windowStartMs, limit)
    .all<{ count: number }>();
  const row = answer.results[0];
  return row ? row.count : null;
}

// Gives back a slot taken for something that was not created. Best effort, never below zero, never
// throws: a slot that stays taken only makes the cap stricter until the window ends.
export async function releaseBucket(
  db: D1Database,
  key: string,
  windowStartMs: number,
): Promise<void> {
  try {
    await db
      .prepare(
        `UPDATE rate_bucket SET count = count - 1
          WHERE key = ?1 AND window_start = ?2 AND count > 0`,
      )
      .bind(key, windowStartMs)
      .run();
  } catch {
    // Best effort.
  }
}

// Windows that started more than two days ago can no longer be read by any cap.
export async function cleanupBuckets(
  db: D1Database,
  now: number,
): Promise<void> {
  await db
    .prepare("DELETE FROM rate_bucket WHERE window_start < ?1")
    .bind(now - 2 * UNIT_MS.day)
    .run();
}
