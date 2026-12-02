// Shared helpers of the phase-8 suites (plan 08-02): a reply pair (a wrote a brief that b accepted),
// the keyring of the test environment, the stored link columns of a message and the candidate of a
// contact row. Test-only: nothing here is imported by src/.
import { env } from "cloudflare:workers";
import type { ContactCandidate } from "../../src/core/resolve-contact.ts";
import { type Keyring, keyringFromEnv } from "../../src/vault/vault.ts";
import type { ClaudeAccount } from "./phase3.ts";
import { acceptedMessage, readerPair } from "./phase4.ts";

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
