// The account side of a connected Claude: what a grant stores (PLAT-04), how the consent page
// proves which account it named, and how a tool resolves the account at call time.
//
// OAUTH_KV is a global store (not restrictable to the EU), so a grant carries an opaque Better
// Auth user id and a class of client, never an e-mail or a name. The e-mail and the display name
// are read from the EU D1 `user` table when a tool runs.
import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { z } from "zod";
import { ASSISTANT_KINDS, type AssistantKind } from "../oauth/assistant.ts";

const encoder = new TextEncoder();

const MIN_SECRET_LENGTH = 32;
const PROOF_LABEL = "relay:consent-proof:v1";
const CLIENT_NAME_MAX = 64;

// Better Auth ids are random alphanumeric strings. The pattern is deliberately an alphabet and
// not a length lock; an "@" can never match, so an e-mail cannot pass for an id.
const USER_ID = /^[A-Za-z0-9_-]{8,64}$/;

// The only props shape ever written or read: strict, so an e-mail or any other personal datum
// added by mistake fails at write time (completeAuthorization) and at read time (/mcp).
export const AccountPropsSchema = z.strictObject({
  userId: z.string().regex(USER_ID),
  authorizedAt: z.iso.datetime(),
  // Phase 11 (G3): the assistant the grant was given to, a label read by pages, model-facing words
  // and the log enum, never a permission. Absent = written before phase 11, rendered as today.
  assistant: z.enum(ASSISTANT_KINDS).optional(),
});

export type AccountProps = z.infer<typeof AccountPropsSchema>;

// The age of a grant, read by the token-exchange callback only (phase-11 review F4, rollback
// availability). Not strict on purpose: props written by a later build (a new key, a kind this
// build does not know) must still prove their age, because a refusal there answers invalid_grant
// and the library then deletes the grant. Unknown keys are ignored, never kept: nothing else of
// the props is read through this schema.
export const GrantAgeSchema = z.object({
  authorizedAt: z.iso.datetime(),
});

// Grant metadata is stored unencrypted in KV: only client-supplied naming and a class.
export const GrantMetadataSchema = z.strictObject({
  v: z.literal(1),
  client: z.string().min(1).max(CLIENT_NAME_MAX),
  domain: z.string().min(1).max(253).optional(),
  surface: z.enum(["hosted", "local"]),
  // Phase 11 (G3): same optional label as the props, written for every kind (Claude's included
  // since the phase-11 review, F3). Absent = written before phase 11: a local grant keeps today's
  // line, a hosted one reads as Claude only from a Claude domain (src/oauth/grants.ts).
  assistant: z.enum(ASSISTANT_KINDS).optional(),
});

export type GrantMetadata = z.infer<typeof GrantMetadataSchema>;

// Cut at 64 UTF-16 units without leaving half of a surrogate pair behind.
function cutClientName(name: string): string {
  let cut = name.slice(0, CLIENT_NAME_MAX);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) {
    cut = cut.slice(0, -1);
  }
  return cut.trim() === "" ? "Application" : cut;
}

// The kind is optional so a call without it still writes the shape of a grant given before
// phase 11; the consent approval always passes it (11-02).
export function grantMetadataFor(
  details: ConsentDescription,
  assistant?: AssistantKind,
): GrantMetadata {
  return GrantMetadataSchema.parse({
    v: 1,
    client: cutClientName(details.clientName),
    ...(details.clientDomain ? { domain: details.clientDomain } : {}),
    surface: details.redirectIsLoopback ? "local" : "hosted",
    ...(assistant === undefined ? {} : { assistant }),
  });
}

export interface ResolvedAccount {
  userId: string;
  name: string;
  email: string;
}

// One prepared statement; the numbered placeholder is the D1 style of the project.
export async function resolveAccount(
  db: D1Database,
  userId: string,
): Promise<ResolvedAccount | null> {
  const row = await db
    .prepare('SELECT "id", "name", "email" FROM "user" WHERE "id" = ?1')
    .bind(userId)
    .first<{ id: string; name: string | null; email: string }>();
  if (!row) {
    return null;
  }
  return { userId: row.id, name: row.name ?? "", email: row.email };
}

function toBase64Url(buffer: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(buffer)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function hmac(key: BufferSource, message: string): Promise<ArrayBuffer> {
  const imported = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", imported, encoder.encode(message));
}

// A sub-key of BETTER_AUTH_SECRET over a fixed label: no new secret to manage, and the proof
// key is useless anywhere else the secret is used. Fails closed on a short secret.
async function proofKey(secret: string): Promise<ArrayBuffer> {
  if (typeof secret !== "string" || secret.length < MIN_SECRET_LENGTH) {
    throw new Error("auth_secret_missing");
  }
  return hmac(encoder.encode(secret), PROOF_LABEL);
}

// Binds the consent handle to the account the page named (research Pattern 4).
export async function signAccountProof(
  secret: string,
  handle: string,
  userId: string,
): Promise<string> {
  const key = await proofKey(secret);
  return toBase64Url(await hmac(key, `${handle}:${userId}`));
}

// Both sides are hashed first, so the comparison is constant-time whatever their lengths.
export async function verifyAccountProof(
  secret: string,
  handle: string,
  userId: string,
  proof: string,
): Promise<boolean> {
  let expected: string;
  try {
    expected = await signAccountProof(secret, handle, userId);
  } catch {
    return false;
  }
  const [given, wanted] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(proof)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(given, wanted);
}
