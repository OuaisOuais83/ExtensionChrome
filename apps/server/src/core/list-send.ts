// A brief sent to a send list (plan 10-09, BRIEF-02 second half; decisions F4-F7, G15-G17 of phase
// 10). A list send is never made by a model call: it is always held for the web confirmation, where
// the human sees the verified address of every member who would receive it, and only then becomes one
// ordinary message per member, each admitted by the send caps like a single send (F7).
//
// This module holds the three steps around that hold:
//   - prepareListSend: validates the content like any brief, resolves the list the caller named among
//     their own lists, refuses (one answer, no list named) a list that is unknown or has no member who
//     could receive it, and returns what the hold needs. Nothing is written.
//   - confirmListSend: the confirmation, in the order of 10-RESEARCH section 5 (members re-resolved
//     and compared with what the page showed, capacity pre-check, claim of the request, then one
//     prepare and one admitAndCommit per member).
//   - listSendOutcomes: the members who received a message of a given list send, for the result page.
//
// Privacy (F5, T-10-40, T-10-45): nothing here lets a list name, a member address or a member count
// out to a model, a log line or another member. The messages written carry the id of the list send,
// never the list, and a member's message, pages and answers say nothing about the others.
import {
  type Brief,
  type BriefRefusal,
  briefDigest,
  canonicalContent,
  type MessageContent,
} from "@relay/shared";
import { logEvent } from "../log.ts";
import type { NotificationRef } from "./notify.ts";
import type { ListHoldInput } from "./policy/egress.ts";
import { admitAndCommit, type CapCode, sendCapacity } from "./policy/limits.ts";
import {
  type EligibleMember,
  eligibleMembers,
  membersDigest,
  resolveListByName,
} from "./send-list.ts";
import {
  type BriefOptions,
  checkBriefInput,
  DEFAULT_BRIEF_OPTIONS,
  type OptionRefusal,
  type PreparedSend,
  prepareResolved,
  type SendDeps,
} from "./send-message.ts";

export interface ListSendInput {
  // The list as the caller named it (the owner's own label).
  listName: string;
  brief: Brief;
  actions?: readonly string[];
  options?: BriefOptions;
}

export type PrepareListRefusal =
  | { ok: false; reason: "invalid"; refusal: BriefRefusal }
  | { ok: false; reason: "invalid_option"; refusal: OptionRefusal }
  // Unknown list, another person's list and a list with no member who could receive it are one
  // answer: the refusal never says which, and never names a list.
  | { ok: false; reason: "list_unusable" };

export type PreparedListSend =
  | { ok: true; list: ListHoldInput; memberCount: number }
  | PrepareListRefusal;

// Everything a list send decides before it holds: the content rules of a brief (the same function as
// prepareSend), then the list. The member count is only for the held answer; the members themselves
// are resolved again by the confirmation page and at the confirmation.
export async function prepareListSend(
  deps: SendDeps,
  input: ListSendInput,
): Promise<PreparedListSend> {
  const options = input.options ?? DEFAULT_BRIEF_OPTIONS;
  const checked = checkBriefInput(input.brief, input.actions, options);
  if (!checked.ok) {
    return checked;
  }
  const { brief, actions } = checked;
  const list = await resolveListByName(deps.db, deps.senderId, input.listName);
  if (!list) {
    return { ok: false, reason: "list_unusable" };
  }
  const members = await eligibleMembers(deps.db, deps.senderId, list.id);
  if (members.length === 0) {
    return { ok: false, reason: "list_unusable" };
  }
  const content: MessageContent =
    actions.length > 0
      ? { kind: "brief", brief, actions }
      : { kind: "brief", brief };
  const canonical = canonicalContent(content);
  const digest = await briefDigest(canonical);
  return {
    ok: true,
    list: {
      senderId: deps.senderId,
      listId: list.id,
      content,
      canonical,
      digest,
      options,
    },
    memberCount: members.length,
  };
}

// How one member of a confirmed list send ended. « already » is a member who already had the very same
// message (same text, same day): nothing new was written for them. « limit » is the cap of the sender
// (an admission that lost a race, since the capacity pre-check passed); « ended » a contact that ended
// between the page and the commit; « failed » anything else, said without detail.
export type MemberStatus = "sent" | "already" | "limit" | "ended" | "failed";

export interface MemberOutcome {
  email: string;
  userId: string;
  status: MemberStatus;
  // The message created for this member (status « sent » only), for the arrival e-mail and the
  // browser notice the page dispatches after the answer.
  messageId?: string;
  notification?: NotificationRef | null;
}

export interface ListConfirmInput {
  // The request being confirmed: it is claimed, and becomes the list_send_id of every message.
  pendingId: string;
  listId: string;
  content: MessageContent;
  options: BriefOptions;
  // The SHA-256 the page proved and showed; every member's prepared message must have it.
  sha256: string;
  // The members digest the page carried (hex), compared with a fresh resolution.
  membersDigest: string;
  now?: number;
}

export type ListConfirmResult =
  // The members are not those the page showed: nothing was sent, the request stays open.
  | { kind: "changed"; members: EligibleMember[] }
  // No member can receive it (list gone, nobody eligible) or the content no longer follows its rules:
  // nothing was sent; the caller closes the request.
  | { kind: "empty" }
  // The text that would be sent is not the text that was hashed and shown.
  | { kind: "mismatch" }
  // The caps cannot admit every member now: nothing was sent, the request stays open.
  | {
      kind: "capacity";
      code: CapCode;
      retryAt?: number;
      memberCount: number;
    }
  // Another confirmation claimed the request first: nothing was sent by this call.
  | { kind: "closed" }
  | {
      kind: "done";
      outcomes: MemberOutcome[];
      sentCount: number;
      notSentCount: number;
    };

// The confirmation of a held list send, in the order of 10-RESEARCH section 5:
//   1. the members are resolved again (both directed contact rows active) and compared with what the
//      page showed: a difference sends nothing (T-10-41, T-10-42);
//   2. every member's message is prepared (reads only) and proven to carry the hashed text;
//   3. the capacity pre-check refuses the whole send when the caps cannot admit every member now
//      (T-10-43); a member who already has the very same message is not counted;
//   4. the request is claimed: one conditional UPDATE to « confirmed » that also purges the sealed
//      payload, so a double submit sends nothing twice (T-10-44) and the loser sees the decided view;
//   5. one admitAndCommit per member, each admitted by the send caps and re-checking both directed
//      contact rows inside its INSERT, with the claim's id as list_send_id (F7);
//   6. the counts are recorded on the request (W4): numbers only, no member.
// A step that throws after the claim leaves the request confirmed with the members already written; the
// error is never echoed and the outcome of the member that threw is « failed ».
export async function confirmListSend(
  deps: SendDeps,
  input: ListConfirmInput,
): Promise<ListConfirmResult> {
  const { db, senderId } = deps;
  const now = input.now ?? deps.now?.() ?? Date.now();
  const members = await eligibleMembers(db, senderId, input.listId);
  if (members.length === 0) {
    logEvent({ event: "list_send", listSendOutcome: "refused_empty" });
    return { kind: "empty" };
  }
  const digest = await membersDigest(members.map((member) => member.userId));
  if (digest !== input.membersDigest) {
    logEvent({
      event: "list_send",
      listSendOutcome: "refused_changed",
      memberCount: members.length,
    });
    return { kind: "changed", members };
  }
  // Defence in depth: the rules of the content run again, like prepareSend does at a confirmation.
  const checked =
    input.content.kind === "brief"
      ? checkBriefInput(
          input.content.brief,
          input.content.actions,
          input.options,
        )
      : null;
  if (checked === null || !checked.ok) {
    logEvent({ event: "list_send", listSendOutcome: "refused_empty" });
    return { kind: "empty" };
  }
  const prepared: { member: EligibleMember; send: PreparedSend | null }[] = [];
  for (const member of members) {
    const result = await prepareResolved(
      deps,
      {
        contactId: member.contactId,
        userId: member.userId,
        email: member.email,
        ...(member.name === undefined ? {} : { name: member.name }),
      },
      input.content,
      undefined,
      null,
      { options: input.options },
    );
    if (result.ok && result.prepared.digest.sha256 !== input.sha256) {
      return { kind: "mismatch" };
    }
    prepared.push({ member, send: result.ok ? result.prepared : null });
  }
  // A member who already has the very same message needs no slot.
  const capacity = await sendCapacity(
    db,
    senderId,
    prepared
      .filter((entry) => entry.send !== null && entry.send.existing === null)
      .map((entry) => entry.member.userId),
    now,
  );
  if (!capacity.ok) {
    logEvent({
      event: "list_send",
      listSendOutcome: "refused_capacity",
      memberCount: members.length,
    });
    return {
      kind: "capacity",
      code: capacity.code,
      ...(capacity.retryAt === undefined ? {} : { retryAt: capacity.retryAt }),
      memberCount: members.length,
    };
  }
  const claimed = await db
    .prepare(
      `UPDATE pending_send
          SET status = 'confirmed', decided_at = ?1, ciphertext = NULL, wrap = NULL, wrap_ref = NULL
        WHERE id = ?2 AND user_id = ?3 AND list_id = ?4 AND status = 'pending' AND expires_at > ?1`,
    )
    .bind(now, input.pendingId, senderId, input.listId)
    .run();
  if ((claimed.meta.changes ?? 0) === 0) {
    return { kind: "closed" };
  }
  const outcomes: MemberOutcome[] = [];
  for (const { member, send } of prepared) {
    const base = { email: member.email, userId: member.userId };
    if (send === null) {
      outcomes.push({ ...base, status: "failed" });
      continue;
    }
    try {
      const outcome = await admitAndCommit(deps, send, {
        listSendId: input.pendingId,
      });
      if (outcome.kind === "limited") {
        outcomes.push({ ...base, status: "limit" });
      } else if (outcome.result.ok) {
        outcomes.push(
          outcome.result.status === "sent"
            ? {
                ...base,
                status: "sent",
                messageId: outcome.result.receipt.messageId,
                notification: outcome.result.notification,
              }
            : { ...base, status: "already" },
        );
      } else {
        outcomes.push({
          ...base,
          status:
            outcome.result.reason === "unknown_recipient"
              ? "ended"
              : outcome.result.reason === "waiting_cap"
                ? "limit"
                : "failed",
        });
      }
    } catch {
      // Never echoed: an internal error can carry request data.
      outcomes.push({ ...base, status: "failed" });
    }
  }
  const sentCount = outcomes.filter((entry) => entry.status === "sent").length;
  const notSentCount = outcomes.length - sentCount;
  try {
    await db
      .prepare(
        `UPDATE pending_send SET sent_count = ?1, not_sent_count = ?2
          WHERE id = ?3 AND user_id = ?4 AND list_id IS NOT NULL AND status = 'confirmed'`,
      )
      .bind(sentCount, notSentCount, input.pendingId, senderId)
      .run();
  } catch {
    // The result page of this call does not depend on it; a reload then says the detail was not kept.
  }
  logEvent({
    event: "list_send",
    listSendOutcome: notSentCount === 0 ? "confirmed" : "partial",
    memberCount: outcomes.length,
    sentCount,
  });
  return { kind: "done", outcomes, sentCount, notSentCount };
}

// The members who received a message of this list send, by their verified e-mails (the sender is in
// the WHERE: another person's request lists nothing). Used by the result page when it is reloaded.
export async function listSendOutcomes(
  db: D1Database,
  pendingId: string,
  senderId: string,
): Promise<{ email: string; messageId: string }[]> {
  const rows = await db
    .prepare(
      `SELECT u."email" AS email, m."id" AS message_id
         FROM message m JOIN "user" u ON u."id" = m.recipient_id
        WHERE m.list_send_id = ?1 AND m.sender_id = ?2
        ORDER BY lower(u."email"), m."id"`,
    )
    .bind(pendingId, senderId)
    .all<{ email: string; message_id: string }>();
  return rows.results.map((row) => ({
    email: row.email,
    messageId: row.message_id,
  }));
}
