// Shared helpers of the phase-3 suites (plan 03-03): two named accounts with a connected Claude,
// an active contact pair, a tool call that decodes the answer, a sample brief, an independent
// SHA-256 and table counters. Extracted from send-tracer.test.ts, which keeps its own copies.
import { env } from "cloudflare:workers";
import {
  connectAndGetToken,
  mcpRpc,
  type RpcBody,
  signInTestUser,
} from "./oauth-flow.ts";
import { freshEmail } from "./signin.ts";

export interface ClaudeAccount {
  id: string;
  email: string;
  name: string;
  cookie: string;
  token: string;
}

// A named account (cookie) with a connected Claude (access token). One call per account: the
// OAuth flow behind connectAndGetToken is the slow part of a test file.
export async function accountWithClaude(
  prefix: string,
  name = "Personne Test",
): Promise<ClaudeAccount> {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, name);
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  const { accessToken } = await connectAndGetToken({ email });
  return { id: row.id, email, name, cookie, token: accessToken };
}

function randomId22(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// Both directions of an active contact, the state of two confirmed people (phase-3 invitations
// create these rows in 03-05). Returns the contact id each side owns.
export async function insertContactPair(
  aId: string,
  bId: string,
): Promise<{ aToB: string; bToA: string }> {
  const aToB = `ct_${randomId22()}`;
  const bToA = `ct_${randomId22()}`;
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO contact (id, owner_id, contact_user_id, status, created_at)
       VALUES (?1, ?2, ?3, 'active', ?4)`,
    ).bind(aToB, aId, bId, now),
    env.DB.prepare(
      `INSERT INTO contact (id, owner_id, contact_user_id, status, created_at)
       VALUES (?1, ?2, ?3, 'active', ?4)`,
    ).bind(bToA, bId, aId, now),
  ]);
  return { aToB, bToA };
}

export interface ToolCall {
  // True for an isError result and for a protocol-level error alike.
  isError: boolean;
  // All content blocks joined by a newline.
  text: string;
  // The text of each content block, in order (the count line of phase 04.1 is the last one).
  blocks: string[];
  // biome-ignore lint/suspicious/noExplicitAny: test helper over untyped structured content
  structured: Record<string, any> | undefined;
  raw: RpcBody | undefined;
}

// One tools/call through the real /mcp endpoint (protocol 2025-06-18, the revision the hosted
// Claude surfaces still open with).
export async function callTool(
  token: string,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolCall> {
  const response = await mcpRpc(
    token,
    {
      jsonrpc: "2.0",
      id: 31,
      method: "tools/call",
      params: { name, arguments: args },
    },
    { protocolVersion: "2025-06-18" },
  );
  const body = response.body;
  const result = body?.result as
    | {
        isError?: boolean;
        content?: { type: string; text: string }[];
        // biome-ignore lint/suspicious/noExplicitAny: untyped structured content
        structuredContent?: Record<string, any>;
      }
    | undefined;
  if (!result) {
    const message = String(body?.error?.message ?? "");
    return {
      isError: true,
      text: message,
      blocks: [message],
      structured: undefined,
      raw: body,
    };
  }
  return {
    isError: result.isError === true,
    text: (result.content ?? []).map((item) => item.text).join("\n"),
    blocks: (result.content ?? []).map((item) => item.text),
    structured: result.structuredContent,
    raw: body,
  };
}

// The six tool arguments of a valid brief. With a canary, every field carries it so that a
// leak into an error text or a log line is visible whatever the field.
export function sampleBrief(canary = ""): Record<string, string> {
  const tag = canary ? ` ${canary}` : "";
  return {
    title: `Lancement du site${tag}`,
    objective: `Mettre en ligne la page d'accueil${tag}`,
    context: `Le client attend une première version.\nLe budget est fixé${tag}`,
    decisions: `Hébergement statique choisi${tag}`,
    constraints: `Livraison avant vendredi${tag}`,
    open_questions: `Quel nom de domaine ?${tag}`,
  };
}

// An independent SHA-256 (WebCrypto directly, not the shared briefDigest), lowercase hex.
export async function sha256Hex(text: string): Promise<string> {
  const hash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
  );
  let out = "";
  for (const byte of hash) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

// SELECT count(*) with an optional WHERE written by the test (never by a user).
export async function countRows(
  table: string,
  where = "",
  binds: unknown[] = [],
): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT count(*) AS n FROM ${table}${where ? ` WHERE ${where}` : ""}`,
  )
    .bind(...binds)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
