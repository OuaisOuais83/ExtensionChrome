// Shared helpers of the phase-4 suites (plan 04-03), extracted from read-tracer.test.ts (which keeps
// its own copies): a reader pair, an accepted message through the real tool and the web page,
// direct seeding for sizes and contents the tools refuse, a decoded tool call and the markers of an
// envelope. Test-only: nothing here is imported by src/.
import { env } from "cloudflare:workers";
import {
  type Brief,
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
} from "@relay/shared";
import { keyringFromEnv, seal } from "../../src/vault/vault.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
  sampleBrief,
  type ToolCall,
} from "./phase3.ts";
import { post } from "./signin.ts";

// Two named accounts with a connected Claude each and an active contact pair: a is the sender of
// the suite, b the reader.
export async function readerPair(
  prefix: string,
): Promise<{ a: ClaudeAccount; b: ClaudeAccount }> {
  const a = await accountWithClaude(`${prefix}-a`, "Alice Expéditrice");
  const b = await accountWithClaude(`${prefix}-b`, "Bruno Lecteur");
  await insertContactPair(a.id, b.id);
  return { a, b };
}

// A brief sent by a through send_message and accepted by b on the web page.
export async function acceptedMessage(
  a: ClaudeAccount,
  b: ClaudeAccount,
  brief: Record<string, string> = sampleBrief(),
): Promise<{ id: string; sha256: string }> {
  const sent = await callTool(a.token, "send_message", {
    to: b.email,
    ...brief,
  });
  if (sent.isError) {
    throw new Error(`send_message refused: ${sent.text}`);
  }
  const id = String(sent.structured?.messageId);
  const accepted = await post(
    `/messages/${id}/accepter`,
    {},
    { cookie: b.cookie },
  );
  if (accepted.status !== 303) {
    throw new Error(`accept answered ${accepted.status}`);
  }
  return { id, sha256: String(sent.structured?.sha256) };
}

function randomId22(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// The brief that seedAcceptedMessage stores for a title and a free body: the body sits in the
// context field, the other four are one letter. The canonical text of the test is derived from it.
export function seededBrief(title: string, body: string): Brief {
  return {
    title,
    objective: "o",
    context: body,
    decisions: "d",
    constraints: "c",
    openQuestions: "q",
  };
}

export function seededCanonical(title: string, body: string): string {
  return canonicalBriefMarkdown(seededBrief(title, body));
}

export interface SeedOptions {
  title: string;
  body: string;
  state?: "delivered" | "accepted" | "read" | "refused";
  createdAt?: number;
  expiresAt?: number;
}

// Test-only seeding: seals a brief with the Vault and inserts the message and its key rows
// directly, for sizes and contents that the send tool refuses (a 120 000-character body, hostile
// text above the field limits). The receipt columns are the real digest of the canonical text.
export async function seedAcceptedMessage(
  senderId: string,
  recipientId: string,
  options: SeedOptions,
): Promise<string> {
  const id = `msg_${randomId22()}`;
  const brief = seededBrief(options.title, options.body);
  const canonical = canonicalBriefMarkdown(brief);
  const digest = await briefDigest(canonical);
  const sealed = await seal(
    await keyringFromEnv(env),
    id,
    JSON.stringify({ v: CANON_VERSION, ...brief }),
  );
  const wrap = sealed.wraps[0];
  if (!wrap) {
    throw new Error("no wrap");
  }
  const state = options.state ?? "accepted";
  const createdAt = options.createdAt ?? Date.now();
  const decided = state === "delivered" ? null : createdAt + 1000;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO message (id, sender_id, recipient_id, idem_key, state, content_sha256,
              size_chars, size_bytes, canon_v, ciphertext, created_at, expires_at,
              accepted_at, refused_at, read_at, accepted_via)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)`,
    ).bind(
      id,
      senderId,
      recipientId,
      `seed-${randomId22()}`,
      state,
      digest.sha256,
      digest.sizeChars,
      digest.sizeBytes,
      CANON_VERSION,
      sealed.ciphertext.buffer.slice(
        sealed.ciphertext.byteOffset,
        sealed.ciphertext.byteOffset + sealed.ciphertext.byteLength,
      ),
      createdAt,
      options.expiresAt ?? createdAt + 30 * 24 * 3600 * 1000,
      state === "refused" || state === "delivered" ? null : decided,
      state === "refused" ? decided : null,
      state === "read" ? decided : null,
      state === "refused" || state === "delivered" ? null : "web",
    ),
    env.DB.prepare(
      `INSERT INTO message_key (message_id, kind, key_ref, wrapped, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5)`,
    ).bind(
      id,
      wrap.kind,
      wrap.keyRef,
      wrap.wrapped.buffer.slice(
        wrap.wrapped.byteOffset,
        wrap.wrapped.byteOffset + wrap.wrapped.byteLength,
      ),
      createdAt,
    ),
  ]);
  return id;
}

// The display name of an account as the sender-written text a hostile contact controls.
export async function setDisplayName(
  userId: string,
  name: string,
): Promise<void> {
  await env.DB.prepare('UPDATE "user" SET "name" = ?1 WHERE "id" = ?2')
    .bind(name, userId)
    .run();
}

export function openMessage(
  token: string,
  id: string,
  part?: number,
): Promise<ToolCall> {
  return callTool(
    token,
    "open_message",
    part === undefined ? { id } : { id, part },
  );
}

export interface Markers {
  nonce: string;
  // The text between the two marker lines, without the marker lines themselves.
  inside: string;
  // Everything before the begin marker line, and everything after the end marker line.
  before: string;
  after: string;
}

// Splits an envelope on its marker lines. Throws when the structure is not the one of the spec.
export function markersOf(text: string): Markers {
  const lines = text.split("\n");
  const begin = lines.findIndex((line) =>
    /^<<<DONNEES_NON_FIABLES_[A-Za-z0-9_-]{22} DEBUT>>>$/.test(line),
  );
  if (begin === -1) {
    throw new Error("no begin marker");
  }
  const nonce =
    /DONNEES_NON_FIABLES_([A-Za-z0-9_-]{22}) DEBUT/.exec(
      lines[begin] ?? "",
    )?.[1] ?? "";
  const end = lines.indexOf(`<<<DONNEES_NON_FIABLES_${nonce} FIN>>>`);
  if (end === -1) {
    throw new Error("no end marker");
  }
  return {
    nonce,
    inside: lines.slice(begin + 1, end).join("\n"),
    before: lines.slice(0, begin).join("\n"),
    after: lines.slice(end + 1).join("\n"),
  };
}

export interface TaintRow {
  tainted_until: number;
  set_at: number;
  source_sender_id: string | null;
}

export function taintOf(userId: string): Promise<TaintRow | null> {
  return env.DB.prepare(
    "SELECT tainted_until, set_at, source_sender_id FROM read_taint WHERE user_id = ?1",
  )
    .bind(userId)
    .first<TaintRow>();
}

export function pendingRows(
  userId: string,
): Promise<Record<string, unknown>[]> {
  return env.DB.prepare(
    "SELECT * FROM pending_send WHERE user_id = ?1 ORDER BY created_at, id",
  )
    .bind(userId)
    .all<Record<string, unknown>>()
    .then((result) => result.results);
}

// A serialised copy of whole tables (rows ordered by rowid), to prove that a call wrote nothing.
export async function tableSnapshot(tables: string[]): Promise<string> {
  const out: Record<string, unknown[]> = {};
  for (const table of tables) {
    const rows = await env.DB.prepare(
      `SELECT * FROM ${table} ORDER BY rowid`,
    ).all();
    out[table] = rows.results;
  }
  return JSON.stringify(out);
}
