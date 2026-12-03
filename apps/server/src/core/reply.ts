// The reply use case (plan 08-02, decisions C1, C5 and C6). A reply is a message from the person
// who received and accepted a message to the person who sent it. The recipient is never chosen by
// the caller: it is the sender of the parent row, read with the caller as `recipient_id` in the
// WHERE, so an id that is not the caller's received message matches nothing and the caller cannot
// aim a reply at anyone else (T-08-04).
//
// prepareReply writes nothing. It validates the text, finds the parent, requires both directed
// contact rows to be active, then hands the resolved recipient to the shared preparation of the
// send core (prepareResolved), so the id, the digest, the idempotency and the replay of a reply are
// the ones of every message. commitSend then re-checks the parent and the pair inside the INSERT.
//
// What a refusal says is deliberately thin (T-08-05): « not_accepted » only for the caller's own
// message that is still waiting for their decision, and one « unavailable » for everything else (an
// id that does not exist, a message of someone else, a sent one, a refused, recalled, expired or
// purged one, a contact that ended on either side).
import {
  type ReplyRefusal as ReplyTextRefusal,
  validateReply,
} from "@relay/shared";
import { effectiveState, MESSAGE_ID_PATTERN } from "./message-state.ts";
import { safeLabel } from "./resolve-contact.ts";
import {
  type PreparedSend,
  prepareResolved,
  type SendDeps,
} from "./send-message.ts";

export type ReplyRefusal =
  | { ok: false; reason: "invalid"; refusal: ReplyTextRefusal }
  | { ok: false; reason: "not_accepted" | "unavailable" | "conflict" };

const UNAVAILABLE = { ok: false, reason: "unavailable" } as const;

interface ParentRow {
  id: string;
  sender_id: string;
  thread_id: string | null;
  state: string;
  expires_at: number;
  has_content: number;
}

interface RecipientRow {
  contact_id: string;
  email: string;
  name: string | null;
}

export async function prepareReply(
  deps: SendDeps,
  input: { parentId: string; text: string; idempotencyKey?: string },
): Promise<{ ok: true; prepared: PreparedSend } | ReplyRefusal> {
  const validated = validateReply(input.text);
  if (!validated.ok) {
    return { ok: false, reason: "invalid", refusal: validated.refusal };
  }
  if (!MESSAGE_ID_PATTERN.test(input.parentId)) {
    return UNAVAILABLE;
  }
  const now = deps.now?.() ?? Date.now();

  // The caller is the recipient of the parent: any other id, including one the caller sent, finds
  // no row. A read-once parent whose text was consumed still has an identity to answer (plan 10-05,
  // W3): has_content is true for it, the state and the validity are checked below like any parent.
  const parent = await deps.db
    .prepare(
      `SELECT id, sender_id, thread_id, state, expires_at, (ciphertext IS NOT NULL OR (read_once = 1 AND read_at IS NOT NULL)) AS has_content
         FROM message
        WHERE id = ?1 AND recipient_id = ?2`,
    )
    .bind(input.parentId, deps.senderId)
    .first<ParentRow>();
  if (!parent || parent.has_content === 0) {
    return UNAVAILABLE;
  }
  const state = effectiveState(parent, now);
  if (state === "delivered") {
    return { ok: false, reason: "not_accepted" };
  }
  if (state !== "accepted" && state !== "read") {
    return UNAVAILABLE;
  }

  // Both directed rows between the two people are active: a contact removed or blocked on either
  // side ends the reply, as it ends a send.
  const recipient = await deps.db
    .prepare(
      `SELECT c.id AS contact_id, u."email" AS email, u."name" AS name
         FROM contact c JOIN "user" u ON u."id" = c.contact_user_id
        WHERE c.owner_id = ?1 AND c.contact_user_id = ?2 AND c.status = 'active'
          AND EXISTS (SELECT 1 FROM contact r
                       WHERE r.owner_id = ?2 AND r.contact_user_id = ?1 AND r.status = 'active')`,
    )
    .bind(deps.senderId, parent.sender_id)
    .first<RecipientRow>();
  if (!recipient) {
    return UNAVAILABLE;
  }
  const label = safeLabel(recipient.name);

  const prepared = await prepareResolved(
    deps,
    {
      contactId: recipient.contact_id,
      userId: parent.sender_id,
      email: recipient.email,
      ...(label === undefined ? {} : { name: label }),
    },
    { kind: "reply", reply: { replyTo: parent.id, text: validated.text } },
    input.idempotencyKey,
    { parentId: parent.id, threadId: parent.thread_id ?? parent.id },
  );
  return prepared.ok ? prepared : { ok: false, reason: "conflict" };
}
