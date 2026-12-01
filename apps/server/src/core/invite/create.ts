// Creation of an invitation that holds a brief (plan 06-03, decisions P1, P2, P10, P20; UI-SPEC
// D77). The sender's Claude names an address that is no contact: the brief is sealed by the Vault
// under the id its message will have, kept on one brief_invitation row, and the sender gets a link
// and a backup code to hand over themselves. The platform writes nothing to the address.
//
// Nothing here stores the address, the link token or the backup code: the address is a keyed HMAC
// and a masked hint, the token and the code are derived again from the invitation id and epoch
// (core/invite/crypto.ts) and only their SHA-256 reaches the row.
import type { Brief, BriefDigest } from "@relay/shared";
import { type Keyring, seal } from "../../vault/vault.ts";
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

export async function createInvitation(
  deps: InvitationDeps,
  input: InvitationInput,
): Promise<CreateOutcome> {
  const { db, keys, now } = deps;
  const { senderId, digest } = input;
  const inviteeHmac = await addressHmac(keys.piiKey, input.address);

  const open = await openForPair(db, senderId, inviteeHmac, now);
  if (open) {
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

  // One transaction. (1) A row of this pair that ran out of time is aligned to « expired » and its
  // bytes erased, so it never blocks the new one (D77). (2) The row itself, only while no open row
  // of the pair exists; the unique partial index is the backstop of a race. (3) The ledger line of
  // the send, only when the row exists: one line per invitation (CRED-01).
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
           SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, 'pending', 0, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
                  ?15, ?16
            WHERE NOT EXISTS (SELECT 1 FROM brief_invitation
                               WHERE sender_id = ?2 AND invitee_hmac = ?4
                                 AND state IN ('pending', 'claimed'))`,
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
        ),
      db
        .prepare(
          `INSERT OR IGNORE INTO credit_ledger (user_id, kind, delta, ref_id, created_at)
           SELECT ?1, 'send', -1, ?2, ?3
            WHERE EXISTS (SELECT 1 FROM brief_invitation WHERE id = ?4 AND sender_id = ?1)`,
        )
        .bind(senderId, messageId, now, id),
    ]);
  } catch (error) {
    // A concurrent create won the unique index: answer from the row that is there now.
    const winner = await openForPair(db, senderId, inviteeHmac, now);
    if (winner) {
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
  // The insert was skipped: another call created the row between the read and the batch.
  const winner = await openForPair(db, senderId, inviteeHmac, now);
  if (!winner) {
    throw new Error("invitation_not_stored");
  }
  return answerFor(winner, digest, keys);
}
