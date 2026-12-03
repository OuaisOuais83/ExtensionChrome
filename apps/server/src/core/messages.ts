// What the recipient of a message may see and do (UI-SPEC P14 to P16; plan 03-08). Every query
// carries the signed-in user as recipient: the sender, a stranger and an unknown id match no row,
// so the pages built on it are no oracle (D12). The decision is one conditional UPDATE. The
// encrypted payload is opened only by readAccepted, and only for the page that proves its hash.
import {
  BRIEF_ACTIONS_CANON_VERSION,
  briefDigest,
  CANON_VERSION,
  canonicalContent,
  isTemplateId,
  type MessageContent,
  REPLY_CANON_VERSION,
  SKILL_CANON_VERSION,
  type TemplateId,
} from "@relay/shared";
import { z } from "zod";
import { type Keyring, type KeyWrap, open } from "../vault/vault.ts";
import { effectiveState, MESSAGE_ID_PATTERN } from "./message-state.ts";
import { eraseEarlierVersionsStatements } from "./version.ts";
import {
  latestOpenClause,
  newerVersionSelect,
  previousVersionSelect,
} from "./version-clause.ts";

export const INBOX_PAGE_SIZE = 50;

export interface MessageMeta {
  id: string;
  // delivered, accepted (a read message is still accepted; its readAt tells them apart), refused,
  // or, since plan 05-03, recalled and expired (the pages that tell the recipient what happened).
  state: "delivered" | "accepted" | "refused" | "recalled" | "expired";
  senderEmail: string;
  senderName: string;
  // When the recipient's contact row for the sender was written; null if it no longer exists.
  contactSince: number | null;
  // The recipient still has an ACTIVE contact row for the sender (removed or blocked is not).
  senderActive: boolean;
  // When the sender recalled the message; null unless it was recalled.
  recalledAt: number | null;
  // When the message stopped being readable: expires_at (the end of its validity, or the time a
  // contact ended before the recipient decided); null unless it is expired.
  expiredAt: number | null;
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
  // The message this one answers and the root of its thread (plan 08-02); null for a brief.
  replyToId: string | null;
  threadId: string | null;
  // The creation time of the message this one answers, only when the recipient sent it to this
  // sender (both people in the join); null for a brief and for an original that is gone.
  parentCreatedAt: number | null;
  // The message is a skill (canon_v 3, plan 09-06): its pages are the skill pages, and only an
  // install on the web accepts it. false for a brief and a reply.
  isSkill: boolean;
  // The options of a brief (plan 10-03): sent to be read once, the template it follows (null for
  // none), and how many actions it carries (0 for a brief without actions, a reply and a skill).
  readOnce: boolean;
  template: TemplateId | null;
  actionCount: number;
  // A version of a brief (plan 10-07): its number (2 and up, null for a root brief and everything
  // else), and the creation time of the earlier version it replaces (null when none is left that
  // the recipient could have decided about).
  versionNo: number | null;
  previousCreatedAt: number | null;
  // The number of that earlier version (1 for a root brief), null when none is known.
  previousVersionNo: number | null;
  // When the text of this message was erased because a newer version was accepted; null otherwise.
  supersededAt: number | null;
  // The version that replaces this one: the open newer version while this one still has its text,
  // the accepted one once it was erased; both null for a message nothing replaces.
  newerVersionId: string | null;
  newerVersionNo: number | null;
}

// `unavailable` is now only the open message that lost its bytes with no closed state (should not
// happen); a refused message is `refused` whatever its ciphertext (P15-C), a recalled one
// `recalled`, a closed or past-validity one `expired` (UI-SPEC D49).
// `superseded` (plan 10-07): an earlier version whose text was erased when a newer one was accepted;
// the page says so and links to the version that replaced it.
// `consumed` (plan 10-05): a read-once brief whose single read happened. Its text is gone by design,
// it is still the recipient's message (the page says when it was read, a reply to it is allowed).
export type RecipientView =
  | { kind: "not_found" }
  | { kind: "unavailable" }
  | {
      kind:
        | "delivered"
        | "accepted"
        | "refused"
        | "recalled"
        | "expired"
        | "consumed"
        | "superseded";
      meta: MessageMeta;
    };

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
  recalled_at: number | null;
  sender_email: string;
  sender_name: string;
  contact_since: number | null;
  contact_status: string | null;
  reply_to_id: string | null;
  thread_id: string | null;
  parent_created_at: number | null;
  canon_v: number;
  read_once: number;
  template: string | null;
  action_count: number;
  version_no: number | null;
  superseded_at: number | null;
  newer_id: string | null;
  newer_no: number | null;
  prev_created_at: number | null;
  prev_no: number | null;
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
              m.refused_at, m.read_at, m.recalled_at, u."email" AS sender_email,
              u."name" AS sender_name, c.created_at AS contact_since, c.status AS contact_status,
              m.reply_to_id, m.thread_id, p.created_at AS parent_created_at, m.canon_v,
              m.read_once, m.template, m.action_count, m.version_no, m.superseded_at,
              nv."id" AS newer_id, nv.version_no AS newer_no, pv.created_at AS prev_created_at,
              CASE WHEN pv."id" IS NULL THEN NULL ELSE coalesce(pv.version_no, 1) END AS prev_no
         FROM message m
         JOIN "user" u ON u."id" = m.sender_id
         LEFT JOIN contact c ON c.owner_id = m.recipient_id AND c.contact_user_id = m.sender_id
         LEFT JOIN message p ON p."id" = m.reply_to_id
                            AND p.sender_id = m.recipient_id AND p.recipient_id = m.sender_id
         LEFT JOIN message nv ON nv."id" = ${newerVersionSelect("m", "?3")}
         LEFT JOIN message pv ON pv."id" = ${previousVersionSelect("m", true)}
        WHERE m."id" = ?1 AND m.recipient_id = ?2`,
    )
    .bind(id, recipientId, now)
    .first<ViewRow>();
  if (!row) {
    return { kind: "not_found" };
  }
  // One read-time rule (UI-SPEC « Read-time expiry rule »): a refused or recalled message keeps its
  // own word, an open one whose validity is over is expired, whatever the stored state says.
  const effective = effectiveState(row, now);
  const consumed =
    row.read_once === 1 &&
    row.has_content === 0 &&
    row.read_at !== null &&
    (effective === "accepted" || effective === "read");
  // An earlier version whose text an acceptance erased (plan 10-07, D156): its own view, never
  // « unavailable ».
  const superseded =
    row.superseded_at !== null &&
    row.has_content === 0 &&
    (effective === "delivered" ||
      effective === "accepted" ||
      effective === "read");
  if (
    row.has_content === 0 &&
    !consumed &&
    !superseded &&
    (effective === "delivered" ||
      effective === "accepted" ||
      effective === "read")
  ) {
    return { kind: "unavailable" };
  }
  const state =
    effective === "read"
      ? "accepted"
      : (effective as
          | "delivered"
          | "accepted"
          | "refused"
          | "recalled"
          | "expired");
  return {
    kind: consumed ? "consumed" : superseded ? "superseded" : state,
    meta: {
      id: row.id,
      state,
      senderEmail: row.sender_email,
      senderName: row.sender_name,
      contactSince: row.contact_since,
      senderActive: row.contact_status === "active",
      recalledAt: state === "recalled" ? row.recalled_at : null,
      expiredAt: state === "expired" ? row.expires_at : null,
      createdAt: row.created_at,
      acceptedAt: row.accepted_at,
      refusedAt: row.refused_at,
      readAt: row.read_at,
      expiresAt: row.expires_at,
      sizeChars: row.size_chars,
      sizeBytes: row.size_bytes,
      contentSha256: row.content_sha256,
      replyToId: row.reply_to_id,
      threadId: row.thread_id,
      parentCreatedAt: row.parent_created_at,
      isSkill: row.canon_v === SKILL_CANON_VERSION,
      readOnce: row.read_once === 1,
      template: isTemplateId(row.template) ? row.template : null,
      actionCount: row.action_count,
      versionNo: row.version_no,
      previousCreatedAt: row.prev_created_at,
      previousVersionNo: row.prev_no,
      supersededAt: row.superseded_at,
      newerVersionId: row.newer_id,
      newerVersionNo: row.newer_no,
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
  let changes: number;
  if (decision === "accepted") {
    // canon_v <> 3 (decision S10, T-09-14): a skill is never accepted by this generic statement.
    // Only the install of the web (a later plan) accepts a skill, in the same batch that records the
    // install, so no path makes a skill readable without the bookkeeping that drives the hold of E10.
    //
    // The latest open version rule (plan 10-07, G10): an earlier version of a chain cannot be
    // accepted while a newer one is open. The two statements after it erase the text of every
    // earlier version, and only when THIS statement accepted the row (G12, F3): one batch, so no
    // reader ever sees an accepted version next to the readable text it replaces. For a message that
    // is no part of a chain they match nothing.
    const batch = await db.batch([
      db
        .prepare(
          `UPDATE message SET state = 'accepted', accepted_at = ?1, accepted_via = 'web'
            WHERE id = ?2 AND recipient_id = ?3 AND state = 'delivered' AND expires_at > ?1
              AND ciphertext IS NOT NULL AND canon_v <> 3
              AND ${latestOpenClause("message", "?1")}`,
        )
        .bind(now, id, recipientId),
      ...eraseEarlierVersionsStatements(db, id, recipientId, now),
    ]);
    changes = batch[0]?.meta.changes ?? 0;
  } else {
    const result = await db
      .prepare(
        `UPDATE message SET state = 'refused', refused_at = ?1
          WHERE id = ?2 AND recipient_id = ?3 AND state = 'delivered' AND expires_at > ?1
            AND ciphertext IS NOT NULL`,
      )
      .bind(now, id, recipientId)
      .run();
    changes = result.meta.changes ?? 0;
  }
  if (changes > 0) {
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
//
// An earlier version of a chain is never handed over while a newer one is open (plan 10-07, G10,
// T-10-30): latestOpenClause is in the WHERE of the gate itself, so no reader can forget it.
//
// A read-once brief (plan 10-05, T-10-23) is never handed over here: read_once = 0 is in the WHERE,
// so the only path to its text is consumeReadOnce, which erases it in the same batch.
//
// A skill (canon_v 3, plan 09-06, decision B3) is handed over only while the caller holds an ACTIVE
// install of exactly this message (not marked removed, not replaced): an accepted skill without an
// install, or whose install was closed, is never transmitted, whatever its state says.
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
          AND expires_at > ?1 AND ciphertext IS NOT NULL AND read_once = 0
          AND ${latestOpenClause("message", "?1")}
          AND (canon_v <> 3 OR EXISTS (
                SELECT 1 FROM skill_install i
                 WHERE i.message_id = message."id" AND i.user_id = ?3
                   AND i.removed_at IS NULL AND i.replaced_at IS NULL))`,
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

// A brief with actions (canon_v 4, plan 10-03): the six fields and 1 to 10 actions.
const SealedBriefActionsSchema = z.strictObject({
  v: z.literal(BRIEF_ACTIONS_CANON_VERSION),
  title: z.string(),
  objective: z.string(),
  context: z.string(),
  decisions: z.string(),
  constraints: z.string(),
  openQuestions: z.string(),
  actions: z.array(z.string()).min(1).max(10),
});

function toBytes(value: unknown): Uint8Array {
  return new Uint8Array(value as ArrayBuffer | number[]);
}

// The sealed payload of a reply: the same object the send core seals.
const SealedReplySchema = z.strictObject({
  v: z.literal(REPLY_CANON_VERSION),
  replyTo: z.string().regex(MESSAGE_ID_PATTERN),
  text: z.string(),
});

// The sealed payload of a skill: the same object the send core seals (plan 09-03).
const SealedSkillSchema = z.strictObject({
  v: z.literal(SKILL_CANON_VERSION),
  text: z.string(),
});

export type OpenedMessage =
  | {
      ok: true;
      content: MessageContent;
      canonical: string;
      recomputedSha256: string;
      sizeBytes: number;
    }
  | { ok: false };

// Opens the sealed content (a brief, a reply or a skill) and recomputes its SHA-256. The kind is
// decided from the stored (canon_v, reply link) pair BEFORE anything is parsed: 1 and no link is a
// brief, 2 and a link a reply, 3 and no link a skill, 4 and no link a brief with actions (plan
// 10-03), anything else fails closed. A reply is read
// only when its sealed replyTo is the stored reply_to_id. The caller compares the digest with the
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
        "SELECT ciphertext, reply_to_id, canon_v FROM message WHERE id = ?1 AND ciphertext IS NOT NULL",
      )
      .bind(id)
      .first<{
        ciphertext: unknown;
        reply_to_id: string | null;
        canon_v: number;
      }>();
    if (!stored) {
      return { ok: false };
    }
    // The stored version and the link must agree before anything is opened (T-09-13).
    const hasLink = stored.reply_to_id !== null;
    const kind =
      stored.canon_v === CANON_VERSION && !hasLink
        ? "brief"
        : stored.canon_v === REPLY_CANON_VERSION && hasLink
          ? "reply"
          : stored.canon_v === SKILL_CANON_VERSION && !hasLink
            ? "skill"
            : stored.canon_v === BRIEF_ACTIONS_CANON_VERSION && !hasLink
              ? "brief_actions"
              : null;
    if (kind === null) {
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
    const parsed: unknown = JSON.parse(clear);
    let content: MessageContent;
    if (kind === "brief") {
      const { v: _version, ...brief } = SealedBriefSchema.parse(parsed);
      content = { kind: "brief", brief };
    } else if (kind === "brief_actions") {
      const {
        v: _version,
        actions,
        ...brief
      } = SealedBriefActionsSchema.parse(parsed);
      content = { kind: "brief", brief, actions };
    } else if (kind === "skill") {
      content = {
        kind: "skill",
        skill: { text: SealedSkillSchema.parse(parsed).text },
      };
    } else {
      const sealedReply = SealedReplySchema.parse(parsed);
      if (sealedReply.replyTo !== stored.reply_to_id) {
        return { ok: false };
      }
      content = {
        kind: "reply",
        reply: { replyTo: sealedReply.replyTo, text: sealedReply.text },
      };
    }
    const canonical = canonicalContent(content);
    const digest = await briefDigest(canonical);
    return {
      ok: true,
      content,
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
  | "recalled"
  | "expired"
  // An earlier version of a brief (plan 10-07, D152): a newer one is open, or its text was erased by
  // the acceptance of a newer one.
  | "superseded"
  | "unavailable";

export interface InboxRow {
  id: string;
  senderEmail: string;
  createdAt: number;
  sizeChars: number;
  tag: InboxTag;
  // The date of the closure for « Rappelé le » and « Expiré le »; null for every other tag (and for
  // a recall written without its time).
  closedAt: number | null;
  // A reply (plan 08-04): the id of the message it answers, and that message's creation time when
  // the recipient sent it to this sender (null when it is gone); both null for a brief.
  replyToId: string | null;
  parentCreatedAt: number | null;
  // The message is a skill (plan 09-07, UI-SPEC D134): optional like the reply fields, a brief row is
  // the row of phase 8.
  isSkill?: boolean;
  // The brief is read once (plan 10-05): optional like isSkill, a plain row is the row of phase 9.
  readOnce?: boolean;
  // The version number of a version of a brief (2 and up), plan 10-07: optional too.
  versionNo?: number;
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
  closed_at: number | null;
  reply_to_id: string | null;
  parent_created_at: number | null;
  canon_v: number;
  read_once: number;
  version_no: number | null;
  total: number;
}

// « À décider » is a delivered message that is still valid; everything else is « Déjà traités »
// (an accepted message and a read one share that section, each with its own tag). A closed message
// carries its own word (plan 05-03, UI-SPEC D49): « Refusé » whatever its bytes, « Rappelé », and
// « Expiré » (stored, or an open message past its validity, as effectiveState says); only an open
// message that lost its bytes with no closed state keeps « Indisponible ». The payload column is only
// tested for presence.
//
// Exported once (plan 04.1-01) because the reminder in Claude counts exactly this set: « en attente
// de décision » is the « À décider » section of /messages, never a second definition. Placeholders:
// ?1 recipient, ?2 now (epoch ms), table alias m.
//
// A delivered earlier version is no longer awaiting a decision while a newer version of its chain is
// open (plan 10-07, G10): the count and the section carry latestOpenClause, so only the latest
// version is asked for.
export const AWAITING_DECISION = `m.state = 'delivered' AND m.expires_at > ?2 AND m.ciphertext IS NOT NULL
  AND ${latestOpenClause("m", "?2")}`;

async function inboxSection(
  db: D1Database,
  recipientId: string,
  now: number,
  pending: boolean,
): Promise<{ rows: InboxRow[]; total: number }> {
  const result = await db
    .prepare(
      `SELECT m."id", u."email" AS sender_email, m.created_at, m.size_chars,
              CASE WHEN m.state = 'refused' THEN 'refused'
                   WHEN m.state = 'recalled' THEN 'recalled'
                   WHEN m.state = 'expired' OR m.expires_at <= ?2 THEN 'expired'
                   WHEN m.superseded_at IS NOT NULL THEN 'superseded'
                   WHEN NOT (${latestOpenClause("m", "?2")}) THEN 'superseded'
                   WHEN m.ciphertext IS NULL
                        AND NOT (m.read_once = 1 AND m.read_at IS NOT NULL) THEN 'unavailable'
                   WHEN m.state = 'delivered' THEN 'decide'
                   WHEN m.state = 'accepted' THEN 'accepted'
                   ELSE 'read' END AS tag,
              CASE WHEN m.state = 'recalled' THEN m.recalled_at
                   WHEN m.state = 'refused' THEN NULL
                   WHEN m.state = 'expired' OR m.expires_at <= ?2 THEN m.expires_at
                   ELSE NULL END AS closed_at,
              m.reply_to_id, p.created_at AS parent_created_at, m.canon_v, m.read_once,
              m.version_no, COUNT(*) OVER () AS total
         FROM message m JOIN "user" u ON u."id" = m.sender_id
         LEFT JOIN message p ON p."id" = m.reply_to_id
                            AND p.sender_id = m.recipient_id AND p.recipient_id = m.sender_id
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
    closedAt: row.closed_at,
    replyToId: row.reply_to_id,
    parentCreatedAt: row.parent_created_at,
    isSkill: row.canon_v === SKILL_CANON_VERSION,
    ...(row.read_once === 1 ? { readOnce: true } : {}),
    ...(row.version_no === null ? {} : { versionNo: row.version_no }),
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
