// Versions of a brief (plan 10-06, BRIEF-01, decisions F1, G7 to G10). A version is a new message in
// the thread of a brief the sender already sent, to the same person, through the same gate and the
// same caps as any brief. This file holds the three things every path shares:
//
//   - latestOpenClause: the ONE SQL fragment that says « a newer version of this chain is open »
//     (research §3). Every reader that must never hand an earlier version to Claude, and the commit
//     of the version itself, use it, so that the rule exists once (pitfall P1);
//   - versionRootOf: the root of a chain, from the stored columns of any of its messages;
//   - prepareVersion: validates, resolves and derives; it writes nothing. The recipient is never an
//     argument: it is the recipient of the previous version, read with the CALLER as sender_id in
//     the WHERE, so an id that is not the caller's own sent brief matches nothing and a version can
//     never be aimed at anyone else (T-10-25). Every refusal about the previous message is one
//     answer, « version_unavailable » (T-10-26): the caller learns nothing about the state of a
//     message that is not theirs. Only the two refusals that concern the text itself are told:
//     « version_identical » and « too_many_versions ».
//
// commitSend (send-message.ts) re-checks the previous version inside the INSERT with the same
// clause, so a recall or a newer version that commits first leaves nothing (T-10-27).
import type { Brief, BriefRefusal, TemplateId } from "@relay/shared";
import type { Keyring } from "../vault/vault.ts";
import { CLEAR_PROGRESS_SET } from "./action-progress.ts";
import { MESSAGE_ID_PATTERN } from "./message-state.ts";
import { readAccepted } from "./messages.ts";
import { LIMITS } from "./policy/limits.ts";
import { safeLabel } from "./resolve-contact.ts";
import {
  type BriefOptions,
  checkBriefInput,
  DEFAULT_BRIEF_OPTIONS,
  type OptionRefusal,
  type PreparedSend,
  prepareResolved,
  type SendDeps,
  type VersionLink,
} from "./send-message.ts";
import { latestOpenClause, previousVersionSelect } from "./version-clause.ts";

// The rule itself lives in version-clause.ts, a module with no import, so that messages.ts (whose
// AWAITING_DECISION is built from it when the module loads) never depends on a cycle through here.
export { latestOpenClause };

// The root of the chain a message belongs to: its own id for a root brief, version_of for a version.
export function versionRootOf(row: {
  id: string;
  version_of: string | null;
}): string {
  return row.version_of ?? row.id;
}

export interface VersionInput {
  previousId: string;
  brief: Brief;
  actions?: readonly string[];
  template?: TemplateId | null;
  idempotencyKey?: string;
}

export type VersionRefusal =
  | { ok: false; reason: "invalid"; refusal: BriefRefusal }
  | { ok: false; reason: "invalid_option"; refusal: OptionRefusal }
  | {
      ok: false;
      reason:
        | "version_unavailable"
        | "version_identical"
        | "too_many_versions"
        | "conflict";
    };

const UNAVAILABLE = { ok: false, reason: "version_unavailable" } as const;

// What the non-content checks of a version read about the message it would replace.
export interface VersionPrevious {
  id: string;
  recipient_id: string;
  version_of: string | null;
  version_no: number | null;
  thread_id: string | null;
  created_at: number;
  content_sha256: string;
  // The template the previous brief followed (a column of the message), for the web composer.
  template: string | null;
  // 1 when the message is still an open, valid, readable brief and the latest open version of its
  // chain; a replay of an earlier send is answered before this is looked at.
  open_latest: number;
  contact_id: string;
  email: string;
  name: string | null;
  top_no: number;
}

// The non-content checks of a new version, in one read shared by prepareVersion and the web composer
// (plan 10-11, T-10-53): the previous message is the CALLER's own sent brief (sender in the WHERE, so
// an id that is not theirs matches nothing), canon_v 1 or 4, no reply link, not read once, both
// directed contact rows active. Null when any of that fails or the id is malformed. `open_latest` is 1
// when the message is also open, valid, still holds its text and is the latest open version of its
// chain: the web asks for it before it shows or prefills anything; prepareVersion reads it after the
// replay check. Nothing is written.
export async function versionEligibility(
  db: D1Database,
  previousId: string,
  senderId: string,
  now: number,
): Promise<VersionPrevious | null> {
  if (!MESSAGE_ID_PATTERN.test(previousId)) {
    return null;
  }
  return db
    .prepare(
      `SELECT m."id" AS id, m.recipient_id, m.version_of, m.version_no, m.thread_id, m.created_at,
              m.content_sha256, m.template,
              (m.state IN ('delivered', 'accepted', 'read') AND m.expires_at > ?3
                 AND m.ciphertext IS NOT NULL AND ${latestOpenClause("m", "?3")}) AS open_latest,
              c.id AS contact_id, u."email" AS email, u."name" AS name,
              coalesce((SELECT MAX(t.version_no) FROM message t
                         WHERE t.version_of = coalesce(m.version_of, m."id")
                           AND t.sender_id = m.sender_id), 1) AS top_no
         FROM message m
         JOIN contact c ON c.owner_id = m.sender_id AND c.contact_user_id = m.recipient_id
                       AND c.status = 'active'
         JOIN "user" u ON u."id" = m.recipient_id
        WHERE m."id" = ?1 AND m.sender_id = ?2
          AND m.canon_v IN (1, 4) AND m.reply_to_id IS NULL AND m.read_once = 0
          AND EXISTS (SELECT 1 FROM contact r
                       WHERE r.owner_id = m.recipient_id AND r.contact_user_id = m.sender_id
                         AND r.status = 'active')`,
    )
    .bind(previousId, senderId, now)
    .first<VersionPrevious>();
}

export async function prepareVersion(
  deps: SendDeps,
  input: VersionInput,
): Promise<{ ok: true; prepared: PreparedSend } | VersionRefusal> {
  // The options of a version: a template and the actions only (read once is never a version, G7).
  const options: BriefOptions = {
    ...DEFAULT_BRIEF_OPTIONS,
    template: input.template ?? null,
  };
  const checked = checkBriefInput(input.brief, input.actions, options);
  if (!checked.ok) {
    return checked;
  }
  if (!MESSAGE_ID_PATTERN.test(input.previousId)) {
    return UNAVAILABLE;
  }
  const now = deps.now?.() ?? Date.now();

  // The previous message is the CALLER's own sent brief (versionEligibility). Whether it is still
  // open and the latest of its chain is a column of the same row, so that a repeat of a version that
  // already left (whose previous is no longer the latest) is answered from the stored receipt, not
  // refused.
  const previous = await versionEligibility(
    deps.db,
    input.previousId,
    deps.senderId,
    now,
  );
  if (!previous) {
    return UNAVAILABLE;
  }

  const rootId = previous.version_of ?? previous.id;
  // The number follows the highest number of the chain, whatever its state: a version recalled
  // earlier keeps its number, so no two messages of a chain ever share one.
  const link: VersionLink = {
    previousId: previous.id,
    rootId,
    versionNo: previous.top_no + 1,
    threadId: previous.thread_id ?? rootId,
    previousCreatedAt: previous.created_at,
  };
  const label = safeLabel(previous.name);
  const resolved = await prepareResolved(
    deps,
    {
      contactId: previous.contact_id,
      userId: previous.recipient_id,
      email: previous.email,
      ...(label === undefined ? {} : { name: label }),
    },
    checked.actions.length > 0
      ? { kind: "brief", brief: checked.brief, actions: checked.actions }
      : { kind: "brief", brief: checked.brief },
    input.idempotencyKey,
    null,
    { options, version: link },
  );
  if (!resolved.ok) {
    return { ok: false, reason: "conflict" };
  }
  const { prepared } = resolved;
  if (prepared.existing) {
    // The version already left: a repeat consumes nothing and answers with its stored number.
    const stored = await deps.db
      .prepare(
        `SELECT version_no FROM message WHERE "id" = ?1 AND sender_id = ?2`,
      )
      .bind(prepared.existing.messageId, deps.senderId)
      .first<{ version_no: number | null }>();
    return {
      ok: true,
      prepared: {
        ...prepared,
        version: {
          ...link,
          versionNo: stored?.version_no ?? link.versionNo,
        },
      },
    };
  }
  if (previous.open_latest !== 1) {
    return UNAVAILABLE;
  }
  if (previous.content_sha256 === prepared.digest.sha256) {
    return { ok: false, reason: "version_identical" };
  }
  if (link.versionNo > LIMITS.versionsPerChain) {
    return { ok: false, reason: "too_many_versions" };
  }
  return { ok: true, prepared };
}

// The canonical text of the version a held new version replaces, for the sender's own confirmation
// page (the diff of « Ce qui change », plan 10-06, T-10-29). Read only after the previous message is
// proven to be the caller's own brief and its text to match its receipt hash: any other id, a text
// that is gone or one that does not prove its hash gives null, and the page says there is nothing
// to compare.
export async function previousCanonicalOf(
  db: D1Database,
  ring: Keyring,
  previousId: string,
  senderId: string,
): Promise<string | null> {
  if (!MESSAGE_ID_PATTERN.test(previousId)) {
    return null;
  }
  const own = await db
    .prepare(
      `SELECT content_sha256 FROM message
        WHERE "id" = ?1 AND sender_id = ?2 AND ciphertext IS NOT NULL
          AND canon_v IN (1, 4) AND reply_to_id IS NULL AND read_once = 0`,
    )
    .bind(previousId, senderId)
    .first<{ content_sha256: string }>();
  if (!own) {
    return null;
  }
  const opened = await readAccepted(db, ring, previousId);
  return opened.ok && opened.recomputedSha256 === own.content_sha256
    ? opened.canonical
    : null;
}

// The erasure that goes with the acceptance of a version (plan 10-07, decision G12, F3): the two
// statements that follow the conditional accept UPDATE in the same db.batch. Both act only when
// the message `messageId` was accepted by THAT batch (state accepted, accepted_at = `now`, its
// recipient), so a refusal, a double submit or a stranger erases nothing:
//
//   1. every earlier version of the chain of that message (lower number, same recipient) still
//      holding a ciphertext loses it, and is dated: ciphertext NULL, purged_at and superseded_at
//      = now; its consent and ticks on actions are cleared with it (finding 2 of 2026-12-03);
//   2. the key wraps of the messages that statement erased are deleted.
//
// The recipient is in every WHERE: a version of a chain is only ever erased for the person who
// decided (T-10-32: a sender who sends a version erases nothing; only the recipient's own
// acceptance does). A message that is no part of a chain matches no earlier version, so these two
// statements are no-ops for a plain brief.
export function eraseEarlierVersionsStatements(
  db: D1Database,
  messageId: string,
  recipientId: string,
  now: number,
): D1PreparedStatement[] {
  const acceptedHere = `EXISTS (SELECT 1 FROM message a
                         WHERE a."id" = ?1 AND a.recipient_id = ?3
                           AND a.state = 'accepted' AND a.accepted_at = ?2)`;
  const sameChain = `(SELECT coalesce(a.version_of, a."id") FROM message a
                       WHERE a."id" = ?1 AND a.recipient_id = ?3)`;
  const earlier = `(m."id" = ${sameChain} OR m.version_of = ${sameChain})
                   AND m.recipient_id = ?3
                   AND coalesce(m.version_no, 1) < (SELECT coalesce(a.version_no, 1) FROM message a
                                                     WHERE a."id" = ?1 AND a.recipient_id = ?3)`;
  return [
    db
      .prepare(
        `UPDATE message AS m
            SET ciphertext = NULL, purged_at = ?2, superseded_at = ?2, ${CLEAR_PROGRESS_SET}
          WHERE ${earlier} AND m.ciphertext IS NOT NULL AND ${acceptedHere}`,
      )
      .bind(messageId, now, recipientId),
    db
      .prepare(
        `DELETE FROM message_key
          WHERE message_id IN (SELECT m."id" FROM message m
                                WHERE ${earlier} AND m.superseded_at = ?2 AND m.ciphertext IS NULL)
            AND ${acceptedHere}`,
      )
      .bind(messageId, now, recipientId),
  ];
}

// The canonical text of the version that `versionId` replaces, for the recipient's decision page
// (plan 10-07, D155, T-10-33): the line diff « Ce qui change » compares it with the new text.
// Read only when the earlier version is a message from the SAME sender to the SAME recipient (both
// in the WHERE, the chain being read from the version the recipient is looking at), an open one
// (delivered, accepted or read, within its validity) that still has its text and proves its
// receipt hash. Anything else gives null and the page says there is nothing to compare: an erased,
// refused, recalled or lapsed earlier version, a chain tampered with, a text that does not prove.
export async function previousCanonicalForRecipient(
  db: D1Database,
  ring: Keyring,
  versionId: string,
  recipientId: string,
  now: number,
): Promise<string | null> {
  if (!MESSAGE_ID_PATTERN.test(versionId)) {
    return null;
  }
  const previous = await db
    .prepare(
      `SELECT p."id" AS id, p.content_sha256 AS content_sha256
         FROM message m
         JOIN message p ON p."id" = ${previousVersionSelect("m", true)}
        WHERE m."id" = ?1 AND m.recipient_id = ?2
          AND p.sender_id = m.sender_id AND p.recipient_id = m.recipient_id
          AND p.ciphertext IS NOT NULL AND p.expires_at > ?3
          AND p.canon_v IN (1, 4) AND p.reply_to_id IS NULL AND p.read_once = 0`,
    )
    .bind(versionId, recipientId, now)
    .first<{ id: string; content_sha256: string }>();
  if (!previous) {
    return null;
  }
  const opened = await readAccepted(db, ring, previous.id);
  return opened.ok && opened.recomputedSha256 === previous.content_sha256
    ? opened.canonical
    : null;
}
