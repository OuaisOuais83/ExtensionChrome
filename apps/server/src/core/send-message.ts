// The send use case (plan 03-01). The MCP tool is a thin adapter over sendMessage(): everything
// that matters (who may receive, what is stored, what the receipt says) is decided here.
//
// One send is: resolve the recipient among the sender's active contacts, canonicalise the
// brief, derive a deterministic message id, seal the brief with a fresh key, and write the
// message and its wrapped key in one atomic D1 batch. Nothing readable is ever stored.
import {
  type Brief,
  type BriefRefusal,
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
  validateBrief,
} from "@relay/shared";
import { type Keyring, seal } from "../vault/vault.ts";
import { countSends } from "./credits.ts";

// A1: a message is readable for 30 days from the send. Read-side enforcement is in the pages;
// the purge itself arrives in phase 5.
export const MESSAGE_TTL_MS = 30 * 24 * 3600 * 1000;

const encoder = new TextEncoder();

export interface SendDeps {
  db: D1Database;
  ring: Keyring;
  senderId: string;
  now?: () => number;
}

export interface SendInput {
  to: string;
  brief: Brief;
  idempotencyKey?: string;
}

export interface Receipt {
  messageId: string;
  recipient: { contactId: string; email: string };
  sizeChars: number;
  sizeBytes: number;
  sha256: string;
  sentAt: string;
  // The sender's running count of sends (credit ledger), this one included.
  sendsTotal: number;
}

export type SendResult =
  | { ok: true; status: "sent" | "duplicate"; receipt: Receipt }
  | { ok: false; reason: "unknown_recipient" | "conflict" }
  | { ok: false; reason: "invalid"; refusal: BriefRefusal };

interface ResolvedContact {
  contactId: string;
  userId: string;
  email: string;
}

// Exactly one active contact of the sender, by contact id or by e-mail (any case). Zero or
// several rows mean "unknown": nothing is sent when there is the slightest doubt.
async function resolveContact(
  db: D1Database,
  senderId: string,
  to: string,
): Promise<ResolvedContact | null> {
  const rows = await db
    .prepare(
      `SELECT c."id" AS contact_id, u."id" AS user_id, u."email" AS email
         FROM contact c JOIN "user" u ON u."id" = c.contact_user_id
        WHERE c.owner_id = ?1 AND c.status = 'active'
          AND (c."id" = ?2 OR lower(u."email") = lower(?2))
        LIMIT 2`,
    )
    .bind(senderId, to)
    .all<{ contact_id: string; user_id: string; email: string }>();
  if (rows.results.length !== 1) {
    return null;
  }
  const row = rows.results[0];
  return row
    ? { contactId: row.contact_id, userId: row.user_id, email: row.email }
    : null;
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", encoder.encode(text)),
  );
}

function hex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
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

// D1 binds an ArrayBuffer as a BLOB.
function blob(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

interface StoredMessage {
  id: string;
  recipient_id: string;
  content_sha256: string;
  size_chars: number;
  size_bytes: number;
  created_at: number;
}

const CONFLICT = { ok: false, reason: "conflict" } as const;

const STORED_COLUMNS =
  "id, recipient_id, content_sha256, size_chars, size_bytes, created_at";

function findById(
  db: D1Database,
  senderId: string,
  id: string,
): Promise<StoredMessage | null> {
  return db
    .prepare(
      `SELECT ${STORED_COLUMNS} FROM message WHERE id = ?1 AND sender_id = ?2`,
    )
    .bind(id, senderId)
    .first<StoredMessage>();
}

function findByKey(
  db: D1Database,
  senderId: string,
  idemKey: string,
): Promise<StoredMessage | null> {
  return db
    .prepare(
      `SELECT ${STORED_COLUMNS} FROM message WHERE sender_id = ?1 AND idem_key = ?2`,
    )
    .bind(senderId, idemKey)
    .first<StoredMessage>();
}

// The same send: the same person and the same canonical content. A key reused for another
// brief, or for the same brief to someone else, is not the same send.
function sameSend(
  row: StoredMessage,
  target: {
    recipient: ResolvedContact;
    digest: { sha256: string };
  },
): boolean {
  return (
    row.content_sha256 === target.digest.sha256 &&
    row.recipient_id === target.recipient.userId
  );
}

async function storedReceipt(
  db: D1Database,
  senderId: string,
  recipient: ResolvedContact,
  row: StoredMessage,
): Promise<Receipt> {
  return {
    messageId: row.id,
    recipient: { contactId: recipient.contactId, email: recipient.email },
    sizeChars: row.size_chars,
    sizeBytes: row.size_bytes,
    sha256: row.content_sha256,
    sentAt: new Date(row.created_at).toISOString(),
    sendsTotal: await countSends(db, senderId),
  };
}

export async function sendMessage(
  deps: SendDeps,
  input: SendInput,
): Promise<SendResult> {
  // Defence in depth: the tool validates too, but any other caller gets the same rule. The
  // validated brief is the newline-normalised one, the one that is hashed and sealed.
  const validated = validateBrief(input.brief);
  if (!validated.ok) {
    return { ok: false, reason: "invalid", refusal: validated.refusal };
  }
  const brief = validated.brief;

  const recipient = await resolveContact(deps.db, deps.senderId, input.to);
  if (!recipient) {
    return { ok: false, reason: "unknown_recipient" };
  }

  const canonical = canonicalBriefMarkdown(brief);
  const digest = await briefDigest(canonical);
  const now = deps.now?.() ?? Date.now();

  // A6: the same content to the same person on the same UTC day is the same message, whatever
  // key the model sends, so a regenerated key cannot create a second send.
  const day = new Date(now).toISOString().slice(0, 10);
  const autoKey = `auto:${hex(await sha256(`${recipient.userId}|${digest.sha256}`))}:${day}`;
  const messageId = `msg_${base64Url(await sha256(`relay/msg/v1|${deps.senderId}|${autoKey}`)).slice(0, 22)}`;
  const idemKey = input.idempotencyKey ?? autoKey;

  const target = { messageId, recipient, digest };
  const receiptOf = async (row: StoredMessage): Promise<SendResult> => ({
    ok: true,
    status: "duplicate",
    receipt: await storedReceipt(deps.db, deps.senderId, recipient, row),
  });

  // A key the caller already used: the same brief to the same person is the same send (nothing
  // is written); anything else under that key is a conflict. Without a caller key the effective
  // key is derived from the content, so the batch below is what makes a repeat idempotent.
  if (input.idempotencyKey !== undefined) {
    const prior = await findByKey(deps.db, deps.senderId, input.idempotencyKey);
    if (prior) {
      return sameSend(prior, target) ? receiptOf(prior) : CONFLICT;
    }
  }

  const sealed = await seal(
    deps.ring,
    messageId,
    JSON.stringify({ v: CANON_VERSION, ...brief }),
  );
  const wrap = sealed.wraps[0];
  if (!wrap) {
    throw new Error("vault_keyring_invalid");
  }
  const ciphertext = blob(sealed.ciphertext);

  // One transaction: the message, the wrap of its key and its ledger row land together or not at
  // all. Every statement is INSERT OR IGNORE keyed by the deterministic id, so a repeat adds
  // nothing, in particular no second ledger row (UNIQUE (kind, ref_id)).
  const [inserted] = await deps.db.batch([
    deps.db
      .prepare(
        `INSERT OR IGNORE INTO message
           (id, sender_id, recipient_id, idem_key, state, content_sha256, size_chars,
            size_bytes, canon_v, ciphertext, created_at, expires_at)
         VALUES (?1, ?2, ?3, ?4, 'delivered', ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
      )
      .bind(
        messageId,
        deps.senderId,
        recipient.userId,
        idemKey,
        digest.sha256,
        digest.sizeChars,
        digest.sizeBytes,
        CANON_VERSION,
        ciphertext,
        now,
        now + MESSAGE_TTL_MS,
      ),
    // The wrap is written only next to the ciphertext it opens: when the message already
    // existed, the stored ciphertext differs from this call's (random IV) and nothing is added,
    // so the key of one call is never mixed with the ciphertext of another.
    deps.db
      .prepare(
        `INSERT OR IGNORE INTO message_key (message_id, kind, key_ref, wrapped, created_at)
         SELECT ?1, ?2, ?3, ?4, ?5
          WHERE EXISTS (SELECT 1 FROM message WHERE id = ?1 AND ciphertext = ?6)`,
      )
      .bind(
        messageId,
        wrap.kind,
        wrap.keyRef,
        blob(wrap.wrapped),
        now,
        ciphertext,
      ),
    // One ledger row per message, only when the message exists (a skipped insert never leaves
    // a row without a message). Nothing here reads a balance: sending is never blocked.
    deps.db
      .prepare(
        `INSERT OR IGNORE INTO credit_ledger (user_id, kind, delta, ref_id, created_at)
         SELECT ?1, 'send', -1, ?2, ?3
          WHERE EXISTS (SELECT 1 FROM message WHERE id = ?2 AND sender_id = ?1)`,
      )
      .bind(deps.senderId, messageId, now),
  ]);
  const created = inserted?.meta.changes === 1;

  // Re-read what is stored: it covers a concurrent call that won the UNIQUE (sender_id,
  // idem_key) with another id, and it gives a duplicate the first call's receipt values.
  const stored = await findById(deps.db, deps.senderId, messageId);
  if (stored) {
    if (!sameSend(stored, target)) {
      return CONFLICT;
    }
    if (created) {
      return {
        ok: true,
        status: "sent",
        receipt: await storedReceipt(deps.db, deps.senderId, recipient, stored),
      };
    }
    return receiptOf(stored);
  }
  const byKey = await findByKey(deps.db, deps.senderId, idemKey);
  if (byKey) {
    return sameSend(byKey, target) ? receiptOf(byKey) : CONFLICT;
  }
  // Nothing stored and nobody holds the key: the insert was refused by a constraint. Never
  // report a send that did not happen.
  throw new Error("send_not_stored");
}
