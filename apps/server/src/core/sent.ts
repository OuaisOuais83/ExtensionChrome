// What a sender may see of the messages they sent, and the one thing they may do to a message that
// has not reached the recipient's Claude: recall it (UI-SPEC P22 to P24b, D37 to D41, D52, D53;
// plan 05-01). Every query carries the signed-in user as sender: the recipient, a stranger and an
// unknown id match no row, so the pages built on it are no oracle.
//
// The sealed payload is never read here: the module reports metadata and states, and the only
// thing it does to the payload is destroy it, in the same batch as the state change. It does not
// touch the read window of the recipient or any held send (D52): a recall changes a message, never
// what the reader of that message has already taken from it.
import { SKILL_CANON_VERSION } from "@relay/shared";
import { CLEAR_PROGRESS_SET } from "./action-progress.ts";
import { type InvitationState, senderFacingState } from "./invite/state.ts";
import {
  effectiveState,
  isRecallable,
  MESSAGE_ID_PATTERN,
  type SentState,
} from "./message-state.ts";
import { previousVersionSelect } from "./version-clause.ts";

// The 50 most recent messages are listed; one more is read to know whether there are others.
export const SENT_PAGE_SIZE = 50;

export interface SentRow {
  id: string;
  // The recipient's verified address.
  recipientEmail: string;
  // The name the recipient chose, raw, only while they are still an active contact of the sender;
  // null otherwise. Third-party text: a caller shows it in an untrusted box with its label.
  recipientName: string | null;
  recipientActive: boolean;
  // Through effectiveState: a message past its validity is « expired » here.
  state: SentState;
  createdAt: number;
  sizeChars: number;
  acceptedAt: number | null;
  refusedAt: number | null;
  readAt: number | null;
  recalledAt: number | null;
  expiresAt: number;
  contentSha256: string;
  recallable: boolean;
  // The message this one answers (plan 08-04); null for a brief. The creation time of that message
  // when the sender received it from this recipient, null when it is no longer such a message.
  replyToId: string | null;
  replyParentCreatedAt: number | null;
  // The message is a skill (canon_v 3, plan 09-07): its pages are the skill pages, an accepted one is an
  // installed one, and the generic recall never applies to it (a skill is withdrawn, plan 09-09).
  isSkill: boolean;
  // The text of a skill was erased from HopBrief while its message is still « accepted » or « read »
  // (plan 09-08, B3): the person marked it removed from their Claude, or installed a newer version.
  // The text of a read-once brief is erased by its single read (plan 10-05), while the state is
  // still « read ». False for every other brief or reply: their text goes with the state.
  textErased: boolean;
  // The brief is read once (plan 10-05): its text is never shown to its sender, before or after the
  // read. false for a reply and a skill.
  readOnce: boolean;
  // An install of this skill still holds it for its recipient (neither marked removed nor replaced),
  // withdrawn or not (plan 09-09): the recipient keeps the copy that identifies it. false for a brief.
  installActive: boolean;
  // The sender may withdraw this skill (plan 09-09, decision S15): open and not erased, or kept open by
  // an install that still holds it (even past the validity). The twin of the WHERE of withdrawSkill.
  withdrawable: boolean;
  // A version of a brief (plan 10-07): its number (2 and up; null for a root brief and everything
  // else) and the id of the earlier version it replaced (null when none is left).
  versionNo: number | null;
  versionPreviousId: string | null;
  // The text of this message was erased because the recipient accepted a newer version (the time),
  // and the number of that version; both null otherwise. The state still says what the recipient
  // did with this one; the text is gone (textErased).
  supersededAt: number | null;
  supersededByNo: number | null;
  // The message was sent through a send list (plan 10-09): a fact of the sender's pages only. The list
  // itself is never named: the row carries the id of the list send, which says nothing about it.
  viaList: boolean;
  // How many actions the brief carries (plan 10-10, 0 for any other message). Only the count: the
  // progress on them is read through progressForSender, which holds the recipient's consent.
  actionCount: number;
}

interface SentDbRow {
  id: string;
  recipient_email: string;
  recipient_name: string;
  recipient_active: number;
  state: string;
  created_at: number;
  size_chars: number;
  accepted_at: number | null;
  refused_at: number | null;
  read_at: number | null;
  recalled_at: number | null;
  expires_at: number;
  content_sha256: string;
  reply_to_id: string | null;
  parent_created_at: number | null;
  canon_v: number;
  purged_at: number | null;
  install_active: number;
  read_once: number;
  version_no: number | null;
  version_previous_id: string | null;
  superseded_at: number | null;
  superseded_by_no: number | null;
  via_list: number;
  action_count: number;
}

// The contact row of the sender for the recipient, active only: an ended contact keeps its
// messages in the list, but its chosen name is no longer shown.
const SENT_QUERY = `SELECT m."id" AS id, u."email" AS recipient_email, u."name" AS recipient_name,
          (c.contact_user_id IS NOT NULL) AS recipient_active, m.state, m.created_at,
          m.size_chars, m.accepted_at, m.refused_at, m.read_at, m.recalled_at, m.expires_at,
          m.content_sha256, m.reply_to_id, p.created_at AS parent_created_at, m.canon_v,
          m.purged_at, m.read_once, m.version_no, m.superseded_at, m.action_count,
          (m.list_send_id IS NOT NULL) AS via_list,
          ${previousVersionSelect("m", false)} AS version_previous_id,
          (SELECT s.version_no FROM message s
            WHERE m.superseded_at IS NOT NULL AND s.sender_id = m.sender_id
              AND s.recipient_id = m.recipient_id
              AND s.version_of = coalesce(m.version_of, m."id")
              AND s.accepted_at = m.superseded_at
            ORDER BY s.version_no DESC LIMIT 1) AS superseded_by_no,
          (m.canon_v = 3 AND EXISTS (SELECT 1 FROM skill_install i
                                      WHERE i.message_id = m."id"
                                        AND i.removed_at IS NULL AND i.replaced_at IS NULL))
            AS install_active
     FROM message m
     JOIN "user" u ON u."id" = m.recipient_id
     LEFT JOIN contact c ON c.owner_id = m.sender_id AND c.contact_user_id = m.recipient_id
                        AND c.status = 'active'
     LEFT JOIN message p ON p."id" = m.reply_to_id
                        AND p.recipient_id = m.sender_id AND p.sender_id = m.recipient_id`;

function toSentRow(row: SentDbRow, now: number): SentRow {
  const recipientActive = row.recipient_active === 1;
  const isSkill = row.canon_v === SKILL_CANON_VERSION;
  const state = effectiveState(row, now);
  const installActive = isSkill && row.install_active === 1;
  const readOnce = row.read_once === 1;
  const superseded = row.superseded_at !== null;
  const textErased =
    (isSkill || readOnce || superseded) && row.purged_at !== null;
  return {
    id: row.id,
    recipientEmail: row.recipient_email,
    recipientName: recipientActive ? row.recipient_name : null,
    recipientActive,
    state,
    createdAt: row.created_at,
    sizeChars: row.size_chars,
    acceptedAt: row.accepted_at,
    refusedAt: row.refused_at,
    readAt: row.read_at,
    recalledAt: row.recalled_at,
    expiresAt: row.expires_at,
    contentSha256: row.content_sha256,
    // A skill is never recalled by the generic recall (S15, T-09-36): its withdrawal is its own act.
    recallable: !isSkill && !superseded && isRecallable(row, now),
    replyToId: row.reply_to_id,
    replyParentCreatedAt: row.parent_created_at,
    isSkill,
    textErased,
    readOnce,
    installActive,
    // A refused or retired skill is closed whatever an install says.
    withdrawable:
      isSkill &&
      state !== "refused" &&
      state !== "recalled" &&
      (installActive ||
        ((state === "delivered" || state === "accepted" || state === "read") &&
          !textErased)),
    versionNo: row.version_no,
    versionPreviousId: row.version_previous_id,
    supersededAt: row.superseded_at,
    supersededByNo: row.superseded_by_no,
    viaList: row.via_list === 1,
    actionCount: row.action_count,
  };
}

// An invitation whose brief is still held for a person who is not yet a contact (plan 06-11,
// UI-SPEC « /envois » deltas, D74, D77). It is listed until the sender confirms the contact; from
// then on the brief is a message and appears through its message row. The id is the id the message
// will carry, so /envois/<id> is the same address before and after the release. Only the masked
// hint of the invited address is shown, never the address, and the sealed bytes are never read.
export interface SentInvitationRow {
  // The invitation itself, for the share page.
  invitationId: string;
  // The message id of the held brief.
  id: string;
  hint: string;
  // The sender-facing state (read-time expiry applied, inert and silenced read as pending, a report
  // as a refusal).
  state: InvitationState;
  createdAt: number;
  sizeChars: number;
  expiresAt: number;
  claimedAt: number | null;
  resolvedAt: number | null;
}

export type SentEntry =
  | { kind: "message"; row: SentRow }
  | { kind: "invitation"; row: SentInvitationRow };

interface InvitationDbRow {
  id: string;
  message_id: string;
  invitee_hint: string | null;
  state: string;
  inert: number;
  size_chars: number;
  created_at: number;
  expires_at: number;
  claimed_at: number | null;
  resolved_at: number | null;
  silenced: number;
}

// Every column but the sealed ones: the held brief stays where it is. The linked request tells
// whether the sender had blocked the claimer (a silenced claim reads as pending).
const INVITATION_QUERY = `SELECT bi."id" AS id, bi.message_id, bi.invitee_hint, bi.state, bi.inert,
          bi.size_chars, bi.created_at, bi.expires_at, bi.claimed_at, bi.resolved_at,
          (ci.silenced_at IS NOT NULL) AS silenced
     FROM brief_invitation bi
     LEFT JOIN contact_invitation ci ON ci."id" = bi.request_id`;

function toInvitationRow(row: InvitationDbRow, now: number): SentInvitationRow {
  return {
    invitationId: row.id,
    id: row.message_id,
    hint: row.invitee_hint ?? "",
    state: senderFacingState(
      {
        state: row.state,
        expires_at: row.expires_at,
        inert: row.inert,
        silenced: row.silenced === 1,
      },
      now,
    ),
    createdAt: row.created_at,
    sizeChars: row.size_chars,
    expiresAt: row.expires_at,
    claimedAt: row.claimed_at,
    resolvedAt: row.resolved_at,
  };
}

export interface SentList {
  // The messages among the entries shown (the invitations are in entries only).
  rows: SentRow[];
  // The most recent rows of both kinds, newest first, at most SENT_PAGE_SIZE.
  entries: SentEntry[];
  more: boolean;
  // Whether the sender has at least one active contact: the empty list offers « Inviter un
  // contact » only to someone who has none.
  hasContact: boolean;
}

export async function listSent(
  db: D1Database,
  senderId: string,
  now: number,
): Promise<SentList> {
  const [list, held, contacts] = await db.batch<
    SentDbRow | InvitationDbRow | { n: number }
  >([
    db
      .prepare(
        `${SENT_QUERY}
    WHERE m.sender_id = ?1
    ORDER BY m.created_at DESC, m."id"
    LIMIT ${SENT_PAGE_SIZE + 1}`,
      )
      .bind(senderId),
    // A confirmed invitation is a message already: it is not listed twice.
    db
      .prepare(
        `${INVITATION_QUERY}
    WHERE bi.sender_id = ?1 AND bi.state <> 'confirmed'
    ORDER BY bi.created_at DESC, bi."id"
    LIMIT ${SENT_PAGE_SIZE + 1}`,
      )
      .bind(senderId),
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM contact WHERE owner_id = ?1 AND status = 'active'",
      )
      .bind(senderId),
  ]);
  const messages: SentEntry[] = ((list?.results ?? []) as SentDbRow[]).map(
    (row) => ({ kind: "message", row: toSentRow(row, now) }),
  );
  const invitations: SentEntry[] = (
    (held?.results ?? []) as InvitationDbRow[]
  ).map((row) => ({ kind: "invitation", row: toInvitationRow(row, now) }));
  // Both sides are already newest first and each holds one more than a page: the page of the merge
  // is the first rows of the two, in the order of the creation time (the id breaks ties).
  const merged = [...messages, ...invitations].sort(
    (left, right) =>
      right.row.createdAt - left.row.createdAt ||
      (left.row.id < right.row.id ? -1 : left.row.id > right.row.id ? 1 : 0),
  );
  const entries = merged.slice(0, SENT_PAGE_SIZE);
  const count = (contacts?.results[0] as { n: number } | undefined)?.n ?? 0;
  return {
    rows: entries.flatMap((entry) =>
      entry.kind === "message" ? [entry.row] : [],
    ),
    entries,
    more: merged.length > SENT_PAGE_SIZE,
    hasContact: count > 0,
  };
}

// One sent message, or null for an unknown id, a malformed one and every message that belongs to
// someone else (the recipient included). The format is checked before any query.
export async function getSentView(
  db: D1Database,
  id: string,
  senderId: string,
  now: number,
): Promise<SentRow | null> {
  if (!MESSAGE_ID_PATTERN.test(id)) {
    return null;
  }
  const row = await db
    .prepare(`${SENT_QUERY} WHERE m."id" = ?1 AND m.sender_id = ?2`)
    .bind(id, senderId)
    .first<SentDbRow>();
  return row ? toSentRow(row, now) : null;
}

// The invitation of this sender whose held brief carries this message id, while it is not released
// yet; null for an unknown id, a malformed one, another sender's, and a confirmed invitation (its
// message row answers instead). The same answer for a stranger and for an unknown id.
export async function getSentInvitation(
  db: D1Database,
  id: string,
  senderId: string,
  now: number,
): Promise<SentInvitationRow | null> {
  if (!MESSAGE_ID_PATTERN.test(id)) {
    return null;
  }
  const row = await db
    .prepare(
      `${INVITATION_QUERY}
    WHERE bi.message_id = ?1 AND bi.sender_id = ?2 AND bi.state <> 'confirmed'`,
    )
    .bind(id, senderId)
    .first<InvitationDbRow>();
  return row ? toInvitationRow(row, now) : null;
}

export type RecallOutcome =
  | "recalled"
  // A connected Claude has already been handed the text: it cannot be taken back (D39).
  | "too_late"
  // Refused, recalled, past its validity, or no longer in an open state.
  | "already_closed"
  // No such message for this sender (unknown, malformed, someone else's).
  | "not_found";

export interface RecallResult {
  changed: boolean;
  outcome: RecallOutcome;
}

// One db.batch is one transaction (UI-SPEC P24b, D41, D53). The first statement is the decision:
// the sender, the open state, the absence of a read and the validity are all in its WHERE, so a
// double submit, a stranger, a read that landed first and an expired message change nothing. The
// two others act only when that statement recalled this very row at this very instant, so a wrap
// or a notification of a message that was not recalled is never touched. The same statement clears
// the consent and the ticks of a brief with actions (finding 2 of 2026-12-03): a recalled brief
// shows its sender nothing of the progress.
//
// An earlier version whose text an acceptance erased (superseded_at, plan 10-07) is never recalled
// either: there is nothing left to take back, and its state must keep telling what the recipient did.
// A version (version_no not null) is recalled only while it is delivered (quick fix 2026-12-03,
// finding 1): its acceptance erased the earlier versions, so a recall after it would leave the
// recipient with nothing, including a version their Claude had read and that the sender could no
// longer recall. Its acceptance is the point of no return, as the read is for a root brief.
//
// A skill (canon_v 3) is never recalled here (decision S15, threat T-09-36, plan 09-07): its erasure
// goes with the bookkeeping of its install and the notice to its recipient, which only the skill
// withdrawal does. For a skill this statement matches no row and the answer is « already closed ».
export async function recallMessage(
  db: D1Database,
  id: string,
  senderId: string,
  now: number,
): Promise<RecallResult> {
  if (!MESSAGE_ID_PATTERN.test(id)) {
    return { changed: false, outcome: "not_found" };
  }
  const recalledHere = `EXISTS (SELECT 1 FROM message
                         WHERE id = ?1 AND sender_id = ?2 AND state = 'recalled'
                           AND recalled_at = ?3)`;
  const [recall] = await db.batch([
    db
      .prepare(
        `UPDATE message
            SET state = 'recalled', recalled_at = ?3, ciphertext = NULL, purged_at = ?3,
                ${CLEAR_PROGRESS_SET}
          WHERE id = ?1 AND sender_id = ?2 AND state IN ('delivered', 'accepted')
            AND read_at IS NULL AND expires_at > ?3
            AND canon_v <> 3
            AND superseded_at IS NULL
            AND (version_no IS NULL OR state = 'delivered')`,
      )
      .bind(id, senderId, now),
    db
      .prepare(
        `DELETE FROM message_key WHERE message_id = ?1 AND ${recalledHere}`,
      )
      .bind(id, senderId, now),
    db
      .prepare(
        `UPDATE notification SET state = 'suppressed'
          WHERE kind = 'message_received' AND ref_id = ?1 AND state = 'pending'
            AND ${recalledHere}`,
      )
      .bind(id, senderId, now),
  ]);
  if ((recall?.meta.changes ?? 0) === 1) {
    return { changed: true, outcome: "recalled" };
  }
  // Nothing changed: one read says why, for the log and for the page that answers.
  const row = await db
    .prepare(
      "SELECT state, read_at, version_no FROM message WHERE id = ?1 AND sender_id = ?2",
    )
    .bind(id, senderId)
    .first<{
      state: string;
      read_at: number | null;
      version_no: number | null;
    }>();
  if (!row) {
    return { changed: false, outcome: "not_found" };
  }
  if (
    row.read_at !== null ||
    row.state === "read" ||
    (row.version_no !== null && row.state === "accepted")
  ) {
    return { changed: false, outcome: "too_late" };
  }
  return { changed: false, outcome: "already_closed" };
}
