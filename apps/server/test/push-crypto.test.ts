// Plan 04.1-04 task 1: the test oracle is proven on the RFC 8291 Appendix A vector before it is
// trusted on what the Web Push library produces.
import { env } from "cloudflare:test";
import { encryptNotification, vapidHeaders } from "@block65/webcrypto-web-push";
import { describe, expect, it } from "vitest";
import {
  b64uDecode,
  decryptWebPush,
  importReceiverKey,
  newBrowserKeys,
  verifyVapidAuthorization,
} from "./helpers/webpush-decrypt.ts";

// RFC 8291, section 5 and Appendix A (https://www.rfc-editor.org/rfc/rfc8291.html#section-5),
// copied verbatim (whitespace of the RFC layout removed).
const RFC_AUTH_SECRET = "BTBZMqHH6r4Tts7J_aSIgg";
const RFC_RECEIVER_PRIVATE = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94";
const RFC_RECEIVER_PUBLIC =
  "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const RFC_BODY =
  "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
  "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
  "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN";
const RFC_PLAINTEXT = "When I grow up, I want to be a watermelon";

describe("rfc8291", () => {
  async function rfcInput(body: Uint8Array) {
    const publicRaw = b64uDecode(RFC_RECEIVER_PUBLIC);
    return {
      body,
      publicRaw,
      authRaw: b64uDecode(RFC_AUTH_SECRET),
      privateKey: await importReceiverKey(RFC_RECEIVER_PRIVATE, publicRaw),
    };
  }

  it("reproduces the plaintext of Appendix A", async () => {
    const plaintext = await decryptWebPush(
      await rfcInput(b64uDecode(RFC_BODY)),
    );
    expect(new TextDecoder().decode(plaintext)).toBe(RFC_PLAINTEXT);
  });

  it("throws when one byte of the body is tampered with", async () => {
    const body = b64uDecode(RFC_BODY);
    body[body.length - 20] = (body[body.length - 20] ?? 0) ^ 0x01;
    await expect(decryptWebPush(await rfcInput(body))).rejects.toThrow();
  });
});

describe("library round trip", () => {
  it("decrypts with the oracle to the original bytes, padded to one full record", async () => {
    const keys = await newBrowserKeys();
    const original = new TextEncoder().encode(
      JSON.stringify({ v: 1, type: "arrivee", note: "été" }),
    );
    const body = await encryptNotification(
      {
        endpoint: "https://fcm.googleapis.com/fcm/send/x",
        expirationTime: null,
        keys: { p256dh: keys.p256dh, auth: keys.auth },
      },
      original,
    );
    expect(body.length).toBe(4096);
    const plaintext = await decryptWebPush({
      body,
      privateKey: keys.privateKey,
      publicRaw: keys.publicRaw,
      authRaw: keys.authRaw,
    });
    expect(Array.from(plaintext)).toEqual(Array.from(original));
  });
});

describe("vapid", () => {
  it("produces a header the oracle verifies against the test public key", async () => {
    const keys = await newBrowserKeys();
    const endpoint = "https://updates.push.services.mozilla.com/wpush/v2/abc";
    const { headers } = await vapidHeaders(
      {
        endpoint,
        expirationTime: null,
        keys: { p256dh: keys.p256dh, auth: keys.auth },
      },
      {
        subject: env.VAPID_SUBJECT,
        publicKey: env.VAPID_PUBLIC_KEY,
        privateKey: env.VAPID_PRIVATE_KEY,
      },
    );
    const claims = await verifyVapidAuthorization(
      headers.authorization,
      env.VAPID_PUBLIC_KEY,
    );
    expect(claims.aud).toBe("https://updates.push.services.mozilla.com");
    expect(claims.sub).toBe(env.VAPID_SUBJECT);
    const nowSeconds = Math.floor(Date.now() / 1000);
    expect(claims.exp - nowSeconds).toBeLessThanOrEqual(24 * 3600);
    expect(claims.exp).toBeGreaterThan(nowSeconds);
  });

  it("rejects a header checked against another key", async () => {
    const keys = await newBrowserKeys();
    const { headers } = await vapidHeaders(
      {
        endpoint: "https://fcm.googleapis.com/fcm/send/y",
        expirationTime: null,
        keys: { p256dh: keys.p256dh, auth: keys.auth },
      },
      {
        subject: env.VAPID_SUBJECT,
        publicKey: env.VAPID_PUBLIC_KEY,
        privateKey: env.VAPID_PRIVATE_KEY,
      },
    );
    await expect(
      verifyVapidAuthorization(headers.authorization, keys.p256dh),
    ).rejects.toThrow();
  });
});
