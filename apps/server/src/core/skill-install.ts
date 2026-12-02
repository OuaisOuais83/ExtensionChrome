// The install of a received skill (plan 09-06, SKILL-01, decisions S9, S10 and I3 of phase 9). The
// install is the only way a skill message is ever accepted: installSkill accepts the message and
// writes the install row, with a sealed copy of the exact text, in ONE batch, so no path makes a skill
// readable without the bookkeeping that drives the hold of E10. The copy is sealed under its own
// subject (skl_<install id>), like the held invitation brief keeps its own wrap, and outlives the
// 30-day message: the archive of a later download is built from it, re-hashed at every opening.
//
// Nothing here is reachable by Claude: the callers are web routes behind a session and a same-origin
// POST (E9). The recipient is in every WHERE: a stranger, the sender and an unknown id match no row.
import { briefDigest, validateSkill } from "@relay/shared";
import { type Keyring, type KeyWrap, open, seal } from "../vault/vault.ts";
import { getRecipientView, readAccepted } from "./messages.ts";

// sk_ and 22 base64url characters (16 random bytes), checked before any query.
export const INSTALL_ID_PATTERN = /^sk_[A-Za-z0-9_-]{22}$/;

// The Vault subject of an installed copy: bound into both the content and the wrap, so a copy cannot
// be moved to another install. The key rotation (rewrap) of a later plan uses the same function.
export function installSubject(installId: string): string {
  return `skl_${installId}`;
}

function newInstallId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return `sk_${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

// D1 binds an ArrayBuffer as a BLOB.
function blob(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

function toBytes(value: unknown): Uint8Array {
  return new Uint8Array(value as ArrayBuffer | number[]);
}

export type InstallResult =
  | { kind: "installed"; installId: string }
  // The message already carries a decision (another tab, a double submit, the loser of a race).
  | { kind: "already_decided" }
  // An unknown id, a stranger, the sender, a message that is not a skill, a recalled or expired one:
  // one answer for all of them, so the route is no oracle.
  | { kind: "not_found" }
  // The opened text no longer passes validateSkill (a message delivered under an older, weaker rule,
  // or a row written without the parser): nothing is installed, the message stays delivered and can
  // still be refused (security review, finding HIGH of 2026-12-02).
  | { kind: "invalid" }
  // The text could not be opened or did not match its hash, or the write failed: nothing changed.
  | { kind: "failed" };

// Accepts the skill message and installs it, in one batch. The text is opened and proven intact first
// (its recomputed SHA-256 must equal the receipt hash); then the install row is inserted only while
// the message is still a delivered, valid skill of this recipient with no install yet, and the
// message is accepted only when that very row exists. A loser of a concurrent submit matches neither
// statement (the winner's batch ran first) and is told « already decided », never a UNIQUE error.
export async function installSkill(
  db: D1Database,
  ring: Keyring,
  input: { messageId: string; recipientId: string; now: number },
): Promise<InstallResult> {
  const { messageId, recipientId, now } = input;
  const view = await getRecipientView(db, messageId, recipientId, now);
  if (view.kind === "not_found" || view.kind === "unavailable") {
    return { kind: "not_found" };
  }
  if (!view.meta.isSkill) {
    return { kind: "not_found" };
  }
  if (view.kind === "accepted" || view.kind === "refused") {
    return { kind: "already_decided" };
  }
  if (view.kind !== "delivered") {
    return { kind: "not_found" };
  }

  const opened = await readAccepted(db, ring, messageId);
  if (
    !opened.ok ||
    opened.content.kind !== "skill" ||
    opened.recomputedSha256 !== view.meta.contentSha256
  ) {
    return { kind: "failed" };
  }

  // Defence in depth: the opened canonical text must pass the shared rule of today, whatever rule it
  // was delivered under, and be its own canonical form. A text that fails is never installed.
  const checked = validateSkill(opened.canonical);
  if (!checked.ok || checked.skill.text !== opened.canonical) {
    return { kind: "invalid" };
  }

  // The previous version of this skill, by the same sender and with the same validated name (S14):
  // it is replaced in the very batch that installs this one.
  const previous = await findPreviousInstall(db, ring, {
    recipientId,
    messageId,
    name: checked.skill.name,
  });

  const installId = newInstallId();
  try {
    const sealed = await seal(
      ring,
      installSubject(installId),
      opened.canonical,
    );
    const wrap = sealed.wraps[0];
    if (!wrap) {
      return { kind: "failed" };
    }
    const results = await db.batch([
      db
        .prepare(
          `INSERT INTO skill_install
             (id, user_id, sender_id, message_id, content_sha256, size_bytes,
              ciphertext, wrap_ref, wrap, installed_at)
           SELECT ?1, m.recipient_id, m.sender_id, m."id", m.content_sha256, m.size_bytes,
                  ?2, ?3, ?4, ?5
             FROM message m
            WHERE m."id" = ?6 AND m.recipient_id = ?7 AND m.state = 'delivered'
              AND m.canon_v = 3 AND m.reply_to_id IS NULL AND m.expires_at > ?5
              AND m.ciphertext IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM skill_install i WHERE i.message_id = m."id")`,
        )
        .bind(
          installId,
          blob(sealed.ciphertext),
          wrap.keyRef,
          blob(wrap.wrapped),
          now,
          messageId,
          recipientId,
        ),
      db
        .prepare(
          `UPDATE message SET state = 'accepted', accepted_at = ?1, accepted_via = 'web'
            WHERE id = ?2 AND recipient_id = ?3 AND state = 'delivered' AND canon_v = 3
              AND expires_at > ?1 AND ciphertext IS NOT NULL
              AND EXISTS (SELECT 1 FROM skill_install i
                           WHERE i."id" = ?4 AND i.message_id = message."id"
                             AND i.user_id = ?3)`,
        )
        .bind(now, messageId, recipientId, installId),
      ...replacementStatements(db, {
        previous: previous?.install ?? null,
        recipientId,
        newInstallId: installId,
        now,
      }),
    ]);
    const inserted = results[0]?.meta.changes ?? 0;
    const accepted = results[1]?.meta.changes ?? 0;
    if (inserted === 1 && accepted === 1) {
      return { kind: "installed", installId };
    }
    if (inserted === 0 && accepted === 0) {
      return await classifyLoss(db, messageId, recipientId, now);
    }
    // Unreachable (the two statements share their conditions in one transaction); never trusted.
    return { kind: "failed" };
  } catch {
    // A write that threw changed nothing (the batch is one transaction). If the message was decided
    // meanwhile, say so; otherwise it failed.
    try {
      const lost = await classifyLoss(db, messageId, recipientId, now);
      return lost.kind === "not_found" ? { kind: "failed" } : lost;
    } catch {
      return { kind: "failed" };
    }
  }
}

// Nothing was written: why. A decision elsewhere is « already decided », a closed or foreign message
// is « not found ».
async function classifyLoss(
  db: D1Database,
  messageId: string,
  recipientId: string,
  now: number,
): Promise<InstallResult> {
  const view = await getRecipientView(db, messageId, recipientId, now);
  if (
    (view.kind === "accepted" || view.kind === "refused") &&
    view.meta.isSkill
  ) {
    return { kind: "already_decided" };
  }
  return { kind: "not_found" };
}

export interface InstallRow {
  id: string;
  userId: string;
  senderId: string | null;
  // The sender's verified address; null once their account is erased.
  senderEmail: string | null;
  messageId: string;
  contentSha256: string;
  sizeBytes: number;
  installedAt: number;
  removedAt: number | null;
  replacedAt: number | null;
  withdrawnAt: number | null;
  purgedAt: number | null;
  // The sealed installed copy; all three are null once it is purged.
  ciphertext: Uint8Array | null;
  wrapRef: string | null;
  wrap: Uint8Array | null;
}

interface InstallDbRow {
  id: string;
  user_id: string;
  sender_id: string | null;
  sender_email: string | null;
  message_id: string;
  content_sha256: string;
  size_bytes: number;
  installed_at: number;
  removed_at: number | null;
  replaced_at: number | null;
  withdrawn_at: number | null;
  purged_at: number | null;
  ciphertext: unknown;
  wrap_ref: string | null;
  wrap: unknown;
}

const INSTALL_COLUMNS = `i."id", i.user_id, i.sender_id, u."email" AS sender_email, i.message_id,
       i.content_sha256, i.size_bytes, i.installed_at, i.removed_at, i.replaced_at,
       i.withdrawn_at, i.purged_at, i.ciphertext, i.wrap_ref, i.wrap`;

function toInstallRow(row: InstallDbRow): InstallRow {
  return {
    id: row.id,
    userId: row.user_id,
    senderId: row.sender_id,
    senderEmail: row.sender_email,
    messageId: row.message_id,
    contentSha256: row.content_sha256,
    sizeBytes: row.size_bytes,
    installedAt: row.installed_at,
    removedAt: row.removed_at,
    replacedAt: row.replaced_at,
    withdrawnAt: row.withdrawn_at,
    purgedAt: row.purged_at,
    ciphertext: row.ciphertext == null ? null : toBytes(row.ciphertext),
    wrapRef: row.wrap_ref,
    wrap: row.wrap == null ? null : toBytes(row.wrap),
  };
}

// One install of this user, or null: an unknown id, a malformed one and another person's install are
// the same answer (the owner is in the WHERE).
export async function getInstall(
  db: D1Database,
  id: string,
  userId: string,
): Promise<InstallRow | null> {
  if (!INSTALL_ID_PATTERN.test(id)) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT ${INSTALL_COLUMNS}
         FROM skill_install i LEFT JOIN "user" u ON u."id" = i.sender_id
        WHERE i."id" = ?1 AND i.user_id = ?2`,
    )
    .bind(id, userId)
    .first<InstallDbRow>();
  return row ? toInstallRow(row) : null;
}

// The install a message produced, for the recipient only (the short page of an installed skill).
export async function getInstallByMessage(
  db: D1Database,
  messageId: string,
  userId: string,
): Promise<InstallRow | null> {
  const row = await db
    .prepare(
      `SELECT ${INSTALL_COLUMNS}
         FROM skill_install i LEFT JOIN "user" u ON u."id" = i.sender_id
        WHERE i.message_id = ?1 AND i.user_id = ?2`,
    )
    .bind(messageId, userId)
    .first<InstallDbRow>();
  return row ? toInstallRow(row) : null;
}

export type InstalledCopy = { ok: true; text: string } | { ok: false };

// Opens the sealed copy and proves it intact: the SHA-256 and the size of the opened text must equal
// the ones stored at the install. Any failure, a purged copy included, is { ok: false } and carries
// nothing: the callers show a page or an answer that says nothing of the content.
export async function openInstalledCopy(
  ring: Keyring,
  row: Pick<
    InstallRow,
    "id" | "contentSha256" | "sizeBytes" | "ciphertext" | "wrapRef" | "wrap"
  >,
): Promise<InstalledCopy> {
  if (row.ciphertext === null || row.wrapRef === null || row.wrap === null) {
    return { ok: false };
  }
  try {
    const wraps: KeyWrap[] = [
      { kind: "kms", keyRef: row.wrapRef, wrapped: row.wrap },
    ];
    const text = await open(
      ring,
      installSubject(row.id),
      row.ciphertext,
      wraps,
    );
    const digest = await briefDigest(text);
    if (
      digest.sha256 !== row.contentSha256 ||
      digest.sizeBytes !== row.sizeBytes
    ) {
      return { ok: false };
    }
    return { ok: true, text };
  } catch {
    return { ok: false };
  }
}

// The most recent installs are listed; a person rarely has more, and each one opens its copy for the name.
export const INSTALL_LIST_SIZE = 50;

export interface ListedInstall
  extends Omit<InstallRow, "ciphertext" | "wrapRef" | "wrap"> {
  // The name written in the installed copy (validated: a-z, digits, hyphens), opened and re-hashed
  // here; null when it cannot be shown. nameState says why: the copy is gone (marked removed,
  // replaced, account erased) or it could not be opened or proven intact.
  name: string | null;
  nameState: "ok" | "erased" | "unreadable";
}

export interface InstallListing {
  rows: ListedInstall[];
  // Every install of the person, listed or not.
  total: number;
  // Installs neither marked removed nor replaced: they hold the sends of the person (S11). A
  // withdrawal by the sender does not end one.
  activeCount: number;
}

// Every install of this user, active and past, newest first (plan 09-07, UI-SPEC D141). The owner is
// in both WHERE clauses: another person's installs never appear. The name comes from the sealed
// installed copy, opened with the keyring; without a keyring (null) no name is shown and none is
// invented. Nothing else of the copy leaves this function.
export async function listInstalls(
  db: D1Database,
  ring: Keyring | null,
  userId: string,
): Promise<InstallListing> {
  const [list, active] = await Promise.all([
    db
      .prepare(
        `SELECT ${INSTALL_COLUMNS}, COUNT(*) OVER () AS total
           FROM skill_install i LEFT JOIN "user" u ON u."id" = i.sender_id
          WHERE i.user_id = ?1
          ORDER BY i.installed_at DESC, i."id" DESC
          LIMIT ?2`,
      )
      .bind(userId, INSTALL_LIST_SIZE)
      .all<InstallDbRow & { total: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM skill_install
          WHERE user_id = ?1 AND removed_at IS NULL AND replaced_at IS NULL`,
      )
      .bind(userId)
      .first<{ n: number }>(),
  ]);
  const rows: ListedInstall[] = [];
  for (const raw of list.results) {
    const { ciphertext, wrapRef, wrap, ...install } = toInstallRow(raw);
    let name: string | null = null;
    let nameState: ListedInstall["nameState"] = "erased";
    if (ciphertext !== null) {
      nameState = "unreadable";
      const opened =
        ring === null
          ? null
          : await openInstalledCopy(ring, {
              id: install.id,
              contentSha256: install.contentSha256,
              sizeBytes: install.sizeBytes,
              ciphertext,
              wrapRef,
              wrap,
            });
      const checked = opened?.ok ? validateSkill(opened.text) : null;
      if (opened?.ok && checked?.ok && checked.skill.text === opened.text) {
        name = checked.skill.name;
        nameState = "ok";
      }
    }
    rows.push({ ...install, name, nameState });
  }
  return {
    rows,
    total: list.results[0]?.total ?? 0,
    activeCount: active?.n ?? 0,
  };
}

// The statements that destroy the original skill message when its install stops holding (plan 09-08,
// decision B3, retention truth): the sealed content of the message (ciphertext NULL, purged_at set)
// and its key wraps. They run in the SAME batch as the statement that closes the install, and each one
// acts only when that very install was closed at that very instant (`column` = `at`), so a stale or
// foreign request never erases anything. The page copy and /securite say that HopBrief keeps no copy
// of a skill once it is marked removed or replaced; this is what makes it true. `column` is a closed
// union of two column names, never a request value. 09-09 reuses it for the replacement by a newer
// version.
export function skillMessageErasure(
  db: D1Database,
  input: {
    installId: string;
    userId: string;
    column: "removed_at" | "replaced_at";
    at: number;
  },
): D1PreparedStatement[] {
  const closedHere = `EXISTS (SELECT 1 FROM skill_install i
                       WHERE i."id" = ?1 AND i.user_id = ?2 AND i.${input.column} = ?3)`;
  return [
    db
      .prepare(
        `UPDATE message SET ciphertext = NULL, purged_at = ?3
          WHERE canon_v = 3 AND ciphertext IS NOT NULL
            AND "id" = (SELECT i.message_id FROM skill_install i
                         WHERE i."id" = ?1 AND i.user_id = ?2 AND i.${input.column} = ?3)`,
      )
      .bind(input.installId, input.userId, input.at),
    db
      .prepare(
        `DELETE FROM message_key
          WHERE message_id = (SELECT i.message_id FROM skill_install i
                               WHERE i."id" = ?1 AND i.user_id = ?2 AND i.${input.column} = ?3)
            AND ${closedHere}`,
      )
      .bind(input.installId, input.userId, input.at),
  ];
}

// How many of the person's active installs from one sender are opened to look for a name. A person
// has a handful at most; the bound keeps a page view cheap whatever the data.
const PREVIOUS_SCAN_LIMIT = 20;

// The previous version of the skill a delivered message carries (plan 09-09, decision S14, threats
// T-09-44 and T-09-48): the recipient's own install, from the SAME sender as that message and with the
// SAME validated name, still holding its copy (active or withdrawn: neither marked removed nor
// replaced). The sender is read from the message row of this recipient, so no caller can ask about
// another person's messages or installs; no clear name is stored or queried, the copies of that one
// sender are opened with the keyring and compared. The newest match wins, or null.
export async function findPreviousInstall(
  db: D1Database,
  ring: Keyring,
  input: { recipientId: string; messageId: string; name: string },
): Promise<{ install: InstallRow; text: string } | null> {
  const list = await db
    .prepare(
      `SELECT ${INSTALL_COLUMNS}
         FROM skill_install i LEFT JOIN "user" u ON u."id" = i.sender_id
        WHERE i.user_id = ?1 AND i.removed_at IS NULL AND i.replaced_at IS NULL
          AND i.ciphertext IS NOT NULL AND i.message_id <> ?2
          AND i.sender_id = (SELECT m.sender_id FROM message m
                              WHERE m."id" = ?2 AND m.recipient_id = ?1 AND m.canon_v = 3)
        ORDER BY i.installed_at DESC, i."id" DESC
        LIMIT ${PREVIOUS_SCAN_LIMIT}`,
    )
    .bind(input.recipientId, input.messageId)
    .all<InstallDbRow>();
  for (const raw of list.results) {
    const install = toInstallRow(raw);
    const opened = await openInstalledCopy(ring, install);
    if (!opened.ok) {
      continue;
    }
    const checked = validateSkill(opened.text);
    if (
      checked.ok &&
      checked.skill.text === opened.text &&
      checked.skill.name === input.name
    ) {
      return { install, text: opened.text };
    }
  }
  return null;
}

// The statements that close the previous version in the batch of the install of the next one (S14,
// B3): the previous install is marked replaced at the very instant of the new install (replaced_at
// equals the new installed_at), its sealed copy is purged, and the original message of that version is
// erased like at « marquer comme retirée » (skillMessageErasure). The close acts only while that
// install is still neither removed nor replaced AND the new install row exists in this very batch, so
// a lost race, a stale request or a foreign id changes nothing. Nothing is written when there is no
// previous version.
function replacementStatements(
  db: D1Database,
  input: {
    previous: InstallRow | null;
    recipientId: string;
    newInstallId: string;
    now: number;
  },
): D1PreparedStatement[] {
  const { previous } = input;
  if (previous === null) {
    return [];
  }
  return [
    db
      .prepare(
        `UPDATE skill_install
            SET replaced_at = ?1, purged_at = ?1, ciphertext = NULL, wrap = NULL, wrap_ref = NULL
          WHERE "id" = ?2 AND user_id = ?3 AND sender_id IS ?5
            AND removed_at IS NULL AND replaced_at IS NULL
            AND EXISTS (SELECT 1 FROM skill_install n
                         WHERE n."id" = ?4 AND n.user_id = ?3 AND n.sender_id IS ?5
                           AND n.installed_at = ?1)`,
      )
      .bind(
        input.now,
        previous.id,
        input.recipientId,
        input.newInstallId,
        previous.senderId,
      ),
    ...skillMessageErasure(db, {
      installId: previous.id,
      userId: input.recipientId,
      column: "replaced_at",
      at: input.now,
    }),
  ];
}

export type RemoveOutcome =
  // This call closed the install.
  | "removed"
  // Already marked removed (another tab, a double submit, the loser of a race): nothing changed.
  | "already_removed"
  // Replaced by a newer version: the hold of this install ended with the replacement, nothing changed.
  | "replaced"
  // An unknown id, a malformed one and another person's install: one answer, no oracle.
  | "not_found";

// « Marquer comme retirée de mon Claude » (S12, plan 09-08): the person's own act, the only thing that
// lifts the hold of an install that was not replaced. ONE batch: the conditional UPDATE of the install
// (owner, not removed, not replaced: W4 — the CHECK of the table forbids both columns at once, so a
// stale post on a replaced install must match nothing, never throw), then the erasure of the original
// message content and its wraps (B3). The installed copy goes with it (ciphertext, wrap and wrap_ref
// NULL, purged_at set). A withdrawal by the sender is not a condition: it never lifted the hold.
export async function markRemoved(
  db: D1Database,
  id: string,
  userId: string,
  now: number,
): Promise<RemoveOutcome> {
  if (!INSTALL_ID_PATTERN.test(id)) {
    return "not_found";
  }
  const [closed] = await db.batch([
    db
      .prepare(
        `UPDATE skill_install
            SET removed_at = ?3, purged_at = ?3, ciphertext = NULL, wrap = NULL, wrap_ref = NULL
          WHERE "id" = ?1 AND user_id = ?2 AND removed_at IS NULL AND replaced_at IS NULL`,
      )
      .bind(id, userId, now),
    ...skillMessageErasure(db, {
      installId: id,
      userId,
      column: "removed_at",
      at: now,
    }),
  ]);
  if ((closed?.meta.changes ?? 0) === 1) {
    return "removed";
  }
  const row = await db
    .prepare(
      `SELECT removed_at, replaced_at FROM skill_install WHERE "id" = ?1 AND user_id = ?2`,
    )
    .bind(id, userId)
    .first<{ removed_at: number | null; replaced_at: number | null }>();
  if (!row) {
    return "not_found";
  }
  return row.replaced_at !== null ? "replaced" : "already_removed";
}

export interface InstallNotice {
  // The owner has at least one install that holds their sends (neither removed nor replaced).
  active: boolean;
  // The destination of the held request is the author of one of those installs.
  toAuthor: boolean;
}

// What /confirmer/<id> says about the installs of its owner (D144): one statement, the owner in every
// WHERE. The destination is read from the owner's own held request; an invitation (no recipient)
// is never an author, and no address is looked up (no oracle on whether an account exists).
export async function activeInstallNotice(
  db: D1Database,
  userId: string,
  pendingId: string,
): Promise<InstallNotice> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS active,
              COALESCE(SUM(i.sender_id IS NOT NULL AND i.sender_id = (
                SELECT p.recipient_id FROM pending_send p
                 WHERE p."id" = ?2 AND p.user_id = ?1)), 0) AS to_author
         FROM skill_install i
        WHERE i.user_id = ?1 AND i.removed_at IS NULL AND i.replaced_at IS NULL`,
    )
    .bind(userId, pendingId)
    .first<{ active: number; to_author: number }>();
  return {
    active: (row?.active ?? 0) > 0,
    toAuthor: (row?.to_author ?? 0) > 0,
  };
}
