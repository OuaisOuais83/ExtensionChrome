// The invited person's side of an invitation (plan 06-03, UI-SPEC P33, P33b, P35b; research
// Patterns 3 and 4). The link opens only a read-only lookup: the secret is the mailbox, never the
// link. A sign-in code is requested only for the address whose HMAC the row holds, and the claim
// requires a verified session address whose HMAC equals it, re-checked inside the UPDATE.
import type { Auth } from "../../auth/create-auth.ts";
import { callAuth, type SessionUser } from "../../auth/internal.ts";
import { logEvent } from "../../log.ts";
import { notificationId, notificationStatement } from "../notify.ts";
import { INVITE_LIMITS } from "./config.ts";
import {
  addressHmac,
  INVITE_TOKEN_PATTERN,
  type InviteKeys,
  isAcceptableAddress,
  sha256Hex,
} from "./crypto.ts";

// What a page needs to render an invitation, read by the link token. The sender's name and
// e-mail come from the account row (the e-mail is the verified one); the invitee's address is
// never in it, only its HMAC.
export interface InvitationByToken {
  id: string;
  sender_id: string;
  state: string;
  inert: number;
  invitee_hmac: string | null;
  size_chars: number;
  otp_sends: number;
  request_id: string | null;
  claimed_by: string | null;
  created_at: number;
  expires_at: number;
  sender_name: string | null;
  sender_email: string;
}

// The row of a link token, or null. A token that is not 40 lowercase hex characters is refused
// before any query; a row whose expires_at has passed is gone for every surface (UI-SPEC D77).
export async function findByToken(
  db: D1Database,
  token: string,
  now: number,
): Promise<InvitationByToken | null> {
  if (!INVITE_TOKEN_PATTERN.test(token)) {
    return null;
  }
  return db
    .prepare(
      `SELECT bi.id, bi.sender_id, bi.state, bi.inert, bi.invitee_hmac, bi.size_chars,
              bi.otp_sends, bi.request_id, bi.claimed_by, bi.created_at, bi.expires_at,
              u."name" AS sender_name, u."email" AS sender_email
         FROM brief_invitation bi JOIN "user" u ON u."id" = bi.sender_id
        WHERE bi.token_hash = ?1 AND bi.expires_at > ?2`,
    )
    .bind(await sha256Hex(token), now)
    .first<InvitationByToken>();
}

// Sends the phase-2 sign-in code to the typed address, and only when it is the invited one. The
// caller answers the same page whatever happens here: nothing is returned and nothing is thrown,
// so a mismatch, a spent counter and a failed send are indistinguishable from a send (a failure
// is a log event only). Timing is best effort: a mismatch computes the same address HMAC and reads
// the same row the match goes on to update, so the two branches do comparable work before the
// send itself.
export async function requestCode(
  env: Env,
  makeAuth: () => Auth,
  request: Request,
  row: InvitationByToken,
  typedAddress: string,
  keys: InviteKeys,
  now: number = Date.now(),
): Promise<void> {
  try {
    const address = isAcceptableAddress(typedAddress);
    const typedHmac = await addressHmac(keys.piiKey, address ?? typedAddress);
    if (
      address === null ||
      row.state !== "pending" ||
      row.inert === 1 ||
      row.expires_at <= now ||
      row.invitee_hmac === null ||
      typedHmac !== row.invitee_hmac
    ) {
      await env.DB.prepare(
        "SELECT otp_sends FROM brief_invitation WHERE id = ?1",
      )
        .bind(row.id)
        .first();
      return;
    }
    // The counter first: five codes per invitation, however the sends end (decision P7).
    const counted = await env.DB.prepare(
      `UPDATE brief_invitation SET otp_sends = otp_sends + 1
        WHERE id = ?1 AND state = 'pending' AND otp_sends < ?2`,
    )
      .bind(row.id, INVITE_LIMITS.maxOtpSends)
      .run();
    if (counted.meta.changes !== 1) {
      logEvent({
        event: "invitation_step",
        inviteStep: "code_request",
        stepOutcome: "rate_limited",
      });
      return;
    }
    const sent = await callAuth(
      env,
      makeAuth(),
      request,
      "/email-otp/send-verification-otp",
      {
        email: address,
        type: "sign-in",
      },
    );
    // The library answers 429 when its own limit is reached: logged, never shown.
    logEvent({
      event: "invitation_step",
      inviteStep: "code_request",
      stepOutcome:
        sent.status === 429
          ? "rate_limited"
          : sent.ok
            ? "changed"
            : "unchanged",
    });
  } catch {
    // Never echoed: the page is the same on every path.
    logEvent({
      event: "invitation_step",
      inviteStep: "code_request",
      stepOutcome: "unchanged",
    });
  }
}

// Whether `ownerId` holds a blocked row for `otherId` (phase-5 D44: a block is a contact row of
// status 'blocked'; a deleted contact is 'removed' and never counts).
export async function hasBlocked(
  db: D1Database,
  ownerId: string,
  otherId: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS found FROM contact
        WHERE owner_id = ?1 AND contact_user_id = ?2 AND status = 'blocked'`,
    )
    .bind(ownerId, otherId)
    .first<{ found: number }>();
  return row !== null;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function hex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

export type ClaimOutcome = "claimed" | "replay" | "lost";

// The invited person says yes (decision P11). One batch: the invitation moves pending -> claimed
// for this verified address, the phase-3 contact request is born in state claimed (the sender
// still has to confirm: owner rule O5), and the sender is told by the phase-3 notification. The
// brief stays sealed and no contact exists until the sender confirms. A replay by the claimer
// answers the same way and writes nothing.
//
// Blocks (UI-SPEC D76, phase-5 D44). The invitee who blocked the sender claims nothing: the
// UPDATE refuses it. A claim by a person the sender blocked is stored with silenced_at = now: the
// notification statement below (condition silenced_at IS NULL) writes nothing for it, the sender
// lists no request and no open link for it, and the invitee follows the normal flow, never told.
export async function claimInvitation(
  db: D1Database,
  row: InvitationByToken,
  user: SessionUser,
  keys: InviteKeys,
  now: number,
): Promise<{ outcome: ClaimOutcome; notificationId: string | null }> {
  if (
    row.claimed_by === user.id &&
    (row.state === "claimed" || row.state === "confirmed")
  ) {
    return { outcome: "replay", notificationId: null };
  }
  if (!user.emailVerified || row.invitee_hmac === null) {
    return { outcome: "lost", notificationId: null };
  }
  const sessionHmac = await addressHmac(keys.piiKey, user.email);
  if (sessionHmac !== row.invitee_hmac) {
    return { outcome: "lost", notificationId: null };
  }
  const requestId = `inv_${base64Url(crypto.getRandomValues(new Uint8Array(16)))}`;
  const requestTokenHash = await sha256Hex(
    hex(crypto.getRandomValues(new Uint8Array(32))),
  );
  const notice = await notificationId("contact_request", requestId);
  // The invitation points at the request row (a foreign key) and the request row is read from the
  // invitation just updated, so the check is deferred to the end of the transaction.
  const results = await db.batch([
    db.prepare("PRAGMA defer_foreign_keys = true"),
    db
      .prepare(
        `UPDATE brief_invitation
            SET state = 'claimed', claimed_by = ?2, claimed_at = ?3, request_id = ?4
          WHERE id = ?1 AND state = 'pending' AND inert = 0 AND expires_at > ?3
            AND invitee_hmac = ?5 AND sender_id <> ?2
            AND NOT EXISTS (
              SELECT 1 FROM contact c
               WHERE c.owner_id = ?2 AND c.contact_user_id = brief_invitation.sender_id
                 AND c.status = 'blocked')`,
      )
      .bind(row.id, user.id, now, requestId, sessionHmac),
    db
      .prepare(
        `INSERT INTO contact_invitation
           (id, inviter_id, token_hash, state, invitee_id, created_at, expires_at, claimed_at,
            silenced_at)
         SELECT request_id, sender_id, ?5, 'claimed', claimed_by, ?3, expires_at, ?3,
                CASE WHEN EXISTS (
                       SELECT 1 FROM contact c
                        WHERE c.owner_id = brief_invitation.sender_id
                          AND c.contact_user_id = brief_invitation.claimed_by
                          AND c.status = 'blocked')
                     THEN ?3 ELSE NULL END
           FROM brief_invitation
          WHERE id = ?1 AND state = 'claimed' AND claimed_by = ?2 AND claimed_at = ?3
            AND request_id = ?4`,
      )
      .bind(row.id, user.id, now, requestId, requestTokenHash),
    notificationStatement(db, {
      id: notice,
      kind: "contact_request",
      refId: requestId,
      userId: row.sender_id,
      actorId: user.id,
      now,
    }),
  ]);
  if (results[1]?.meta.changes === 1) {
    return { outcome: "claimed", notificationId: notice };
  }
  // Nothing changed: the same person claimed in another tab a moment ago, or the invitation is
  // no longer open for this address.
  const current = await db
    .prepare("SELECT claimed_by FROM brief_invitation WHERE id = ?1")
    .bind(row.id)
    .first<{ claimed_by: string | null }>();
  return {
    outcome: current?.claimed_by === user.id ? "replay" : "lost",
    notificationId: null,
  };
}

// The invited person (or anyone holding the link) closes the invitation (plan 06-06, decision P9,
// UI-SPEC D61, D74). One batch each, so a refusal never leaves the sealed brief behind: the state,
// the date and the erasure of the bytes move together, and only while the invitation is still
// pending, not inert and not past its end (D77). « already » is the repeat of the same action
// (it writes nothing and answers the same page); « closed » is any other state, which the page
// shows as the neutral ended page.
export type CloseOutcome = "declined" | "reported" | "already" | "closed";

export const REPORT_REASONS = ["inconnu", "spam", "phishing", "autre"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export function parseReportReason(
  value: string | undefined,
): ReportReason | null {
  return REPORT_REASONS.find((reason) => reason === value) ?? null;
}

// The global opt-out row, written only for a proven visitor who ticked the box: the HMAC of the
// invited address of this very invitation, read from the row inside the batch, never typed.
function suppressionStatement(
  db: D1Database,
  id: string,
  state: "declined" | "reported",
  now: number,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR IGNORE INTO invitation_suppression (invitee_hmac, created_at)
       SELECT invitee_hmac, ?3 FROM brief_invitation
        WHERE id = ?1 AND state = ?2 AND resolved_at = ?3 AND invitee_hmac IS NOT NULL`,
    )
    .bind(id, state, now);
}

async function stateOf(db: D1Database, id: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT state FROM brief_invitation WHERE id = ?1")
    .bind(id)
    .first<{ state: string }>();
  return row?.state ?? null;
}

export async function declineInvitation(
  db: D1Database,
  row: Pick<InvitationByToken, "id">,
  opts: { suppress: boolean; now: number },
): Promise<{
  outcome: Extract<CloseOutcome, "declined" | "already" | "closed">;
}> {
  const statements = [
    db
      .prepare(
        `UPDATE brief_invitation
            SET state = 'declined', resolved_at = ?2, ciphertext = NULL, wrap = NULL,
                wrap_ref = NULL, erased_at = ?2
          WHERE id = ?1 AND state = 'pending' AND inert = 0 AND expires_at > ?2`,
      )
      .bind(row.id, opts.now),
  ];
  if (opts.suppress) {
    statements.push(suppressionStatement(db, row.id, "declined", opts.now));
  }
  const results = await db.batch(statements);
  if (results[0]?.meta.changes === 1) {
    return { outcome: "declined" };
  }
  return {
    outcome: (await stateOf(db, row.id)) === "declined" ? "already" : "closed",
  };
}

export async function reportInvitation(
  db: D1Database,
  row: Pick<InvitationByToken, "id">,
  opts: { reason: ReportReason; suppress: boolean; now: number },
): Promise<{
  outcome: Extract<CloseOutcome, "reported" | "already" | "closed">;
}> {
  // The report row first, while the invitation is still pending; one per invitation (primary key).
  const statements = [
    db
      .prepare(
        `INSERT OR IGNORE INTO invitation_report (invitation_id, sender_id, reason, created_at)
         SELECT id, sender_id, ?2, ?3 FROM brief_invitation
          WHERE id = ?1 AND state = 'pending' AND inert = 0 AND expires_at > ?3`,
      )
      .bind(row.id, opts.reason, opts.now),
    db
      .prepare(
        `UPDATE brief_invitation
            SET state = 'reported', resolved_at = ?2, ciphertext = NULL, wrap = NULL,
                wrap_ref = NULL, erased_at = ?2
          WHERE id = ?1 AND state = 'pending' AND inert = 0 AND expires_at > ?2`,
      )
      .bind(row.id, opts.now),
  ];
  if (opts.suppress) {
    statements.push(suppressionStatement(db, row.id, "reported", opts.now));
  }
  const results = await db.batch(statements);
  if (results[1]?.meta.changes === 1) {
    return { outcome: "reported" };
  }
  return {
    outcome: (await stateOf(db, row.id)) === "reported" ? "already" : "closed",
  };
}

// Whether the address behind this HMAC opted out of every invitation (read for the page that
// confirms it, never for a decision about another sender).
export async function hasSuppression(
  db: D1Database,
  inviteeHmac: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      "SELECT 1 AS found FROM invitation_suppression WHERE invitee_hmac = ?1",
    )
    .bind(inviteeHmac)
    .first<{ found: number }>();
  return row !== null;
}
