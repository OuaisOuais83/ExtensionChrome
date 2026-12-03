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
import type { ListHoldInput } from "./policy/egress.ts";
import { eligibleMembers, resolveListByName } from "./send-list.ts";
import {
  type BriefOptions,
  checkBriefInput,
  DEFAULT_BRIEF_OPTIONS,
  type OptionRefusal,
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
