// Shared helpers of the phase-8 suites (plan 08-02): a reply pair (a wrote a brief that b accepted),
// the keyring of the test environment, the stored link columns of a message and the candidate of a
// contact row. Test-only: nothing here is imported by src/.
import { env } from "cloudflare:workers";
import type { ContactCandidate } from "../../src/core/resolve-contact.ts";
import { type Keyring, keyringFromEnv } from "../../src/vault/vault.ts";
import { type ClaudeAccount, callTool, type ToolCall } from "./phase3.ts";
import { acceptedMessage, openMessage, readerPair } from "./phase4.ts";
import { post } from "./signin.ts";

// a (Alice) sent a brief to b (Bruno) who accepted it: b may now reply to a.
export async function replyPair(
  prefix: string,
): Promise<{ a: ClaudeAccount; b: ClaudeAccount; parentId: string }> {
  const { a, b } = await readerPair(prefix);
  const { id } = await acceptedMessage(a, b);
  return { a, b, parentId: id };
}

export function ringOf(): Promise<Keyring> {
  return keyringFromEnv(env);
}

export interface MessageThreadRow {
  reply_to_id: string | null;
  thread_id: string | null;
  canon_v: number;
}

export function messageThreadRow(id: string): Promise<MessageThreadRow | null> {
  return env.DB.prepare(
    "SELECT reply_to_id, thread_id, canon_v FROM message WHERE id = ?1",
  )
    .bind(id)
    .first<MessageThreadRow>();
}

// The candidate a send from `owner` to `other` resolves to: the owner's contact row.
export async function candidateOf(
  owner: ClaudeAccount,
  other: ClaudeAccount,
): Promise<ContactCandidate> {
  const row = await env.DB.prepare(
    "SELECT id FROM contact WHERE owner_id = ?1 AND contact_user_id = ?2",
  )
    .bind(owner.id, other.id)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("no contact row");
  }
  return {
    contactId: row.id,
    userId: other.id,
    email: other.email,
  };
}

// One reply_to_message call of `b` on the message `parentId`: the answer as the tool gave it.
export function replyOnce(
  b: ClaudeAccount,
  parentId: string,
  text: string,
  extra: Record<string, unknown> = {},
): Promise<ToolCall> {
  return callTool(b.token, "reply_to_message", {
    message_id: parentId,
    text,
    ...extra,
  });
}

// A reply that b's Claude could only ask for after reading: b opens the parent (the read window
// opens, so the next send is held for the web), then asks to reply. Returns the call and the id of
// the held request. Throws when the reply was not held, so a test never goes on with a reply that
// left.
export async function heldReply(
  b: ClaudeAccount,
  parentId: string,
  text: string,
): Promise<{ call: ToolCall; pendingId: string }> {
  const read = await openMessage(b.token, parentId);
  if (read.isError) {
    throw new Error(`open_message refused: ${read.text}`);
  }
  const call = await replyOnce(b, parentId, text);
  if (call.structured?.status !== "pending") {
    throw new Error(`reply not held: ${call.text}`);
  }
  const pendingId = String(call.structured?.confirmationUrl).split("/").pop();
  return { call, pendingId: String(pendingId) };
}

// A reply that left (quick task M1): every reply_to_message call is held for the web, so the reply
// of a suite that needs a sent one is asked by b's Claude, then confirmed by b on /confirmer/:id,
// the only path that makes a reply leave. Returns the held call, the request id and the id of the
// message the confirmation created. Throws when the reply was not held or not sent.
export async function sentReply(
  b: ClaudeAccount,
  parentId: string,
  text: string,
  extra: Record<string, unknown> = {},
): Promise<{ call: ToolCall; pendingId: string; messageId: string }> {
  const call = await replyOnce(b, parentId, text, extra);
  if (call.structured?.status !== "pending") {
    throw new Error(`reply not held: ${call.text}`);
  }
  const pendingId = String(
    String(call.structured?.confirmationUrl).split("/").pop(),
  );
  const confirmed = await post(
    `/confirmer/${pendingId}/envoyer`,
    {},
    { cookie: b.cookie },
  );
  if (confirmed.status !== 303) {
    throw new Error(`confirmation answered ${confirmed.status}`);
  }
  const row = await env.DB.prepare(
    "SELECT status, message_id FROM pending_send WHERE id = ?1",
  )
    .bind(pendingId)
    .first<{ status: string; message_id: string | null }>();
  if (row?.status !== "confirmed" || !row.message_id) {
    throw new Error(`reply not sent: ${row?.status}`);
  }
  return { call, pendingId, messageId: row.message_id };
}
