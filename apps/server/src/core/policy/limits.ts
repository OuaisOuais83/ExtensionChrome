// The caps of the service (owner decision O2) and the one counter behind them (plans 04-06 and
// 04-08, research Pattern 5). A cap is decided in the database by a single statement, so that two
// concurrent calls can never both take the last slot.
//
// Send caps (plan 04-08): admitSend takes the hour, day, one-recipient and distinct-recipient slots
// of a send in that order; admitAndCommit wraps the commit of a send with it and gives every slot
// back when nothing left (a refusal, a duplicate, a failure). A replay is never charged. The call
// rate of a connected Claude is one more bucket (admitCall).
import { logEvent } from "../../log.ts";
import { readNotification } from "../notify.ts";
import {
  type CommitOptions,
  commitSend,
  type PreparedSend,
  type SendDeps,
  type SendResult,
} from "../send-message.ts";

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
  // Browser notifications (plan 04.1-04, decision N13): subscriptions one account keeps (also the
  // fan-out of one dispatch), and the hourly caps of the subscribe and test routes (04.1-05).
  pushSubscriptionsPerUser: 10,
  pushSubscribesPerHour: 10,
  pushTestsPerHour: 5,
  // Brief comforts (plan 10-02, decisions G13 and G30): the lists one account keeps, the members of
  // one list (equal to distinctRecipientsPerDay, so a full list can be confirmed in one day), and
  // the versions one brief chain holds. They bound their own pages and tools and are no send code:
  // every message a list or a version produces is still admitted by the send caps above.
  listsPerUser: 20,
  listMembers: 10,
  versionsPerChain: 20,
} as const;

// The refusal codes of a send, in the order the caps are checked, then the one decided inside the
// send batch.
export type SendLimitCode =
  | "limite_envois_heure"
  | "limite_envois_jour"
  | "limite_destinataire"
  | "limite_destinataires_jour";

export type CapCode = SendLimitCode | "limite_en_attente_destinataire";

// The number each code states in its text, always from LIMITS.
export const CAP_NUMBER: Record<CapCode, number> = {
  limite_envois_heure: LIMITS.sendsPerHour,
  limite_envois_jour: LIMITS.sendsPerDay,
  limite_destinataire: LIMITS.sendsPerRecipientPerDay,
  limite_destinataires_jour: LIMITS.distinctRecipientsPerDay,
  limite_en_attente_destinataire: LIMITS.waitingPerRecipient,
};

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
  const before = now - 2 * UNIT_MS.day;
  await db
    .prepare("DELETE FROM rate_bucket WHERE window_start < ?1")
    .bind(before)
    .run();
  await db.prepare("DELETE FROM send_fanout WHERE day < ?1").bind(before).run();
}

export type AdmitCallResult =
  | { ok: true }
  | { ok: false; retryInSeconds: number };

// One tool call of a connected Claude, counted per grant and per UTC minute (MCP: servers rate
// limit tool invocations). A throw means the call is not admitted: the caller fails closed.
export async function admitCall(
  db: D1Database,
  grantId: string,
  now: number,
): Promise<AdmitCallResult> {
  const admitted = await admitBucket(
    db,
    `g:${grantId}:calls:min`,
    windowStart(now, "minute"),
    LIMITS.callsPerMinutePerGrant,
  );
  if (admitted !== null) {
    return { ok: true };
  }
  const seconds = Math.ceil((nextWindowStart(now, "minute") - now) / 1000);
  return { ok: false, retryInSeconds: Math.min(60, Math.max(1, seconds)) };
}

interface Slot {
  key: string;
  start: number;
}

// What one admission took, so that exactly that can be given back.
export interface Admitted {
  hour: Slot;
  day: Slot;
  recipient: Slot;
  // Set only when this call inserted the fan-out row of its recipient.
  fanout: { sender: string; day: number; recipient: string } | null;
}

export type AdmitSendResult =
  | { ok: true; admitted: Admitted }
  | { ok: false; code: SendLimitCode; retryAt: number };

// Takes the slots of one send, in the order hour, day, recipient, distinct recipients. Each is a
// single atomic statement; a refusal gives back what this call already took, in reverse order.
// A throw (D1 unavailable) gives back too, then rethrows: nothing is admitted on a failure.
export async function admitSend(
  db: D1Database,
  senderId: string,
  recipientUserId: string,
  now: number,
): Promise<AdmitSendResult> {
  const dayStart = windowStart(now, "day");
  const hour: Slot = {
    key: `u:${senderId}:send:hour`,
    start: windowStart(now, "hour"),
  };
  const day: Slot = { key: `u:${senderId}:send:day`, start: dayStart };
  const recipient: Slot = {
    key: `u:${senderId}:to:${recipientUserId}:day`,
    start: dayStart,
  };
  const taken: Slot[] = [];
  let fanout: Admitted["fanout"] = null;
  const giveBack = async (): Promise<void> => {
    if (fanout) {
      await removeFanout(db, fanout);
    }
    for (const slot of [...taken].reverse()) {
      await releaseBucket(db, slot.key, slot.start);
    }
  };
  const refuse = async (
    code: SendLimitCode,
    retryAt: number,
  ): Promise<AdmitSendResult> => {
    await giveBack();
    return { ok: false, code, retryAt };
  };
  try {
    if (
      (await admitBucket(db, hour.key, hour.start, LIMITS.sendsPerHour)) ===
      null
    ) {
      return await refuse("limite_envois_heure", nextWindowStart(now, "hour"));
    }
    taken.push(hour);
    if (
      (await admitBucket(db, day.key, day.start, LIMITS.sendsPerDay)) === null
    ) {
      return await refuse("limite_envois_jour", nextWindowStart(now, "day"));
    }
    taken.push(day);
    if (
      (await admitBucket(
        db,
        recipient.key,
        recipient.start,
        LIMITS.sendsPerRecipientPerDay,
      )) === null
    ) {
      return await refuse("limite_destinataire", nextWindowStart(now, "day"));
    }
    taken.push(recipient);
    // A repeat recipient is always admitted, a new one only below the cap. RETURNING is empty for
    // a row already present, so a follow-up read tells a repeat from a refusal.
    const inserted = await db
      .prepare(
        `INSERT INTO send_fanout(sender, day, recipient) SELECT ?1, ?2, ?3
          WHERE EXISTS (SELECT 1 FROM send_fanout WHERE sender = ?1 AND day = ?2 AND recipient = ?3)
             OR (SELECT COUNT(*) FROM send_fanout WHERE sender = ?1 AND day = ?2) < ?4
         ON CONFLICT DO NOTHING RETURNING recipient`,
      )
      .bind(
        senderId,
        dayStart,
        recipientUserId,
        LIMITS.distinctRecipientsPerDay,
      )
      .all<{ recipient: string }>();
    if (inserted.results.length > 0) {
      fanout = { sender: senderId, day: dayStart, recipient: recipientUserId };
    } else {
      const present = await db
        .prepare(
          "SELECT 1 AS present FROM send_fanout WHERE sender = ?1 AND day = ?2 AND recipient = ?3",
        )
        .bind(senderId, dayStart, recipientUserId)
        .first<{ present: number }>();
      if (!present) {
        return await refuse(
          "limite_destinataires_jour",
          nextWindowStart(now, "day"),
        );
      }
    }
    return { ok: true, admitted: { hour, day, recipient, fanout } };
  } catch (error) {
    await giveBack();
    throw error;
  }
}

// Removes the fan-out row this call inserted, unless a message from that sender to that recipient
// already exists in that UTC day (the row then belongs to a real send). Best effort, never throws.
async function removeFanout(
  db: D1Database,
  row: NonNullable<Admitted["fanout"]>,
): Promise<void> {
  try {
    await db
      .prepare(
        `DELETE FROM send_fanout
          WHERE sender = ?1 AND day = ?2 AND recipient = ?3
            AND NOT EXISTS (SELECT 1 FROM message
                             WHERE sender_id = ?1 AND recipient_id = ?3
                               AND created_at >= ?2 AND created_at < ?4)`,
      )
      .bind(row.sender, row.day, row.recipient, row.day + UNIT_MS.day)
      .run();
  } catch {
    // Best effort: a row that stays only makes the distinct-recipient cap stricter for the day.
  }
}

// Gives back the slots of a send that did not leave. Best effort, never throws.
export async function releaseSend(
  db: D1Database,
  admitted: Admitted,
): Promise<void> {
  if (admitted.fanout) {
    await removeFanout(db, admitted.fanout);
  }
  await releaseBucket(db, admitted.recipient.key, admitted.recipient.start);
  await releaseBucket(db, admitted.day.key, admitted.day.start);
  await releaseBucket(db, admitted.hour.key, admitted.hour.start);
}

// The send unit of an invitation (plan 06-07): an invitation is one send to a stranger, so it takes
// the hour and the day slot of the sender like any send, but no recipient or fan-out slot (there is
// no recipient account yet). Two atomic statements, the hour first; a refusal gives back what was
// taken. A throw gives back too, then rethrows: nothing is admitted on a failure.
export interface InvitationAdmitted {
  hour: Slot;
  day: Slot;
}

export type AdmitInvitationResult =
  | { ok: true; admitted: InvitationAdmitted }
  | {
      ok: false;
      code: "limite_envois_heure" | "limite_envois_jour";
      retryAt: number;
    };

export async function admitInvitationSend(
  db: D1Database,
  senderId: string,
  now: number,
): Promise<AdmitInvitationResult> {
  const hour: Slot = {
    key: `u:${senderId}:send:hour`,
    start: windowStart(now, "hour"),
  };
  const day: Slot = {
    key: `u:${senderId}:send:day`,
    start: windowStart(now, "day"),
  };
  if (
    (await admitBucket(db, hour.key, hour.start, LIMITS.sendsPerHour)) === null
  ) {
    return {
      ok: false,
      code: "limite_envois_heure",
      retryAt: nextWindowStart(now, "hour"),
    };
  }
  try {
    if (
      (await admitBucket(db, day.key, day.start, LIMITS.sendsPerDay)) === null
    ) {
      await releaseBucket(db, hour.key, hour.start);
      return {
        ok: false,
        code: "limite_envois_jour",
        retryAt: nextWindowStart(now, "day"),
      };
    }
  } catch (error) {
    await releaseBucket(db, hour.key, hour.start);
    throw error;
  }
  return { ok: true, admitted: { hour, day } };
}

// Gives back the units of an invitation that was not created (a replay, a refusal, a throw). Best
// effort, never throws.
export async function releaseInvitationSend(
  db: D1Database,
  admitted: InvitationAdmitted,
): Promise<void> {
  await releaseBucket(db, admitted.day.key, admitted.day.start);
  await releaseBucket(db, admitted.hour.key, admitted.hour.start);
}

export type AdmitCommitResult =
  | { kind: "limited"; code: CapCode; retryAt?: number }
  | { kind: "committed"; result: SendResult };

// The one way a send leaves under the caps, for the tool and for the web confirmation alike.
//  - a send that already exists is no new send: nothing is admitted (decision R13); a held one
//    still has its confirmation recorded by commitSend;
//  - the slots are taken before the write, and given back when nothing was created (a refusal, a
//    duplicate won by a twin, a closed request) or when the write throws;
//  - a cap that refuses is logged as one rate_limit line carrying its code only.
export async function admitAndCommit(
  deps: SendDeps,
  prepared: PreparedSend,
  options: CommitOptions = {},
): Promise<AdmitCommitResult> {
  const { existing } = prepared;
  if (existing) {
    if (options.heldSend) {
      return {
        kind: "committed",
        result: await commitSend(deps, prepared, options),
      };
    }
    return {
      kind: "committed",
      result: {
        ok: true,
        status: "duplicate",
        receipt: existing,
        notification: await readNotification(
          deps.db,
          "message_received",
          existing.messageId,
        ),
      },
    };
  }
  const now = deps.now?.() ?? Date.now();
  const admission = await admitSend(
    deps.db,
    prepared.senderId,
    prepared.recipient.userId,
    now,
  );
  if (!admission.ok) {
    logEvent({ event: "rate_limit", limitCode: admission.code });
    return {
      kind: "limited",
      code: admission.code,
      retryAt: admission.retryAt,
    };
  }
  let result: SendResult;
  try {
    result = await commitSend(deps, prepared, options);
  } catch (error) {
    await releaseSend(deps.db, admission.admitted);
    throw error;
  }
  if (result.ok && result.status === "sent") {
    return { kind: "committed", result };
  }
  await releaseSend(deps.db, admission.admitted);
  if (!result.ok && result.reason === "waiting_cap") {
    logEvent({
      event: "rate_limit",
      limitCode: "limite_en_attente_destinataire",
    });
    return { kind: "limited", code: "limite_en_attente_destinataire" };
  }
  return { kind: "committed", result };
}

export type CapacityResult =
  | { ok: true }
  | { ok: false; code: CapCode; retryAt?: number };

// A read-only estimate of whether the caps of one sender can admit one send to each of these
// recipients now (plan 10-09, decision G17): the hour and day slots, the slot of each recipient, the
// distinct recipients of the day and the messages that already wait for each recipient, in the order
// admitSend checks them. It is NOT atomic with the commits that follow: a concurrent send can still take
// the last slot, and it is the admission of each member (admitAndCommit) that decides, so a member can
// still end « non envoyé (limite d'envoi) ». What it buys is that a list send that cannot be admitted
// in full is refused as a whole before anything is claimed or sent (T-10-43).
export async function sendCapacity(
  db: D1Database,
  senderId: string,
  recipientIds: readonly string[],
  now: number,
): Promise<CapacityResult> {
  const need = recipientIds.length;
  if (need === 0) {
    return { ok: true };
  }
  const dayStart = windowStart(now, "day");
  const hourStart = windowStart(now, "hour");
  const hourKey = `u:${senderId}:send:hour`;
  const dayKey = `u:${senderId}:send:day`;
  const recipientKeys = recipientIds.map((id) => `u:${senderId}:to:${id}:day`);
  const dayKeys = [dayKey, ...recipientKeys];
  const marks = (count: number, from: number): string =>
    Array.from({ length: count }, (_, index) => `?${from + index}`).join(", ");
  const [hour, days, fanout, waiting] = await db.batch<{
    count?: number;
    key?: string;
    recipient?: string;
    recipient_id?: string;
    n?: number;
  }>([
    db
      .prepare(
        "SELECT count FROM rate_bucket WHERE key = ?1 AND window_start = ?2",
      )
      .bind(hourKey, hourStart),
    db
      .prepare(
        `SELECT key, count FROM rate_bucket
          WHERE window_start = ?1 AND key IN (${marks(dayKeys.length, 2)})`,
      )
      .bind(dayStart, ...dayKeys),
    db
      .prepare(
        "SELECT recipient FROM send_fanout WHERE sender = ?1 AND day = ?2",
      )
      .bind(senderId, dayStart),
    db
      .prepare(
        `SELECT recipient_id, count(*) AS n FROM message
          WHERE sender_id = ?1 AND state = 'delivered' AND expires_at > ?2
            AND recipient_id IN (${marks(need, 3)})
          GROUP BY recipient_id`,
      )
      .bind(senderId, now, ...recipientIds),
  ]);
  const used = (hour?.results[0]?.count as number | undefined) ?? 0;
  if (used + need > LIMITS.sendsPerHour) {
    return {
      ok: false,
      code: "limite_envois_heure",
      retryAt: nextWindowStart(now, "hour"),
    };
  }
  const counts = new Map<string, number>();
  for (const row of days?.results ?? []) {
    counts.set(String(row.key), Number(row.count ?? 0));
  }
  if ((counts.get(dayKey) ?? 0) + need > LIMITS.sendsPerDay) {
    return {
      ok: false,
      code: "limite_envois_jour",
      retryAt: nextWindowStart(now, "day"),
    };
  }
  if (
    recipientKeys.some(
      (key) => (counts.get(key) ?? 0) + 1 > LIMITS.sendsPerRecipientPerDay,
    )
  ) {
    return {
      ok: false,
      code: "limite_destinataire",
      retryAt: nextWindowStart(now, "day"),
    };
  }
  const known = new Set((fanout?.results ?? []).map((row) => row.recipient));
  const fresh = recipientIds.filter((id) => !known.has(id)).length;
  if (known.size + fresh > LIMITS.distinctRecipientsPerDay) {
    return {
      ok: false,
      code: "limite_destinataires_jour",
      retryAt: nextWindowStart(now, "day"),
    };
  }
  if (
    (waiting?.results ?? []).some(
      (row) => Number(row.n ?? 0) >= LIMITS.waitingPerRecipient,
    )
  ) {
    return { ok: false, code: "limite_en_attente_destinataire" };
  }
  return { ok: true };
}
