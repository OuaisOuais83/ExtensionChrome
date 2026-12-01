// What the recipient of a message may see and do (UI-SPEC P14 to P16; plan 03-08). Every query
// carries the signed-in user as recipient: the sender, a stranger and an unknown id match no row,
// so the pages built on it are no oracle (D12). The decision is one conditional UPDATE. The
// encrypted payload is opened only by readAccepted, and only for the page that proves its hash.
import {
  type Brief,
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
} from "@relay/shared";
import { z } from "zod";
import { type Keyring, type KeyWrap, open } from "../vault/vault.ts";

export const INBOX_PAGE_SIZE = 50;

export interface MessageMeta {
  id: string;
  // delivered, accepted (a read message is still accepted; its readAt tells them apart) or refused.
  state: "delivered" | "accepted" | "refused";
  senderEmail: string;
  senderName: string;
  // When the recipient's contact row for the sender was written; null if it no longer exists.
  contactSince: number | null;
  createdAt: number;
  acceptedAt: number | null;
  refusedAt: number | null;
  // When a connected Claude was first handed the text (open_message); null until then. The server
  // only knows the text was handed over, never that it was understood (UI-SPEC D32).
  readAt: number | null;
  expiresAt: number;
  sizeChars: number;
  sizeBytes: number;
  contentSha256: string;
}

export type RecipientView =
  | { kind: "not_found" }
  | { kind: "unavailable" }
  | { kind: "delivered" | "accepted" | "refused"; meta: MessageMeta };

interface ViewRow {
  id: string;
  state: string;
  has_content: number;
  content_sha256: string;
  size_chars: number;
  size_bytes: number;
  created_at: number;
  expires_at: number;
  accepted_at: number | null;
  refused_at: number | null;
  read_at: number | null;
  sender_email: string;
  sender_name: string;
  contact_since: number | null;
}

// The recipient is part of the WHERE. The payload column is only tested for presence here.
export async function getRecipientView(
  db: D1Database,
  id: string,
  recipientId: string,
  now: number,
): Promise<RecipientView> {
  const row = await db
    .prepare(
      `SELECT m."id", m.state, (m.ciphertext IS NOT NULL) AS has_content, m.content_sha256,
              m.size_chars, m.size_bytes, m.created_at, m.expires_at, m.accepted_at,
              m.refused_at, m.read_at, u."email" AS sender_email, u."name" AS sender_name,
              c.created_at AS contact_since
         FROM message m
         JOIN "user" u ON u."id" = m.sender_id
         LEFT JOIN contact c ON c.owner_id = m.recipient_id AND c.contact_user_id = m.sender_id
        WHERE m."id" = ?1 AND m.recipient_id = ?2`,
    )
    .bind(id, recipientId)
    .first<ViewRow>();
  if (!row) {
    return { kind: "not_found" };
  }
  if (
    row.expires_at <= now ||
    row.has_content === 0 ||
    row.state === "recalled" ||
    row.state === "expired"
  ) {
    return { kind: "unavailable" };
  }
  const state =
    row.state === "delivered"
      ? "delivered"
      : row.state === "refused"
        ? "refused"
        : "accepted";
  return {
    kind: state,
    meta: {
      id: row.id,
      state,
      senderEmail: row.sender_email,
      senderName: row.sender_name,
      contactSince: row.contact_since,
      createdAt: row.created_at,
      acceptedAt: row.accepted_at,
      refusedAt: row.refused_at,
      readAt: row.read_at,
      expiresAt: row.expires_at,
      sizeChars: row.size_chars,
      sizeBytes: row.size_bytes,
      contentSha256: row.content_sha256,
    },
  };
}

export interface DecisionResult {
  // This call moved the message out of « delivered ».
  changed: boolean;
  // Nothing changed and the recipient's message already carries a decision (another tab).
  alreadyDecided: boolean;
}

// One conditional UPDATE: the recipient, the state and the validity are all in the WHERE, so a
// double submit, a stranger and an expired message change nothing (T-03-51).
export async function decideMessage(
  db: D1Database,
  id: string,
  recipientId: string,
  decision: "accepted" | "refused",
  now: number,
): Promise<DecisionResult> {
  const statement =
    decision === "accepted"
      ? db.prepare(
          `UPDATE message SET state = 'accepted', accepted_at = ?1, accepted_via = 'web'
            WHERE id = ?2 AND recipient_id = ?3 AND state = 'delivered' AND expires_at > ?1
              AND ciphertext IS NOT NULL`,
        )
      : db.prepare(
          `UPDATE message SET state = 'refused', refused_at = ?1
            WHERE id = ?2 AND recipient_id = ?3 AND state = 'delivered' AND expires_at > ?1
              AND ciphertext IS NOT NULL`,
        );
  const result = await statement.bind(now, id, recipientId).run();
  if ((result.meta.changes ?? 0) > 0) {
    return { changed: true, alreadyDecided: false };
  }
  const row = await db
    .prepare(
      "SELECT state FROM message WHERE id = ?1 AND recipient_id = ?2 AND expires_at > ?3",
    )
    .bind(id, recipientId, now)
    .first<{ state: string }>();
  return {
    changed: false,
    alreadyDecided:
      row?.state === "accepted" ||
      row?.state === "refused" ||
      row?.state === "read",
  };
}

// The mark that hands a message to the recipient's Claude, and the only gate on its content (UI-SPEC
// D52, decision P7). One conditional UPDATE: the recipient, an open state, the validity and the
// presence of the ciphertext are all in its WHERE, so exactly one of this and the sender's recall
// wins (the recall needs read_at IS NULL in its own WHERE). true when one row matched: the first
// reading sets read_at, a re-reading keeps it. The acceptance columns are never written. The
// caller returns content only on true.
export async function markTransmitted(
  db: D1Database,
  id: string,
  recipientId: string,
  now: number,
): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE message SET state = 'read', read_at = COALESCE(read_at, ?1)
        WHERE id = ?2 AND recipient_id = ?3 AND state IN ('accepted', 'read')
          AND expires_at > ?1 AND ciphertext IS NOT NULL`,
    )
    .bind(now, id, recipientId)
    .run();
  return (result.meta.changes ?? 0) === 1;
}

const SealedBriefSchema = z.strictObject({
  v: z.literal(CANON_VERSION),
  title: z.string(),
  objective: z.string(),
  context: z.string(),
  decisions: z.string(),
  constraints: z.string(),
  openQuestions: z.string(),
});

function toBytes(value: unknown): Uint8Array {
  return new Uint8Array(value as ArrayBuffer | number[]);
}

export type OpenedMessage =
  | {
      ok: true;
      brief: Brief;
      canonical: string;
      recomputedSha256: string;
      sizeBytes: number;
    }
  | { ok: false };

// Opens the sealed brief and recomputes its SHA-256. The caller compares the digest with the
// stored receipt hash before rendering anything. Any failure is { ok: false }: the callers show
// a page that carries nothing from the message.
export async function readAccepted(
  db: D1Database,
  ring: Keyring,
  id: string,
): Promise<OpenedMessage> {
  try {
    const stored = await db
      .prepare(
        "SELECT ciphertext FROM message WHERE id = ?1 AND ciphertext IS NOT NULL",
      )
      .bind(id)
      .first<{ ciphertext: unknown }>();
    if (!stored) {
      return { ok: false };
    }
    const keys = await db
      .prepare(
        "SELECT kind, key_ref, wrapped FROM message_key WHERE message_id = ?1 AND kind = 'kms'",
      )
      .bind(id)
      .all<{ kind: string; key_ref: string; wrapped: unknown }>();
    const wraps: KeyWrap[] = keys.results.map((key) => ({
      kind: "kms",
      keyRef: key.key_ref,
      wrapped: toBytes(key.wrapped),
    }));
    const clear = await open(ring, id, toBytes(stored.ciphertext), wraps);
    const { v: _version, ...brief } = SealedBriefSchema.parse(
      JSON.parse(clear),
    );
    const canonical = canonicalBriefMarkdown(brief);
    const digest = await briefDigest(canonical);
    return {
      ok: true,
      brief,
      canonical,
      recomputedSha256: digest.sha256,
      sizeBytes: digest.sizeBytes,
    };
  } catch {
    return { ok: false };
  }
}

export type InboxTag =
  | "decide"
  | "accepted"
  | "read"
  | "refused"
  | "unavailable";

export interface InboxRow {
  id: string;
  senderEmail: string;
  createdAt: number;
  sizeChars: number;
  tag: InboxTag;
}

export interface Inbox {
  pending: InboxRow[];
  done: InboxRow[];
  // Full counts, whatever the number of rows listed.
  pendingCount: number;
  doneCount: number;
}

interface InboxDbRow {
  id: string;
  sender_email: string;
  created_at: number;
  size_chars: number;
  tag: InboxTag;
  total: number;
}

// « À décider » is a delivered message that is still valid; everything else is « Déjà traités »
// (an accepted message and a read one share that section, each with its own tag),
// and a message that can no longer be shown (past its validity, recalled, expired, purged) is
// « Indisponible » whatever its state. The payload column is only tested for presence.
//
// Exported once (plan 04.1-01) because the reminder in Claude counts exactly this set: « en attente
// de décision » is the « À décider » section of /messages, never a second definition. Placeholders:
// ?1 recipient, ?2 now (epoch ms), table alias m.
export const AWAITING_DECISION = `m.state = 'delivered' AND m.expires_at > ?2 AND m.ciphertext IS NOT NULL`;

async function inboxSection(
  db: D1Database,
  recipientId: string,
  now: number,
  pending: boolean,
): Promise<{ rows: InboxRow[]; total: number }> {
  const result = await db
    .prepare(
      `SELECT m."id", u."email" AS sender_email, m.created_at, m.size_chars,
              CASE WHEN m.expires_at <= ?2 OR m.ciphertext IS NULL
                        OR m.state IN ('recalled', 'expired') THEN 'unavailable'
                   WHEN m.state = 'delivered' THEN 'decide'
                   WHEN m.state = 'accepted' THEN 'accepted'
                   WHEN m.state = 'read' THEN 'read'
                   ELSE 'refused' END AS tag,
              COUNT(*) OVER () AS total
         FROM message m JOIN "user" u ON u."id" = m.sender_id
        WHERE m.recipient_id = ?1 AND ${pending ? "" : "NOT "}(${AWAITING_DECISION})
        ORDER BY m.created_at DESC, m."id" DESC
        LIMIT ?3`,
    )
    .bind(recipientId, now, INBOX_PAGE_SIZE)
    .all<InboxDbRow>();
  const rows = result.results.map((row) => ({
    id: row.id,
    senderEmail: row.sender_email,
    createdAt: row.created_at,
    sizeChars: row.size_chars,
    tag: row.tag,
  }));
  return { rows, total: result.results[0]?.total ?? 0 };
}

export async function listInbox(
  db: D1Database,
  recipientId: string,
  now: number,
): Promise<Inbox> {
  const [pending, done] = await Promise.all([
    inboxSection(db, recipientId, now, true),
    inboxSection(db, recipientId, now, false),
  ]);
  return {
    pending: pending.rows,
    done: done.rows,
    pendingCount: pending.total,
    doneCount: done.total,
  };
}

// Whether the user has at least one active contact (the empty inbox says how to start only when
// there is none).
export async function countActiveContacts(
  db: D1Database,
  userId: string,
): Promise<number> {
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM contact WHERE owner_id = ?1 AND status = 'active'",
    )
    .bind(userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
