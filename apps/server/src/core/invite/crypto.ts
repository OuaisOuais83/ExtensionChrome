// Pure derivations of the invitation (plan 06-02, decisions P2, P3 and P4). No D1, no network.
//
// What is stored for an invitation: the SHA-256 of the link token, the SHA-256 of the backup code,
// a keyed HMAC of the invited address and a masked hint (first character, "***@", domain).
// What is never stored: the link token, the backup code, the clear invited address. The token and
// the code are re-derived from the invitation id and the link epoch with the link key whenever the
// sender's share page needs to show them again; the address is typed once and kept only inside the
// Vault-sealed payload of a held send.
//
// This module signs and hashes (WebCrypto HMAC-SHA-256, digest) and draws random bytes. It never
// encrypts: sealing and opening content stay a monopoly of the Vault.
import { z } from "zod";

// 40 lowercase hexadecimal characters (160 bits): the path segment of /i/<token>.
export const INVITE_TOKEN_PATTERN = /^[0-9a-f]{40}$/;
// 32 lowercase hexadecimal characters: an invitation id, the path segment of /partager/<id> and
// /premiers-pas/<id>. Not secret.
export const INVITE_ID_PATTERN = /^[0-9a-f]{32}$/;
// The normalised backup code: 12 characters of the Crockford alphabet (no I, L, O or U).
export const INVITE_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{12}$/;

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 12;
const MAX_ADDRESS_LENGTH = 254;
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;

const encoder = new TextEncoder();
const addressSchema = z.email();

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function hmacBytes(
  secret: Uint8Array,
  label: string,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    secret.buffer.slice(
      secret.byteOffset,
      secret.byteOffset + secret.byteLength,
    ) as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(label)),
  );
}

export interface InviteKeys {
  linkKey: Uint8Array;
  piiKey: Uint8Array;
}

// Two independent sub-keys of INVITATION_SECRET (labels link-key and pii-key): one derives the
// token and the code, the other keys the address HMAC. An empty secret is a configuration error.
export async function inviteKeys(secret: string): Promise<InviteKeys> {
  if (secret.length === 0) {
    throw new Error("invitation_secret_missing");
  }
  const root = encoder.encode(secret);
  return {
    linkKey: await hmacBytes(root, "link-key"),
    piiKey: await hmacBytes(root, "pii-key"),
  };
}

// 12 characters of 5 bits each (60 bits) read straight from the digest: no modulo, no bias.
function crockford12(bytes: Uint8Array): string {
  let out = "";
  let accumulator = 0;
  let bits = 0;
  for (const byte of bytes) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5 && out.length < CODE_LENGTH) {
      out += CROCKFORD[(accumulator >>> (bits - 5)) & 31];
      bits -= 5;
    }
    accumulator &= (1 << bits) - 1;
    if (out.length === CODE_LENGTH) {
      break;
    }
  }
  return out;
}

// Decision P3: the token is the first 20 bytes of HMAC(linkKey, "invite-link:v1:" + id + ":" +
// epoch) as 40 hex characters; the code takes 12 Crockford characters from a different label.
export async function deriveLink(
  linkKey: Uint8Array,
  invitationId: string,
  epoch: number,
): Promise<{ token: string; code: string }> {
  const tokenBytes = await hmacBytes(
    linkKey,
    `invite-link:v1:${invitationId}:${epoch}`,
  );
  const codeBytes = await hmacBytes(
    linkKey,
    `invite-code:v1:${invitationId}:${epoch}`,
  );
  return {
    token: toHex(tokenBytes.subarray(0, 20)),
    code: crockford12(codeBytes.subarray(0, 8)),
  };
}

export async function sha256Hex(text: string): Promise<string> {
  return toHex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))),
  );
}

// Decision P4: trim and lower case, nothing else. Dots and +tags are kept; the same function
// serves the HMAC at creation, the typed proof and the session address.
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

// The normalised address, or null when the value is not an acceptable invited address (D68):
// ASCII only (no IDN, no look-alike), at most 254 characters, and a valid e-mail for zod.
export function isAcceptableAddress(value: string): string | null {
  const normalised = normalizeEmail(value);
  if (
    normalised.length === 0 ||
    normalised.length > MAX_ADDRESS_LENGTH ||
    !PRINTABLE_ASCII.test(normalised)
  ) {
    return null;
  }
  return addressSchema.safeParse(normalised).success ? normalised : null;
}

// Keyed digest of the normalised address (label invitee:v1:): reproducible with the secret only,
// so equality can be tested without ever keeping the address.
export async function addressHmac(
  piiKey: Uint8Array,
  email: string,
): Promise<string> {
  return toHex(await hmacBytes(piiKey, `invitee:v1:${normalizeEmail(email)}`));
}

// Keyed digest of a client address for the per-IP buckets (label ip:): 32 hex characters, so the
// rate_bucket table never holds an address and an address cannot be rebuilt from it.
export async function ipBucketDigest(
  piiKey: Uint8Array,
  address: string,
): Promise<string> {
  return toHex(await hmacBytes(piiKey, `ip:${address}`)).slice(0, 32);
}

// « p***@domaine »: first character and domain, shown only to the sender and purged with the row.
export function maskEmail(email: string): string {
  const normalised = normalizeEmail(email);
  const at = normalised.lastIndexOf("@");
  if (at < 1) {
    return "***";
  }
  return `${normalised.slice(0, 1)}***@${normalised.slice(at + 1)}`;
}

// What a person typed or dictated, to the stored form: upper case, separators removed, I and L
// read as 1, O as 0. Anything else outside the alphabet (U included) or another length is null.
export function normalizeCode(value: string): string | null {
  const cleaned = value
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0");
  return INVITE_CODE_PATTERN.test(cleaned) ? cleaned : null;
}

// ABCDEFGHJKMN -> ABCD-EFGH-JKMN
export function formatCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}`;
}

// 128 random bits as 32 lowercase hex characters. Not secret.
export function newInvitationId(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(16)));
}

// The phase-3 message id formula family (send-message.ts derives `msg_` + the first 22 base64url
// characters of SHA-256("relay/msg/v1|" + sender + "|" + key)); the invitation path uses the key
// "invite:" + invitation id, so the id is known before the message row exists and a replay of the
// same invitation derives the same id. The phase-3 helper is private to send-message.ts, so the
// formula is reproduced here and pinned by a test.
export async function invitationMessageId(
  senderId: string,
  invitationId: string,
): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      encoder.encode(`relay/msg/v1|${senderId}|invite:${invitationId}`),
    ),
  );
  return `msg_${toBase64Url(digest).slice(0, 22)}`;
}
