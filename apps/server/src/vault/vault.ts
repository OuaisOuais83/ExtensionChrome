// The Vault: the only module that calls the WebCrypto encrypt and decrypt functions on content.
// Everything else handles { ciphertext, wraps } and never a key.
//
// Envelope encryption: a fresh AES-256-GCM data key per message encrypts the brief; that data
// key is wrapped under the master key of the keyring (kind "kms") and the wrap is stored in
// message_key. Both the content and the wrap are bound to the message id by their additional
// authenticated data, so neither can be moved to another message.
//
// Honest limit: the server holds the master key, so it can decrypt. This is encryption at rest
// with a key per message, not a guarantee against the server (research Pattern 4).
import { z } from "zod";

const CONTENT_AAD = "relay/content/v1";
const WRAP_AAD = "relay/wrap/v1";
const TICKET_PREFIX = "relay/ticket/v1";
const KMS_KIND = "kms";
const IV_BYTES = 12;
const KEY_BYTES = 32;
// D1 refuses a value of about 2 MB; the brief is capped far below, this is a backstop.
const MAX_CIPHERTEXT_BYTES = 1_000_000;

const KEY_ID = /^[a-z0-9]{1,16}$/;

export const KeyringSchema = z
  .strictObject({
    current: z.string().regex(KEY_ID),
    keys: z.record(z.string().regex(KEY_ID), z.base64url().length(43)),
  })
  .refine((ring) => Object.hasOwn(ring.keys, ring.current));

export interface Keyring {
  current: string;
  keks: Map<string, CryptoKey>;
  // The same raw keys as non-extractable HKDF base keys (deriveKey only): the display tickets
  // of 03-06 derive their own AES key from them, so a ticket key is never a wrapping key.
  hkdf: Map<string, CryptoKey>;
}

export interface KeyWrap {
  kind: "kms";
  keyRef: string;
  wrapped: Uint8Array;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });

function fromBase64Url(value: string): Uint8Array {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function concat(first: Uint8Array, second: Uint8Array): Uint8Array {
  const out = new Uint8Array(first.length + second.length);
  out.set(first, 0);
  out.set(second, first.length);
  return out;
}

// Never carries the input: a malformed secret must not reach a log line or an error text.
export async function parseKeyring(raw: string | undefined): Promise<Keyring> {
  try {
    if (typeof raw !== "string" || raw === "") {
      throw new Error("empty");
    }
    const ring = KeyringSchema.parse(JSON.parse(raw));
    const keks = new Map<string, CryptoKey>();
    const hkdf = new Map<string, CryptoKey>();
    for (const [id, encoded] of Object.entries(ring.keys)) {
      const bytes = fromBase64Url(encoded);
      if (bytes.length !== KEY_BYTES) {
        throw new Error("length");
      }
      keks.set(
        id,
        await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
          "encrypt",
          "decrypt",
        ]),
      );
      hkdf.set(
        id,
        await crypto.subtle.importKey("raw", bytes, "HKDF", false, [
          "deriveKey",
        ]),
      );
      bytes.fill(0);
    }
    return { current: ring.current, keks, hkdf };
  } catch {
    throw new Error("vault_keyring_invalid");
  }
}

// Parsed once per isolate for a given secret value; a failure is not cached.
let cached: { raw: string | undefined; ring: Promise<Keyring> } | undefined;

export function keyringFromEnv(
  env: Pick<Env, "VAULT_KEYRING">,
): Promise<Keyring> {
  const raw = env.VAULT_KEYRING;
  if (cached && cached.raw === raw) {
    return cached.ring;
  }
  const ring = parseKeyring(raw);
  const entry = { raw, ring };
  cached = entry;
  ring.catch(() => {
    if (cached === entry) {
      cached = undefined;
    }
  });
  return ring;
}

function contentAad(messageId: string): Uint8Array {
  return encoder.encode(`${CONTENT_AAD}|${messageId}`);
}

function wrapAad(messageId: string, keyRef: string): Uint8Array {
  return encoder.encode(`${WRAP_AAD}|${messageId}|${KMS_KIND}|${keyRef}`);
}

export interface Sealed {
  ciphertext: Uint8Array;
  wraps: KeyWrap[];
}

export async function seal(
  ring: Keyring,
  messageId: string,
  plaintext: string,
): Promise<Sealed> {
  const kek = ring.keks.get(ring.current);
  if (!kek) {
    throw new Error("vault_keyring_invalid");
  }
  const dataKey = crypto.getRandomValues(new Uint8Array(KEY_BYTES));
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      dataKey,
      "AES-GCM",
      false,
      ["encrypt"],
    );
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const encrypted = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: contentAad(messageId) },
        key,
        encoder.encode(plaintext),
      ),
    );
    const ciphertext = concat(iv, encrypted);
    if (ciphertext.length > MAX_CIPHERTEXT_BYTES) {
      throw new Error("vault_too_large");
    }
    const wrapIv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const wrapped = concat(
      wrapIv,
      new Uint8Array(
        await crypto.subtle.encrypt(
          {
            name: "AES-GCM",
            iv: wrapIv,
            additionalData: wrapAad(messageId, ring.current),
          },
          kek,
          dataKey,
        ),
      ),
    );
    return {
      ciphertext,
      wraps: [{ kind: KMS_KIND, keyRef: ring.current, wrapped }],
    };
  } finally {
    dataKey.fill(0);
  }
}

// Uses the first kms wrap whose key is still in the ring. Any decryption failure is reported
// with a fixed code and never with the content.
export async function open(
  ring: Keyring,
  messageId: string,
  ciphertext: Uint8Array,
  wraps: readonly KeyWrap[],
): Promise<string> {
  const wrap = wraps.find(
    (candidate) =>
      candidate.kind === KMS_KIND && ring.keks.has(candidate.keyRef),
  );
  const kek = wrap ? ring.keks.get(wrap.keyRef) : undefined;
  if (!wrap || !kek) {
    throw new Error("vault_no_usable_wrap");
  }
  let dataKey: Uint8Array | undefined;
  try {
    const wrapIv = wrap.wrapped.slice(0, IV_BYTES);
    dataKey = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: wrapIv,
          additionalData: wrapAad(messageId, wrap.keyRef),
        },
        kek,
        wrap.wrapped.slice(IV_BYTES),
      ),
    );
    const key = await crypto.subtle.importKey(
      "raw",
      dataKey,
      "AES-GCM",
      false,
      ["decrypt"],
    );
    const clear = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: ciphertext.slice(0, IV_BYTES),
        additionalData: contentAad(messageId),
      },
      key,
      ciphertext.slice(IV_BYTES),
    );
    return decoder.decode(clear);
  } catch {
    throw new Error("vault_open_failed");
  } finally {
    dataKey?.fill(0);
  }
}

// Key rotation: the data key of a message is unwrapped with the key its wrap names and wrapped
// again under the current key of the ring. The content is never decrypted and the ciphertext is
// not touched. The new wrap binds the message id and the NEW key reference, so a wrap cannot be
// relabelled or moved. A wrap whose key is not in the ring is reported as vault_no_usable_wrap
// (the caller counts it as orphaned and leaves it as it is).
export async function rewrapKey(
  ring: Keyring,
  messageId: string,
  wrap: KeyWrap,
): Promise<KeyWrap> {
  const from = wrap.kind === KMS_KIND ? ring.keks.get(wrap.keyRef) : undefined;
  if (!from) {
    throw new Error("vault_no_usable_wrap");
  }
  const to = ring.keks.get(ring.current);
  if (!to) {
    throw new Error("vault_keyring_invalid");
  }
  let dataKey: Uint8Array | undefined;
  try {
    dataKey = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: wrap.wrapped.slice(0, IV_BYTES),
          additionalData: wrapAad(messageId, wrap.keyRef),
        },
        from,
        wrap.wrapped.slice(IV_BYTES),
      ),
    );
    const wrapIv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const wrapped = concat(
      wrapIv,
      new Uint8Array(
        await crypto.subtle.encrypt(
          {
            name: "AES-GCM",
            iv: wrapIv,
            additionalData: wrapAad(messageId, ring.current),
          },
          to,
          dataKey,
        ),
      ),
    );
    return { kind: KMS_KIND, keyRef: ring.current, wrapped };
  } catch {
    throw new Error("vault_open_failed");
  } finally {
    dataKey?.fill(0);
  }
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

const TICKET_PATTERN = /^([a-z0-9]{1,16})\.([A-Za-z0-9_-]{20,400})$/;

// A short-lived value that carries a secret between a POST and the page it redirects to (03-06:
// the raw invitation link). The key is derived with HKDF-SHA256 from the keyring key of the
// current kid, one key per purpose; the additional data binds the purpose and the person the
// ticket is for, so it opens for nobody else. The ticket expires by the time written in its
// payload by the caller, and it is consumed by the caller's own conditional UPDATE.
async function ticketKey(
  base: CryptoKey,
  purpose: string,
  usage: "encrypt" | "decrypt",
): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(0),
      info: encoder.encode(`${TICKET_PREFIX}|${purpose}`),
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

function ticketAad(purpose: string, bindTo: string): Uint8Array {
  return encoder.encode(`${TICKET_PREFIX}|${purpose}|${bindTo}`);
}

export async function sealTicket(
  ring: Keyring,
  purpose: string,
  bindTo: string,
  payload: string,
): Promise<string> {
  const base = ring.hkdf.get(ring.current);
  if (!base) {
    throw new Error("vault_keyring_invalid");
  }
  const key = await ticketKey(base, purpose, "encrypt");
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: ticketAad(purpose, bindTo) },
      key,
      encoder.encode(payload),
    ),
  );
  return `${ring.current}.${toBase64Url(concat(iv, encrypted))}`;
}

// Null for a malformed value, an unknown kid, another purpose, another person or any
// decryption failure. Never throws to the caller and never logs.
export async function openTicket(
  ring: Keyring,
  purpose: string,
  bindTo: string,
  ticket: string,
): Promise<string | null> {
  try {
    const match = TICKET_PATTERN.exec(ticket);
    const base = match?.[1] ? ring.hkdf.get(match[1]) : undefined;
    if (!match?.[2] || !base) {
      return null;
    }
    const bytes = fromBase64Url(match[2]);
    if (bytes.length <= IV_BYTES) {
      return null;
    }
    const key = await ticketKey(base, purpose, "decrypt");
    const clear = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: bytes.slice(0, IV_BYTES),
        additionalData: ticketAad(purpose, bindTo),
      },
      key,
      bytes.slice(IV_BYTES),
    );
    return decoder.decode(clear);
  } catch {
    return null;
  }
}
