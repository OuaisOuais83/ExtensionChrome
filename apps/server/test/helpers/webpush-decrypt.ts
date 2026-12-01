// Test oracle for Web Push (plan 04.1-04): an independent RFC 8291 / RFC 8188 decryptor and an
// RFC 8292 VAPID verifier, written from the RFCs with WebCrypto only. It must never import the
// library under test (@block65/webcrypto-web-push): a round trip through the library's own code
// could agree with itself and still be wrong. It is proven on the RFC 8291 Appendix A vector
// (push-crypto.test.ts) before it judges anything the library produces.

const encoder = new TextEncoder();

export function b64uEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function b64uDecode(text: string): Uint8Array<ArrayBuffer> {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function hmac(
  key: Uint8Array,
  data: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const imported = await crypto.subtle.importKey(
    "raw",
    key as Uint8Array<ArrayBuffer>,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(
    await crypto.subtle.sign("HMAC", imported, data as Uint8Array<ArrayBuffer>),
  );
}

export interface BrowserKeys {
  /** base64url of the raw 65-byte uncompressed public point, as PushSubscription.toJSON() gives it */
  p256dh: string;
  /** base64url of the 16-byte authentication secret */
  auth: string;
  privateKey: CryptoKey;
  publicRaw: Uint8Array<ArrayBuffer>;
  authRaw: Uint8Array<ArrayBuffer>;
}

/** A fresh browser-side key set: what pushManager.subscribe() would hold. */
export async function newBrowserKeys(): Promise<BrowserKeys> {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  )) as CryptoKeyPair;
  const publicRaw = new Uint8Array(
    (await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer,
  );
  const authRaw = crypto.getRandomValues(new Uint8Array(16));
  return {
    p256dh: b64uEncode(publicRaw),
    auth: b64uEncode(authRaw),
    privateKey: pair.privateKey,
    publicRaw,
    authRaw,
  };
}

/** Imports a receiver private key given as the raw 32-byte scalar (base64url) and its public point. */
export async function importReceiverKey(
  privateB64u: string,
  publicRaw: Uint8Array,
): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: privateB64u,
      x: b64uEncode(publicRaw.slice(1, 33)),
      y: b64uEncode(publicRaw.slice(33, 65)),
    },
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveBits"],
  );
}

export interface DecryptInput {
  body: Uint8Array;
  privateKey: CryptoKey;
  publicRaw: Uint8Array;
  authRaw: Uint8Array;
}

/**
 * RFC 8291 section 3.4 with the RFC 8188 header: salt(16) | rs(4) | idlen(1) | key id (the sender
 * public point) | one AES-128-GCM record. The padding delimiter is 0x02 (last record), the bytes
 * after it are zeros.
 */
export async function decryptWebPush(
  input: DecryptInput,
): Promise<Uint8Array<ArrayBuffer>> {
  const { body, privateKey, publicRaw, authRaw } = input;
  if (body.length < 21 + 65 + 17) {
    throw new Error("body too short");
  }
  const salt = body.slice(0, 16);
  const idLength = body[20] ?? 0;
  if (idLength !== 65) {
    throw new Error("key id is not a 65-byte point");
  }
  const asPublic = body.slice(21, 21 + idLength);
  const record = body.slice(21 + idLength);

  const senderKey = await crypto.subtle.importKey(
    "raw",
    asPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      // the runtime key is `public`; the Workers typings spell it `$public`
      {
        name: "ECDH",
        public: senderKey,
      } as unknown as SubtleCryptoDeriveKeyAlgorithm,
      privateKey,
      256,
    ),
  );
  const prkKey = await hmac(authRaw, ecdhSecret);
  const keyInfo = concat(
    encoder.encode("WebPush: info"),
    new Uint8Array([0]),
    publicRaw,
    asPublic,
  );
  const ikm = await hmac(prkKey, concat(keyInfo, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (
    await hmac(
      prk,
      concat(
        encoder.encode("Content-Encoding: aes128gcm"),
        new Uint8Array([0, 1]),
      ),
    )
  ).slice(0, 16);
  const nonce = (
    await hmac(
      prk,
      concat(encoder.encode("Content-Encoding: nonce"), new Uint8Array([0, 1])),
    )
  ).slice(0, 12);

  const cekKey = await crypto.subtle.importKey(
    "raw",
    cek,
    { name: "AES-GCM" },
    false,
    ["decrypt"],
  );
  const padded = new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, cekKey, record),
  );
  let end = padded.length;
  while (end > 0 && padded[end - 1] === 0) {
    end -= 1;
  }
  if (end === 0 || padded[end - 1] !== 0x02) {
    throw new Error("padding delimiter 0x02 not found");
  }
  return padded.slice(0, end - 1);
}

export interface VapidClaims {
  aud: string;
  exp: number;
  sub: string;
  iat?: number;
}

/**
 * RFC 8292: the header is `vapid t=<jwt>, k=<public key>`. Verifies the ES256 signature (raw r|s)
 * with the given VAPID public key and returns the claims; throws on any mismatch.
 */
export async function verifyVapidAuthorization(
  header: string,
  publicKeyB64u: string,
): Promise<VapidClaims> {
  const match =
    /^vapid t=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+), k=([A-Za-z0-9_-]+)$/.exec(
      header,
    );
  if (!match) {
    throw new Error("not a vapid authorization header");
  }
  const [, jwt = "", k = ""] = match;
  if (k !== publicKeyB64u) {
    throw new Error("k does not match the VAPID public key");
  }
  const [head = "", payload = "", signature = ""] = jwt.split(".");
  const decoded = JSON.parse(new TextDecoder().decode(b64uDecode(head))) as {
    typ?: string;
    alg?: string;
  };
  if (decoded.alg !== "ES256" || decoded.typ !== "JWT") {
    throw new Error("unexpected JWT header");
  }
  const publicKey = await crypto.subtle.importKey(
    "raw",
    b64uDecode(publicKeyB64u),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    publicKey,
    b64uDecode(signature),
    encoder.encode(`${head}.${payload}`),
  );
  if (!valid) {
    throw new Error("JWT signature does not verify");
  }
  return JSON.parse(
    new TextDecoder().decode(b64uDecode(payload)),
  ) as VapidClaims;
}
