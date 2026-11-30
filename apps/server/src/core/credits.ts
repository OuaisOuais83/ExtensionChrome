// Credit ledger reads (plan 03-03, CRED-01). The ledger is written only by the send batch in
// core/send-message.ts; nothing here (or anywhere in src/) updates or deletes a ledger row.

// Number of sends of a user: the opposite of the sum of their 'send' deltas (index
// (user_id, kind)). Zero for a user who never sent.
export async function countSends(
  db: D1Database,
  userId: string,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COALESCE(-SUM(delta), 0) AS sends
         FROM credit_ledger WHERE user_id = ?1 AND kind = 'send'`,
    )
    .bind(userId)
    .first<{ sends: number }>();
  return row?.sends ?? 0;
}
