// Creation of an invitation that holds a brief (plan 06-03, decisions P1, P2, P10, P20; UI-SPEC
// D77). The sender's Claude names an address that is no contact: the brief is sealed by the Vault
// under the id its message will have, kept on one brief_invitation row, and the sender gets a link
// and a backup code to hand over themselves. The platform writes nothing to the address.
//
// Every refusal and every opt-out is decided inside the INSERT itself (INV-04, plan 06-07): the caps
// of the sender, the breaker and the suspension are conditions of one INSERT ... SELECT, and the
// row of an address that opted out or that two other senders already invited is inserted inert,
// with no ciphertext and the same answer to the sender (UI-SPEC D62). Two concurrent calls can
// therefore never both take the last slot.
//
// Nothing here stores the address, the link token or the backup code: the address is a keyed HMAC
// and a masked hint, the token and the code are derived again from the invitation id and epoch
// (core/invite/crypto.ts) and only their SHA-256 reaches the row.
import type { Brief, BriefDigest } from "@relay/shared";
import { type Keyring, seal } from "../../vault/vault.ts";
import {
  admitInvitationSend,
  releaseInvitationSend,
} from "../policy/limits.ts";
import { INVITE_LIMITS } from "./config.ts";
import {
  addressHmac,
  deriveLink,
  type InviteKeys,
  invitationMessageId,
  maskEmail,
  newInvitationId,
  sha256Hex,
} from "./crypto.ts";

export interface InvitationDeps {
  db: D1Database;
  ring: Keyring;
  keys: InviteKeys;
  now: number;
}

export interface InvitationInput {
  senderId: string;
  // The normalised address, already accepted by isAcceptableAddress.
  address: string;
  // The validated brief (it is what gets sealed) and its canonical text and digest (what is hashed).
  brief: Brief;
  canonical: string;
  digest: BriefDigest;
  canonV: number;
}

// The facts of an open invitation that a result text or a page needs. The token and the code are
// derived on demand: the caller decides whether the session may see them (tainted: never).
export interface InvitationFacts {
  invitationId: string;
  messageId: string;
  token: string;
  code: string;
  hint: string;
  sizeChars: number;
  createdAt: number;
  expiresAt: number;
}

export type CreateOutcome =
  | ({ outcome: "created" | "replay" | "exists" } & InvitationFacts)
  // A sender cap refused the row (plan 06-07, INV-04): nothing was written. nextAt is the first
  // instant at which the rolling window would admit one more.
  | { outcome: "cap_day" | "cap_young"; nextAt: number }
  | { outcome: "cap_open" }
  // The global hourly breaker or the report-driven suspension: one outcome, the sender cannot tell
  // which of the two applies (UI-SPEC B3).
  | { outcome: "service" }
  | ({ outcome: "accepted_awaiting"; claimedAt: number } & Omit<
      InvitationFacts,
      "token" | "code"
    >);

export interface OpenRow {
  id: string;
  message_id: string;
  state: string;
  content_sha256: string;
  invitee_hint: string | null;
  link_epoch: number;
  size_chars: number;
  created_at: number;
  expires_at: number;
  claimed_at: number | null;
}

// D1 binds an ArrayBuffer as a BLOB.
function blob(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

// The non-expired pending or claimed invitation of one sender for one address, if any. A row past
// its expires_at is expired whatever its stored state (UI-SPEC D77), so it never counts.
export function openForPair(
  db: D1Database,
  senderId: string,
  inviteeHmac: string,
  now: number,
): Promise<OpenRow | null> {
  return db
    .prepare(
      `SELECT id, message_id, state, content_sha256, invitee_hint, link_epoch, size_chars,
              created_at, expires_at, claimed_at
         FROM brief_invitation
        WHERE sender_id = ?1 AND invitee_hmac = ?2 AND state IN ('pending', 'claimed')
          AND expires_at > ?3`,
    )
    .bind(senderId, inviteeHmac, now)
    .first<OpenRow>();
}

// The held request that asked for this invitation (plan 06-09), closed because the invitation it
// asked for is already open: nothing new is created, the held send is decided. Conditioned on the
// open row of the pair, so a request is never closed without an invitation to show.
function closeHeldOnExisting(
  db: D1Database,
  pendingId: string,
  senderId: string,
  inviteeHmac: string,
  now: number,
): Promise<D1Result> {
  return db
    .prepare(
      `UPDATE pending_send
          SET status = 'confirmed', decided_at = ?1, ciphertext = NULL, wrap = NULL, wrap_ref = NULL
        WHERE id = ?2 AND user_id = ?3 AND status = 'pending' AND expires_at > ?1
          AND invitee_hmac = ?4
          AND EXISTS (SELECT 1 FROM brief_invitation
                       WHERE sender_id = ?3 AND invitee_hmac = ?4
                         AND state IN ('pending', 'claimed') AND expires_at > ?1)`,
    )
    .bind(now, pendingId, senderId, inviteeHmac)
    .run();
}

async function heldRequestOpen(
  db: D1Database,
  pendingId: string,
  senderId: string,
  now: number,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS open FROM pending_send
        WHERE id = ?1 AND user_id = ?2 AND status = 'pending' AND expires_at > ?3`,
    )
    .bind(pendingId, senderId, now)
    .first<{ open: number }>();
  return row !== null;
}

async function factsOf(
  row: OpenRow,
  keys: InviteKeys,
): Promise<InvitationFacts> {
  const { token, code } = await deriveLink(
    keys.linkKey,
    row.id,
    row.link_epoch,
  );
  return {
    invitationId: row.id,
    messageId: row.message_id,
    token,
    code,
    hint: row.invitee_hint ?? "",
    sizeChars: row.size_chars,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

// What an open invitation answers to a new send of this brief: the same brief while pending is a
// replay (no write), another brief is « exists », and a claimed one waits for the sender.
async function answerFor(
  row: OpenRow,
  digest: BriefDigest,
  keys: InviteKeys,
): Promise<CreateOutcome> {
  const facts = await factsOf(row, keys);
  if (row.state === "claimed") {
    // A claimed invitation shows neither its link nor its code (UI-SPEC D75): they are left out.
    return {
      outcome: "accepted_awaiting",
      claimedAt: row.claimed_at ?? 0,
      invitationId: facts.invitationId,
      messageId: facts.messageId,
      hint: facts.hint,
      sizeChars: facts.sizeChars,
      createdAt: facts.createdAt,
      expiresAt: facts.expiresAt,
    };
  }
  return {
    outcome: row.content_sha256 === digest.sha256 ? "replay" : "exists",
    ...facts,
  };
}

// The creation of an invitation after the human confirmed the held send that asked for it (plan
// 06-09): the same rules as an untainted send, plus the held request, which the creation consumes in
// the same batch (no invitation without its closed request, no closed request without its
// invitation).
export interface HeldInvitationOptions {
  heldSend: { pendingId: string };
}

// Only with a held send: the held request is no longer open (cancelled, expired or decided
// elsewhere), so nothing was created for it.
export type HeldClosed = { outcome: "held_closed" };

export function createInvitation(
  deps: InvitationDeps,
  input: InvitationInput,
): Promise<CreateOutcome>;
export function createInvitation(
  deps: InvitationDeps,
  input: InvitationInput,
  options: HeldInvitationOptions,
): Promise<CreateOutcome | HeldClosed>;
export async function createInvitation(
  deps: InvitationDeps,
  input: InvitationInput,
  options?: HeldInvitationOptions,
): Promise<CreateOutcome | HeldClosed> {
  const { db, keys, now } = deps;
  const { senderId, digest } = input;
  const heldSend = options?.heldSend;
  const inviteeHmac = await addressHmac(keys.piiKey, input.address);

  const open = await openForPair(db, senderId, inviteeHmac, now);
  if (open) {
    if (heldSend) {
      await closeHeldOnExisting(
        db,
        heldSend.pendingId,
        senderId,
        inviteeHmac,
        now,
      );
    }
    return answerFor(open, digest, keys);
  }

  const id = newInvitationId();
  const messageId = await invitationMessageId(senderId, id);
  const { token, code } = await deriveLink(keys.linkKey, id, 0);
  const hint = maskEmail(input.address);
  const sealed = await seal(
    deps.ring,
    messageId,
    JSON.stringify({ v: input.canonV, ...input.brief }),
  );
  const wrap = sealed.wraps[0];
  if (!wrap) {
    throw new Error("vault_keyring_invalid");
  }
  const expiresAt = now + INVITE_LIMITS.linkTtlMs;
  // The cap of the 24-hour window depends on the age of the account (computed here, bound below).
  const dayCap = await dayCapOf(db, senderId, now);
  const dayAgo = now - DAY_MS;

  // One transaction. (1) A row of this pair that ran out of time is aligned to « expired » and its
  // bytes erased, so it never blocks the new one (D77). (2) The row itself: only while no open row
  // of the pair exists (the unique partial index is the backstop of a race) and while every cap
  // holds (the sender is not suspended by reports, the service-wide hour is below the breaker, the
  // sender's open invitations and 24-hour creations are below their caps); inert, and without any
  // sealed byte, when the address opted out or two other senders already invited it within 24
  // hours. (3) The ledger line of the send, only when the row exists: one line per invitation, an
  // inert one included (CRED-01).
  // With a held request the row is inserted only while that request is still open and asks for
  // exactly this address (the HMAC is compared, so a request cannot be turned to another address).
  const heldGuard = heldSend
    ? ` AND EXISTS (SELECT 1 FROM pending_send
                     WHERE id = ?25 AND user_id = ?2 AND status = 'pending'
                       AND expires_at > ?15 AND invitee_hmac = ?4)`
    : "";
  let results: D1Result[];
  try {
    results = await db.batch([
      db
        .prepare(
          `UPDATE brief_invitation
              SET state = 'expired', resolved_at = ?3, ciphertext = NULL, wrap = NULL,
                  wrap_ref = NULL, erased_at = ?3
            WHERE sender_id = ?1 AND invitee_hmac = ?2 AND state IN ('pending', 'claimed')
              AND expires_at <= ?3`,
        )
        .bind(senderId, inviteeHmac, now),
      db
        .prepare(
          `INSERT INTO brief_invitation
             (id, sender_id, message_id, invitee_hmac, invitee_hint, token_hash, code_hash,
              link_epoch, state, inert, content_sha256, size_chars, size_bytes, canon_v,
              ciphertext, wrap_ref, wrap, created_at, expires_at)
           SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, 'pending', x.inert, ?8, ?9, ?10, ?11,
                  CASE WHEN x.inert = 1 THEN NULL ELSE ?12 END,
                  CASE WHEN x.inert = 1 THEN NULL ELSE ?13 END,
                  CASE WHEN x.inert = 1 THEN NULL ELSE ?14 END,
                  ?15, ?16
             FROM (SELECT CASE
                            WHEN EXISTS (SELECT 1 FROM invitation_suppression
                                          WHERE invitee_hmac = ?4)
                              OR (SELECT COUNT(DISTINCT sender_id) FROM brief_invitation
                                   WHERE invitee_hmac = ?4 AND sender_id <> ?2 AND inert = 0
                                     AND created_at > ?17) >= ?18
                            THEN 1 ELSE 0 END AS inert) AS x
            WHERE NOT EXISTS (SELECT 1 FROM brief_invitation
                               WHERE sender_id = ?2 AND invitee_hmac = ?4
                                 AND state IN ('pending', 'claimed'))
              AND (SELECT COUNT(*) FROM invitation_report
                    WHERE sender_id = ?2 AND created_at > ?19) < ?20
              AND (SELECT COUNT(*) FROM brief_invitation WHERE created_at > ?21) < ?22
              AND (SELECT COUNT(*) FROM brief_invitation
                    WHERE sender_id = ?2 AND state IN ('pending', 'claimed')
                      AND expires_at > ?15) < ?23
              AND (SELECT COUNT(*) FROM brief_invitation
                    WHERE sender_id = ?2 AND created_at > ?17) < ?24${heldGuard}`,
        )
        .bind(
          id,
          senderId,
          messageId,
          inviteeHmac,
          hint,
          await sha256Hex(token),
          await sha256Hex(code),
          digest.sha256,
          digest.sizeChars,
          digest.sizeBytes,
          input.canonV,
          blob(sealed.ciphertext),
          wrap.keyRef,
          blob(wrap.wrapped),
          now,
          expiresAt,
          dayAgo,
          INVITE_LIMITS.perInviteeOtherSendersPer24h,
          now - INVITE_LIMITS.reportWindowMs,
          INVITE_LIMITS.reportsToSuspend,
          now - HOUR_MS,
          INVITE_LIMITS.globalPerHour,
          INVITE_LIMITS.maxOpenPerSender,
          dayCap,
          ...(heldSend ? [heldSend.pendingId] : []),
        ),
      db
        .prepare(
          `INSERT OR IGNORE INTO credit_ledger (user_id, kind, delta, ref_id, created_at)
           SELECT ?1, 'send', -1, ?2, ?3
            WHERE EXISTS (SELECT 1 FROM brief_invitation WHERE id = ?4 AND sender_id = ?1)`,
        )
        .bind(senderId, messageId, now, id),
      // Last: the held request is decided only when its invitation exists (inserted just above).
      ...(heldSend
        ? [
            db
              .prepare(
                `UPDATE pending_send
                    SET status = 'confirmed', decided_at = ?1, ciphertext = NULL, wrap = NULL,
                        wrap_ref = NULL
                  WHERE id = ?2 AND user_id = ?3 AND status = 'pending' AND expires_at > ?1
                    AND EXISTS (SELECT 1 FROM brief_invitation WHERE id = ?4 AND sender_id = ?3)`,
              )
              .bind(now, heldSend.pendingId, senderId, id),
          ]
        : []),
    ]);
  } catch (error) {
    // A concurrent create won the unique index: answer from the row that is there now.
    const winner = await openForPair(db, senderId, inviteeHmac, now);
    if (winner) {
      if (heldSend) {
        await closeHeldOnExisting(
          db,
          heldSend.pendingId,
          senderId,
          inviteeHmac,
          now,
        );
      }
      return answerFor(winner, digest, keys);
    }
    throw error;
  }

  if (results[1]?.meta.changes === 1) {
    return {
      outcome: "created",
      invitationId: id,
      messageId,
      token,
      code,
      hint,
      sizeChars: digest.sizeChars,
      createdAt: now,
      expiresAt,
    };
  }
  // The insert was skipped: a cap refused it, or another call created the row of the pair between
  // the read and the batch. One read chooses which, in a fixed order. With a held request the row
  // of the pair comes first (two confirmations racing both end on the same invitation), then the
  // request itself being closed, then the caps (the request stays open for them).
  if (heldSend) {
    const raced = await openForPair(db, senderId, inviteeHmac, now);
    if (raced) {
      await closeHeldOnExisting(
        db,
        heldSend.pendingId,
        senderId,
        inviteeHmac,
        now,
      );
      return answerFor(raced, digest, keys);
    }
    if (!(await heldRequestOpen(db, heldSend.pendingId, senderId, now))) {
      return { outcome: "held_closed" };
    }
  }
  const refusal = await capRefusal(db, senderId, now, dayCap);
  if (refusal) {
    return refusal;
  }
  const winner = await openForPair(db, senderId, inviteeHmac, now);
  if (!winner) {
    throw new Error("invitation_not_stored");
  }
  return answerFor(winner, digest, keys);
}

const HOUR_MS = 3600 * 1000;
const DAY_MS = INVITE_LIMITS.rollingWindowMs;

// An account younger than youngAccountMs gets the smaller daily cap. Better Auth stores createdAt
// as ISO text (a test may write epoch milliseconds); a value that cannot be read counts as young,
// the stricter side.
export async function isYoungAccount(
  db: D1Database,
  userId: string,
  now: number,
): Promise<boolean> {
  const row = await db
    .prepare('SELECT "createdAt" AS created FROM "user" WHERE "id" = ?1')
    .bind(userId)
    .first<{ created: string | number | null }>();
  const raw = row?.created;
  const created =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && /^\d+$/.test(raw)
        ? Number(raw)
        : Date.parse(String(raw ?? ""));
  return (
    !Number.isFinite(created) || now - created < INVITE_LIMITS.youngAccountMs
  );
}

// The numbers every cap decision and the sender's own counter read, with the same conditions as the
// creation INSERT: the sender's reports in the suspension window, the service-wide creations of the
// last hour, the sender's open invitations, and the sender's creations of the last 24 hours.
export interface WindowCounts {
  reports: number;
  hourly: number;
  open: number;
  day: number;
}

export async function windowCounts(
  db: D1Database,
  senderId: string,
  now: number,
): Promise<WindowCounts | null> {
  return db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM invitation_report
           WHERE sender_id = ?1 AND created_at > ?2) AS reports,
         (SELECT COUNT(*) FROM brief_invitation WHERE created_at > ?3) AS hourly,
         (SELECT COUNT(*) FROM brief_invitation
           WHERE sender_id = ?1 AND state IN ('pending', 'claimed') AND expires_at > ?4) AS open,
         (SELECT COUNT(*) FROM brief_invitation
           WHERE sender_id = ?1 AND created_at > ?5) AS day`,
    )
    .bind(
      senderId,
      now - INVITE_LIMITS.reportWindowMs,
      now - HOUR_MS,
      now,
      now - DAY_MS,
    )
    .first<WindowCounts>();
}

// The cap of the rolling 24 hours that applies to this account: the smaller one while it is young.
export async function dayCapOf(
  db: D1Database,
  senderId: string,
  now: number,
): Promise<number> {
  return (await isYoungAccount(db, senderId, now))
    ? INVITE_LIMITS.perYoungSenderPer24h
    : INVITE_LIMITS.perSenderPer24h;
}

// The suspension by reports and the service-wide breaker: one flag, the sender cannot tell which
// of the two applies (UI-SPEC B3).
export function serviceLimited(counts: WindowCounts): boolean {
  return (
    counts.reports >= INVITE_LIMITS.reportsToSuspend ||
    counts.hourly >= INVITE_LIMITS.globalPerHour
  );
}

// The first instant at which the rolling 24 hours would admit one more creation: the invitation
// whose leaving the window brings the count back under the cap.
export async function nextSlotAt(
  db: D1Database,
  senderId: string,
  now: number,
  count: number,
  dayCap: number,
): Promise<number> {
  const dayAgo = now - DAY_MS;
  const pivot = await db
    .prepare(
      `SELECT created_at FROM brief_invitation
        WHERE sender_id = ?1 AND created_at > ?2
        ORDER BY created_at ASC LIMIT 1 OFFSET ?3`,
    )
    .bind(senderId, dayAgo, Math.max(0, count - dayCap))
    .first<{ created_at: number }>();
  return (pivot?.created_at ?? now) + DAY_MS;
}

// Why the insert changed no row, when a cap is the reason: the service limit (suspension or
// breaker) first, then the open invitations, then the 24-hour window. Null when no cap applies.
async function capRefusal(
  db: D1Database,
  senderId: string,
  now: number,
  dayCap: number,
): Promise<CreateOutcome | null> {
  const counts = await windowCounts(db, senderId, now);
  if (!counts) {
    return null;
  }
  if (serviceLimited(counts)) {
    return { outcome: "service" };
  }
  if (counts.open >= INVITE_LIMITS.maxOpenPerSender) {
    return { outcome: "cap_open" };
  }
  if (counts.day >= dayCap) {
    return {
      outcome:
        dayCap === INVITE_LIMITS.perYoungSenderPer24h ? "cap_young" : "cap_day",
      nextAt: await nextSlotAt(db, senderId, now, counts.day, dayCap),
    };
  }
  return null;
}

// The units the creation takes from the phase-4 send caps, then the invitation itself (plan 06-09):
// what the tool does for an untainted send, run at the web confirmation of a held one. A pending
// invitation of the pair takes no unit; a unit taken for a call that created nothing (a cap, a
// race lost to a twin, a closed request, a failure) is given back.
export type HeldCreateOutcome =
  | CreateOutcome
  | HeldClosed
  | {
      outcome: "units";
      code: "limite_envois_heure" | "limite_envois_jour";
      retryAt: number;
    };

export async function createHeldInvitation(
  deps: InvitationDeps,
  input: InvitationInput,
  pendingId: string,
): Promise<HeldCreateOutcome> {
  const { db, keys, now } = deps;
  const inviteeHmac = await addressHmac(keys.piiKey, input.address);
  const open = await openForPair(db, input.senderId, inviteeHmac, now);
  let admitted: Awaited<ReturnType<typeof admitInvitationSend>> | null = null;
  if (!open) {
    admitted = await admitInvitationSend(db, input.senderId, now);
    if (!admitted.ok) {
      return {
        outcome: "units",
        code: admitted.code,
        retryAt: admitted.retryAt,
      };
    }
  }
  let created: CreateOutcome | HeldClosed;
  try {
    created = await createInvitation(deps, input, { heldSend: { pendingId } });
  } catch (error) {
    if (admitted?.ok) {
      await releaseInvitationSend(db, admitted.admitted);
    }
    throw error;
  }
  if (admitted?.ok && created.outcome !== "created") {
    await releaseInvitationSend(db, admitted.admitted);
  }
  return created;
}
