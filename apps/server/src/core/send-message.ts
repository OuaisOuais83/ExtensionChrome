// The send use case (plan 03-01). The MCP tool is a thin adapter over sendMessage(): everything
// that matters (who may receive, what is stored, what the receipt says) is decided here.
//
// Phase 4 splits it in two without changing what it does: prepareSend resolves, validates and
// derives (it writes nothing), commitSend seals and writes in one atomic D1 batch. sendMessage
// is prepareSend then commitSend; the confirmation page of a held send calls the two itself.
//
// Options (plan 10-03, decisions G1, G19): a brief may be read once, follow a template and carry
// actions. Read once and the template are closed metadata (columns, set from validated input); the
// actions are content, sealed with the brief (canon_v 4). A brief with every option at its default
// derives the phase-3 id byte for byte.
//
// One send is: resolve the recipient among the sender's active contacts (exactly one match, else
// nothing is sent), canonicalise the
// brief, derive a deterministic message id, seal the brief with a fresh key, and write the
// message and its wrapped key in one atomic D1 batch. Nothing readable is ever stored.
import {
  type ActionRule,
  type Brief,
  type BriefDigest,
  type BriefRefusal,
  briefDigest,
  canonicalContent,
  canonVersionOf,
  checkTemplate,
  type MessageContent,
  sealedPayloadOf,
  type TemplateField,
  type TemplateId,
  validateActions,
  validateBrief,
} from "@relay/shared";
import { type Keyring, seal } from "../vault/vault.ts";
import { countSends } from "./credits.ts";
import {
  type NotificationRef,
  notificationId,
  notificationStatement,
  readNotification,
} from "./notify.ts";
import { LIMITS } from "./policy/limits.ts";
import { readOnceFitsOnePage } from "./read-once.ts";
import { type ContactCandidate, resolveContacts } from "./resolve-contact.ts";
import { latestOpenClause } from "./version.ts";

// A1: a message is readable for 30 days from the send. Read-side enforcement is in the pages;
// the purge itself arrives in phase 5.
export const MESSAGE_TTL_MS = 30 * 24 * 3600 * 1000;

const DAY_MS = 24 * 3600 * 1000;

const encoder = new TextEncoder();

export interface SendDeps {
  db: D1Database;
  ring: Keyring;
  senderId: string;
  now?: () => number;
}

// The options of a brief (G1): read once and the template id. The actions are content and travel
// beside the brief.
export interface BriefOptions {
  readOnce: boolean;
  template: TemplateId | null;
}

export const DEFAULT_BRIEF_OPTIONS: BriefOptions = {
  readOnce: false,
  template: null,
};

// What an option refusal names: the rule and, for fixed server text, the field and heading of the
// template or the item number of an action. Never a submitted value (threat T-10-02).
export type OptionRefusal =
  | { rule: "template"; field: TemplateField | "template"; heading: string }
  | { rule: "actions"; actionRule: ActionRule; item?: number }
  | { rule: "read_once_actions" }
  // A read-once brief must reach Claude in ONE answer (plan 10-05, B6): its sanitised text, with the
  // frame around it, is above the caps of an answer.
  | { rule: "read_once_size" };

export interface SendInput {
  to: string;
  brief: Brief;
  actions?: readonly string[];
  options?: BriefOptions;
  idempotencyKey?: string;
}

export interface Receipt {
  messageId: string;
  // The name is present only when it passed safeLabel.
  recipient: { contactId: string; email: string; name?: string };
  sizeChars: number;
  sizeBytes: number;
  sha256: string;
  sentAt: string;
  // The sender's running count of sends (credit ledger), this one included.
  sendsTotal: number;
}

export type SendResult =
  | {
      ok: true;
      status: "sent" | "duplicate";
      receipt: Receipt;
      // The arrival e-mail's outbox row, read back after the batch (null when none exists).
      notification: NotificationRef | null;
    }
  | PrepareRefusal
  // A held send (phase 4) whose pending request is no longer open: nothing was written.
  | { ok: false; reason: "held_send_closed" }
  // A reply whose parent is no longer an open message from the recipient to the replier (plan
  // 08-02): recalled, refused, expired, purged, or the pair ended. Nothing was written.
  | { ok: false; reason: "reply_unavailable" }
  // A new version whose previous version is no longer the sender's open latest version of its chain
  // (plan 10-06): recalled, refused, expired, purged, replaced by a newer version, or the pair
  // ended. Nothing was written.
  | { ok: false; reason: "version_unavailable" }
  // Too many messages of this sender already wait for this recipient to accept them (04-08):
  // the insert was refused inside the batch, nothing was written, a held request stays open.
  | { ok: false; reason: "waiting_cap" };

// What prepareSend can refuse, all before any write.
export type PrepareRefusal =
  | { ok: false; reason: "unknown_recipient" | "conflict" | "too_many" }
  // Several contacts match: nothing was written, the caller lists the candidates (at most 5).
  | { ok: false; reason: "ambiguous"; candidates: ContactCandidate[] }
  | { ok: false; reason: "invalid"; refusal: BriefRefusal }
  // An option of the brief is refused (plan 10-03): a template whose headings are missing, an
  // invalid action list, read once with actions. Nothing was written.
  | { ok: false; reason: "invalid_option"; refusal: OptionRefusal };

// Everything a send decides before it writes (phase 4 split): the resolved recipient, the
// validated content (a brief, or since phase 8 a reply), its canonical text and digest, the
// deterministic id and the effective key. `replyTo` is the parent link of a reply (its id and the
// id of the root of the thread), null for a brief.
// `existing` is the stored receipt when this very send was already made: nothing is left to
// write, and a replay consumes nothing.
export interface PreparedSend {
  senderId: string;
  recipient: ContactCandidate;
  content: MessageContent;
  replyTo: ReplyLink | null;
  canonical: string;
  digest: BriefDigest;
  messageId: string;
  idemKey: string;
  // The options of a brief (the defaults for a reply or a skill).
  options: BriefOptions;
  // The version link of a new version of a brief the sender already sent (plan 10-06), null for
  // every other send.
  version: VersionLink | null;
  existing: Receipt | null;
}

export interface ReplyLink {
  parentId: string;
  threadId: string;
}

// What a new version of a brief points to (decisions G8, G9): the version it replaces, the root of
// the chain (the first brief), its number (2 and up) and the thread it joins. The link is server
// metadata like thread_id: it is not part of the canonical text. `previousCreatedAt` is for the
// pages and the answers only (the day the replaced version was sent).
export interface VersionLink {
  previousId: string;
  rootId: string;
  versionNo: number;
  threadId: string;
  previousCreatedAt: number;
}

// A send asked while the user is tainted is held (core/policy/egress.ts) and leaves only when
// the human confirms it: the message insert and the pending update are one D1 transaction.
export interface CommitOptions {
  heldSend?: { pendingId: string };
  // The id of the list send this message is one member's share of (plan 10-09): 32 lowercase hex,
  // written to message.list_send_id. Absent for every other send.
  listSendId?: string;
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
  state: string;
  content_sha256: string;
  size_chars: number;
  size_bytes: number;
  created_at: number;
  read_once: number;
  template: string | null;
  version_of: string | null;
}

const CONFLICT = { ok: false, reason: "conflict" } as const;

// The condition that keeps a sender from piling messages on one recipient (owner decision O2):
// fewer than `cap` of its messages to this recipient wait for acceptance. Inside the message
// insert, so a refused insert leaves no wrap, ledger row or notification (they all depend on the
// row). ?2 sender, ?3 recipient, ?10 now; `cap` is the placeholder that carries the limit.
function waitingBelowCap(cap: string): string {
  return `(SELECT COUNT(*) FROM message
            WHERE sender_id = ?2 AND recipient_id = ?3
              AND state = 'delivered' AND expires_at > ?10) < ${cap}`;
}

function countWaiting(
  db: D1Database,
  senderId: string,
  recipientId: string,
  now: number,
): Promise<number> {
  return db
    .prepare(
      `SELECT COUNT(*) AS n FROM message
        WHERE sender_id = ?1 AND recipient_id = ?2 AND state = 'delivered' AND expires_at > ?3`,
    )
    .bind(senderId, recipientId, now)
    .first<{ n: number }>()
    .then((row) => row?.n ?? 0);
}

const STORED_COLUMNS =
  "id, recipient_id, state, content_sha256, size_chars, size_bytes, created_at, read_once, template, version_of";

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

// The closed messages of one send within one UTC day: the same sender, recipient and canonical
// content, recalled or expired (UI-SPEC D42, owner O1, decision P1). It is the generation of the
// send. Served by message_generation_idx; nothing here reads a message's content.
//
// Plan 10-03: the options are part of the send (a read-once brief is another message than the same
// text sent plainly), so only the closed messages with the same options are counted. With the
// default options the count is the one of phase 3 (the columns default to 0 and NULL).
export async function closedGeneration(
  db: D1Database,
  senderId: string,
  recipientUserId: string,
  sha256Hex: string,
  now: number,
  options: BriefOptions = DEFAULT_BRIEF_OPTIONS,
): Promise<number> {
  const dayStart = now - (now % DAY_MS);
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM message
        WHERE sender_id = ?1 AND recipient_id = ?2 AND content_sha256 = ?3
          AND created_at >= ?4 AND created_at < ?5
          AND state IN ('recalled', 'expired')
          AND read_once = ?6 AND template IS ?7`,
    )
    .bind(
      senderId,
      recipientUserId,
      sha256Hex,
      dayStart,
      dayStart + DAY_MS,
      options.readOnce ? 1 : 0,
      options.template,
    )
    .first<{ n: number }>();
  return row?.n ?? 0;
}

// A stored message that no longer answers for its send: a repeat of the send is a new message.
function isClosed(row: StoredMessage): boolean {
  return row.state === "recalled" || row.state === "expired";
}

// The same send: the same person, the same canonical content, the same options and the same chain
// of versions. A key reused for another brief, for the same brief to someone else, with other
// options or as a version of a brief (or the reverse) is not the same send (threat T-10-12: a
// read-once send is never answered as the plain one; plan 10-06, W2: a version is never answered as
// the plain brief of the same text).
function sameSend(
  row: StoredMessage,
  target: {
    recipient: ContactCandidate;
    digest: { sha256: string };
    options: BriefOptions;
    versionRoot: string | null;
  },
): boolean {
  return (
    row.content_sha256 === target.digest.sha256 &&
    row.recipient_id === target.recipient.userId &&
    (row.read_once === 1) === target.options.readOnce &&
    (row.template ?? null) === target.options.template &&
    (row.version_of ?? null) === target.versionRoot
  );
}

async function storedReceipt(
  db: D1Database,
  senderId: string,
  recipient: ContactCandidate,
  row: StoredMessage,
): Promise<Receipt> {
  return {
    messageId: row.id,
    recipient: {
      contactId: recipient.contactId,
      email: recipient.email,
      ...(recipient.name === undefined ? {} : { name: recipient.name }),
    },
    sizeChars: row.size_chars,
    sizeBytes: row.size_bytes,
    sha256: row.content_sha256,
    sentAt: new Date(row.created_at).toISOString(),
    sendsTotal: await countSends(db, senderId),
  };
}

// The facts that make a stored row the same send as this one.
function sameTarget(
  prepared: Pick<PreparedSend, "recipient" | "digest" | "options" | "version">,
): {
  recipient: ContactCandidate;
  digest: { sha256: string };
  options: BriefOptions;
  versionRoot: string | null;
} {
  return {
    recipient: prepared.recipient,
    digest: prepared.digest,
    options: prepared.options,
    versionRoot: prepared.version?.rootId ?? null,
  };
}

// The content rules of a brief and its options, in the order of the phase-3 to phase-10 refusals
// (shared by prepareSend and prepareVersion, plan 10-06): the brief, then the actions, then read once
// against the actions and the size of one answer, then the template. Nothing is read or written.
export type CheckedBriefInput =
  | { ok: true; brief: Brief; actions: string[] }
  | { ok: false; reason: "invalid"; refusal: BriefRefusal }
  | { ok: false; reason: "invalid_option"; refusal: OptionRefusal };

export function checkBriefInput(
  rawBrief: Brief,
  rawActions: readonly string[] | undefined,
  options: BriefOptions,
): CheckedBriefInput {
  const validated = validateBrief(rawBrief);
  if (!validated.ok) {
    return { ok: false, reason: "invalid", refusal: validated.refusal };
  }
  const brief = validated.brief;
  let actions: string[] = [];
  if (rawActions !== undefined) {
    const checked = validateActions(rawActions);
    if (!checked.ok) {
      return {
        ok: false,
        reason: "invalid_option",
        refusal: {
          rule: "actions",
          actionRule: checked.refusal.rule,
          ...(checked.refusal.item === undefined
            ? {}
            : { item: checked.refusal.item }),
        },
      };
    }
    actions = checked.actions;
  }
  if (options.readOnce && actions.length > 0) {
    return {
      ok: false,
      reason: "invalid_option",
      refusal: { rule: "read_once_actions" },
    };
  }
  if (options.readOnce && !readOnceFitsOnePage(brief)) {
    return {
      ok: false,
      reason: "invalid_option",
      refusal: { rule: "read_once_size" },
    };
  }
  if (options.template !== null) {
    // checkTemplate refuses an identifier outside the three (a value from outside the types).
    const followed = checkTemplate(options.template, brief);
    if (!followed.ok) {
      return {
        ok: false,
        reason: "invalid_option",
        refusal: {
          rule: "template",
          field: followed.refusal.field,
          heading: followed.refusal.heading,
        },
      };
    }
  }
  return { ok: true, brief, actions };
}

export async function prepareSend(
  deps: SendDeps,
  input: SendInput,
): Promise<{ ok: true; prepared: PreparedSend } | PrepareRefusal> {
  // Defence in depth: the tool validates too, but any other caller gets the same rule. The
  // validated brief is the newline-normalised one, the one that is hashed and sealed.
  const options = input.options ?? DEFAULT_BRIEF_OPTIONS;
  const checked = checkBriefInput(input.brief, input.actions, options);
  if (!checked.ok) {
    return checked;
  }
  const { brief, actions } = checked;

  // Nothing is sent when there is the slightest doubt: zero matches, several matches or too
  // many to list all refuse, before any write.
  const found = await resolveContacts(deps.db, deps.senderId, input.to);
  if (found.moreMatches) {
    return { ok: false, reason: "too_many" };
  }
  const [recipient, ...others] = found.candidates;
  if (!recipient) {
    return { ok: false, reason: "unknown_recipient" };
  }
  if (others.length > 0) {
    return { ok: false, reason: "ambiguous", candidates: found.candidates };
  }

  return prepareResolved(
    deps,
    recipient,
    actions.length > 0
      ? { kind: "brief", brief, actions }
      : { kind: "brief", brief },
    input.idempotencyKey,
    null,
    { options },
  );
}

// Everything after the recipient is known (phase 8 factoring of prepareSend, no change for a
// brief): canonical form and digest of the content, the deterministic id and the effective key.
// Validation of the content and the choice of the recipient stay with the callers. A reply derives
// its id from its own digest, which embeds the parent id: two parents never share an id.
export async function prepareResolved(
  deps: SendDeps,
  recipient: ContactCandidate,
  content: MessageContent,
  idempotencyKey: string | undefined,
  replyTo: ReplyLink | null,
  extra: { options?: BriefOptions; version?: VersionLink } = {},
): Promise<{ ok: true; prepared: PreparedSend } | typeof CONFLICT> {
  const options = extra.options ?? DEFAULT_BRIEF_OPTIONS;
  const version = extra.version ?? null;
  const canonical = canonicalContent(content);
  const digest = await briefDigest(canonical);
  const now = deps.now?.() ?? Date.now();

  // A6: the same content to the same person on the same UTC day is the same message, whatever
  // key the model sends, so a regenerated key cannot create a second send.
  //
  // A recall or an expiry closes a message without freeing its id (the row is never deleted), so
  // a corrected brief sent again the same day needs another id: the generation. Generations
  // 0..g-1 of the day are closed, generation g is absent or open, hence concurrent resends all
  // derive the same id and the batch's INSERT OR IGNORE keeps one row. Generation 0 is the
  // phase-3 key byte for byte (decision P1); a refused or read message is not closed here, so a
  // repeat still answers with it.
  const day = new Date(now).toISOString().slice(0, 10);
  const generation = await closedGeneration(
    deps.db,
    deps.senderId,
    recipient.userId,
    digest.sha256,
    now,
    options,
  );
  // G19: the key material of a send with default options is the phase-3 one byte for byte; a
  // read-once or templated send adds the suffix, so the same text with other options is another
  // message. Actions are in the canonical text, hence in the digest already.
  const optionSuffix =
    options.readOnce || options.template !== null
      ? `|o:${options.readOnce ? 1 : 0}:${options.template ?? "-"}`
      : "";
  // Plan 10-06 (W2): a version adds the id of the version it replaces, so a revert to an earlier
  // text is a new version and never the « duplicate » of the earlier message.
  const versionSuffix = version === null ? "" : `|v:${version.previousId}`;
  const dayKey = `auto:${hex(await sha256(`${recipient.userId}|${digest.sha256}${optionSuffix}${versionSuffix}`))}:${day}`;
  const autoKey = generation === 0 ? dayKey : `${dayKey}:g${generation}`;
  const messageId = `msg_${base64Url(await sha256(`relay/msg/v1|${deps.senderId}|${autoKey}`)).slice(0, 22)}`;
  const idemKey = idempotencyKey ?? autoKey;

  const prepared: PreparedSend = {
    senderId: deps.senderId,
    recipient,
    content,
    replyTo,
    canonical,
    digest,
    messageId,
    idemKey,
    options,
    version,
    existing: null,
  };
  const target = sameTarget(prepared);

  // A key the caller already used: the same brief to the same person is the same send (nothing
  // is written); anything else under that key is a conflict. A key consumed by a recalled or
  // expired message of the same send leads to the new generation: the caller key stays with the
  // closed message and the new one is stored under the generation's auto key. Without a caller
  // key the effective key is derived from the content, so the stored row under the deterministic
  // id is what makes a repeat idempotent.
  if (idempotencyKey !== undefined) {
    const prior = await findByKey(deps.db, deps.senderId, idempotencyKey);
    if (prior) {
      if (!sameSend(prior, target)) {
        return CONFLICT;
      }
      if (!isClosed(prior)) {
        return {
          ok: true,
          prepared: {
            ...prepared,
            existing: await storedReceipt(
              deps.db,
              deps.senderId,
              recipient,
              prior,
            ),
          },
        };
      }
      prepared.idemKey = autoKey;
    }
  }
  const stored = await findById(deps.db, deps.senderId, messageId);
  if (stored) {
    return sameSend(stored, target)
      ? {
          ok: true,
          prepared: {
            ...prepared,
            existing: await storedReceipt(
              deps.db,
              deps.senderId,
              recipient,
              stored,
            ),
          },
        }
      : CONFLICT;
  }
  return { ok: true, prepared };
}

async function bothActive(
  db: D1Database,
  senderId: string,
  recipientId: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT count(*) AS n FROM contact
        WHERE status = 'active'
          AND ((owner_id = ?1 AND contact_user_id = ?2)
            OR (owner_id = ?2 AND contact_user_id = ?1))`,
    )
    .bind(senderId, recipientId)
    .first<{ n: number }>();
  return row?.n === 2;
}

// The condition of a reply's INSERT, asked again after a refused insert to tell it apart from the
// cap: the parent is an accepted or read message from the recipient to the replier, valid, with
// its ciphertext, or a read-once brief whose text was consumed (plan 10-05, W3: a reply needs only
// the parent's identity, and a consumed read-once brief is read, never recalled or expired).
async function parentStillOpen(
  db: D1Database,
  link: ReplyLink,
  prepared: PreparedSend,
  now: number,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS open FROM message
        WHERE id = ?1 AND recipient_id = ?2 AND sender_id = ?3
          AND state IN ('accepted', 'read') AND expires_at > ?4
          AND (ciphertext IS NOT NULL OR (read_once = 1 AND read_at IS NOT NULL))`,
    )
    .bind(link.parentId, prepared.senderId, prepared.recipient.userId, now)
    .first<{ open: number }>();
  return row !== null;
}

// The condition of a version's INSERT, asked again after a refused insert to tell it apart from the
// cap: the previous version is the sender's own open brief to this recipient, with its text, and
// the latest open version of its chain.
async function previousStillOpen(
  db: D1Database,
  link: VersionLink,
  prepared: PreparedSend,
  now: number,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS open FROM message p
        WHERE p.id = ?1 AND p.sender_id = ?2 AND p.recipient_id = ?3
          AND p.state IN ('delivered', 'accepted', 'read') AND p.expires_at > ?4
          AND p.ciphertext IS NOT NULL AND p.canon_v IN (1, 4)
          AND p.reply_to_id IS NULL AND p.read_once = 0
          AND ${latestOpenClause("p", "?4")}`,
    )
    .bind(link.previousId, prepared.senderId, prepared.recipient.userId, now)
    .first<{ open: number }>();
  return row !== null;
}

export async function commitSend(
  deps: SendDeps,
  prepared: PreparedSend,
  options: CommitOptions = {},
): Promise<SendResult> {
  const { senderId, recipient, digest, messageId, idemKey } = prepared;
  const heldSend = options.heldSend;
  const target = sameTarget(prepared);
  const now = deps.now?.() ?? Date.now();
  const receiptOf = async (row: StoredMessage): Promise<SendResult> => ({
    ok: true,
    status: "duplicate",
    receipt: await storedReceipt(deps.db, senderId, recipient, row),
    notification: await readNotification(deps.db, "message_received", row.id),
  });

  const sealed = await seal(
    deps.ring,
    messageId,
    sealedPayloadOf(prepared.content),
  );
  const wrap = sealed.wraps[0];
  if (!wrap) {
    throw new Error("vault_keyring_invalid");
  }
  const ciphertext = blob(sealed.ciphertext);

  // The message row. A held send inserts it only while its pending request is open, for the same
  // user, recipient and text: the confirmation and the insert cannot disagree (T-04-06, T-04-07).
  const messageColumns = `id, sender_id, recipient_id, idem_key, state, content_sha256, size_chars,
            size_bytes, canon_v, ciphertext, created_at, expires_at, reply_to_id, thread_id,
            read_once, template, action_count, list_send_id, version_of, version_no`;
  const canonV = canonVersionOf(prepared.content);
  // The option columns (G19, G20): read once and the template from the validated options, the
  // number of actions from the content, the list send from the caller.
  const readOnce = prepared.options.readOnce ? 1 : 0;
  const template = prepared.options.template;
  const actionCount =
    prepared.content.kind === "brief"
      ? (prepared.content.actions?.length ?? 0)
      : 0;
  const listSendId = options.listSendId ?? null;
  const replyTo = prepared.replyTo;
  const version = prepared.version;
  // A reply is inserted only while its parent is still an open message from the recipient to the
  // replier, inside the same statement: a recall that committed first leaves no reply (T-08-07).
  // ?P is the placeholder that carries the parent id (the reply_to_id column value itself).
  const parentOpen = (placeholder: string): string =>
    replyTo === null
      ? ""
      : `AND EXISTS (SELECT 1 FROM message
                      WHERE id = ${placeholder} AND recipient_id = ?2 AND sender_id = ?3
                        AND state IN ('accepted', 'read') AND expires_at > ?10
                        AND (ciphertext IS NOT NULL
                             OR (read_once = 1 AND read_at IS NOT NULL)))`;
  // A new version is inserted only while the version it replaces is still the sender's open latest
  // version of its chain, inside the same statement: a recall (or a newer version) that committed
  // first leaves nothing (plan 10-06, T-10-27). ?P carries the previous id; only a version binds it.
  const previousOpen = (placeholder: string): string =>
    version === null
      ? ""
      : `AND EXISTS (SELECT 1 FROM message p
                      WHERE p.id = ${placeholder} AND p.sender_id = ?2 AND p.recipient_id = ?3
                        AND p.state IN ('delivered', 'accepted', 'read') AND p.expires_at > ?10
                        AND p.ciphertext IS NOT NULL AND p.canon_v IN (1, 4)
                        AND p.reply_to_id IS NULL AND p.read_once = 0
                        AND ${latestOpenClause("p", "?10")})`;
  // Decision P6: both directed rows are active at the commit, in the same transaction as the
  // insert. A contact that ended between the resolution and here (a delete, a block, either side)
  // leaves no message: the batch writes nothing and the refusal below is the unknown-name one.
  const activePair = `EXISTS (SELECT 1 FROM contact
                       WHERE owner_id = ?2 AND contact_user_id = ?3 AND status = 'active')
              AND EXISTS (SELECT 1 FROM contact
                           WHERE owner_id = ?3 AND contact_user_id = ?2 AND status = 'active')`;
  const messageStatement = heldSend
    ? deps.db
        .prepare(
          `INSERT OR IGNORE INTO message (${messageColumns})
           SELECT ?1, ?2, ?3, ?4, 'delivered', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?14, ?15,
                  ?16, ?17, ?18, ?19, ?20, ?21
            WHERE EXISTS (SELECT 1 FROM pending_send
                           WHERE id = ?12 AND user_id = ?2 AND recipient_id = ?3
                             AND content_sha256 = ?5 AND status = 'pending'
                             AND read_once = ?16 AND template IS ?17
                             AND expires_at > ?10)
              AND ${activePair}
              AND ${waitingBelowCap("?13")}
              ${parentOpen("?14")}
              ${previousOpen("?22")}`,
        )
        .bind(
          messageId,
          senderId,
          recipient.userId,
          idemKey,
          digest.sha256,
          digest.sizeChars,
          digest.sizeBytes,
          canonV,
          ciphertext,
          now,
          now + MESSAGE_TTL_MS,
          heldSend.pendingId,
          LIMITS.waitingPerRecipient,
          replyTo?.parentId ?? null,
          replyTo?.threadId ?? version?.threadId ?? null,
          readOnce,
          template,
          actionCount,
          listSendId,
          version?.rootId ?? null,
          version?.versionNo ?? null,
          ...(version === null ? [] : [version.previousId]),
        )
    : deps.db
        .prepare(
          `INSERT OR IGNORE INTO message (${messageColumns})
           SELECT ?1, ?2, ?3, ?4, 'delivered', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?13, ?14,
                  ?15, ?16, ?17, ?18, ?19, ?20
            WHERE ${activePair}
              AND ${waitingBelowCap("?12")}
              ${parentOpen("?13")}
              ${previousOpen("?21")}`,
        )
        .bind(
          messageId,
          senderId,
          recipient.userId,
          idemKey,
          digest.sha256,
          digest.sizeChars,
          digest.sizeBytes,
          canonV,
          ciphertext,
          now,
          now + MESSAGE_TTL_MS,
          LIMITS.waitingPerRecipient,
          replyTo?.parentId ?? null,
          replyTo?.threadId ?? version?.threadId ?? null,
          readOnce,
          template,
          actionCount,
          listSendId,
          version?.rootId ?? null,
          version?.versionNo ?? null,
          ...(version === null ? [] : [version.previousId]),
        );

  // One transaction: the message, the wrap of its key and its ledger row land together or not at
  // all. Every statement is INSERT OR IGNORE keyed by the deterministic id, so a repeat adds
  // nothing, in particular no second ledger row (UNIQUE (kind, ref_id)).
  const statements = [
    messageStatement,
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
      .bind(senderId, messageId, now),
    // The arrival e-mail: an outbox row in the same transaction, throttled inside the statement.
    // The message id is the reference, so a repeat is ignored like the rows above.
    notificationStatement(deps.db, {
      id: await notificationId("message_received", messageId),
      kind: "message_received",
      refId: messageId,
      userId: recipient.userId,
      actorId: senderId,
      now,
    }),
  ];
  if (heldSend) {
    // Last: the request is confirmed only when its message exists (inserted just above, or
    // already stored by an identical earlier send), so a pending is never confirmed without one.
    statements.push(
      deps.db
        .prepare(
          `UPDATE pending_send
              SET status = 'confirmed', decided_at = ?1, message_id = ?2,
                  ciphertext = NULL, wrap = NULL, wrap_ref = NULL
            WHERE id = ?3 AND user_id = ?4 AND status = 'pending' AND expires_at > ?1
              AND EXISTS (SELECT 1 FROM message WHERE id = ?2 AND sender_id = ?4)`,
        )
        .bind(now, messageId, heldSend.pendingId, senderId),
    );
  }
  const results = await deps.db.batch(statements);
  const inserted = results[0];
  const created = inserted?.meta.changes === 1;

  if (heldSend && (results[results.length - 1]?.meta.changes ?? 0) === 0) {
    // The confirmation did not apply. When the request is no longer open the decision was
    // taken elsewhere (cancelled, expired, already confirmed): nothing was written for it, the
    // message insert having been conditioned on the same row inside the same transaction.
    const open = await deps.db
      .prepare(
        `SELECT 1 AS open FROM pending_send
          WHERE id = ?1 AND user_id = ?2 AND status = 'pending' AND expires_at > ?3`,
      )
      .bind(heldSend.pendingId, senderId, now)
      .first<{ open: number }>();
    if (!open) {
      return { ok: false, reason: "held_send_closed" };
    }
    // Still open: the message was refused by its own constraints; the re-read below decides.
  }

  // Re-read what is stored: it covers a concurrent call that won the UNIQUE (sender_id,
  // idem_key) with another id, and it gives a duplicate the first call's receipt values.
  const stored = await findById(deps.db, senderId, messageId);
  if (stored) {
    if (!sameSend(stored, target)) {
      return CONFLICT;
    }
    if (created) {
      return {
        ok: true,
        status: "sent",
        receipt: await storedReceipt(deps.db, senderId, recipient, stored),
        notification: await readNotification(
          deps.db,
          "message_received",
          stored.id,
        ),
      };
    }
    return receiptOf(stored);
  }
  const byKey = await findByKey(deps.db, senderId, idemKey);
  if (byKey) {
    return sameSend(byKey, target) ? receiptOf(byKey) : CONFLICT;
  }
  // Nothing stored and nobody holds the key: the insert was refused. A reply first: its parent is
  // no longer an open message from the recipient to the replier (plan 08-02); the answer says
  // nothing about why. Then the contact ended before the commit (decision P6); the answer is the unknown-name one, never the
  // cap's, so that a refusal reveals nothing about the relation.
  if (
    replyTo !== null &&
    !(await parentStillOpen(deps.db, replyTo, prepared, now))
  ) {
    return { ok: false, reason: "reply_unavailable" };
  }
  // A version next: its previous version is no longer the sender's open latest one (plan 10-06);
  // the answer says nothing about why, and comes before the contact re-check like the reply's.
  if (
    version !== null &&
    !(await previousStillOpen(deps.db, version, prepared, now))
  ) {
    return { ok: false, reason: "version_unavailable" };
  }
  if (!(await bothActive(deps.db, senderId, recipient.userId))) {
    return { ok: false, reason: "unknown_recipient" };
  }
  // Otherwise the waiting cap (nothing was written, a held request stays open) or a constraint.
  // Never report a send that did not happen.
  if (
    (await countWaiting(deps.db, senderId, recipient.userId, now)) >=
    LIMITS.waitingPerRecipient
  ) {
    return { ok: false, reason: "waiting_cap" };
  }
  throw new Error("send_not_stored");
}

export async function sendMessage(
  deps: SendDeps,
  input: SendInput,
): Promise<SendResult> {
  const result = await prepareSend(deps, input);
  if (!result.ok) {
    return result;
  }
  const { prepared } = result;
  if (prepared.existing) {
    return {
      ok: true,
      status: "duplicate",
      receipt: prepared.existing,
      notification: await readNotification(
        deps.db,
        "message_received",
        prepared.existing.messageId,
      ),
    };
  }
  return commitSend(deps, prepared);
}
