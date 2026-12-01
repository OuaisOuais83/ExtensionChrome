// Plan 06-02, task 1: the pure invitation seams. A link token and a backup code are derived (never
// stored), the invited address is reduced to a keyed HMAC and a masked hint, the invitation's
// message id follows the phase-3 formula family, and the share links carry the fixed template.
// Nothing here reads D1 or the network.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  addressHmac,
  deriveLink,
  formatCode,
  INVITE_CODE_PATTERN,
  INVITE_ID_PATTERN,
  INVITE_TOKEN_PATTERN,
  invitationMessageId,
  inviteKeys,
  isAcceptableAddress,
  maskEmail,
  newInvitationId,
  normalizeCode,
  normalizeEmail,
  sha256Hex,
} from "../src/core/invite/crypto.ts";
import {
  mailSubject,
  mailtoLink,
  shareText,
  waLink,
} from "../src/core/invite/share.ts";
import { MESSAGE_ID_PATTERN } from "../src/core/message-state.ts";

const ID = "0123456789abcdef0123456789abcdef";
const CROCKFORD = /^[0-9A-HJKMNP-TV-Z]{12}$/;

describe("inviteKeys", () => {
  it("derives two distinct, reproducible sub-keys from the secret", async () => {
    const first = await inviteKeys(env.INVITATION_SECRET);
    const second = await inviteKeys(env.INVITATION_SECRET);
    expect(first.linkKey).toEqual(second.linkKey);
    expect(first.piiKey).toEqual(second.piiKey);
    expect(first.linkKey).not.toEqual(first.piiKey);
    expect(first.linkKey.byteLength).toBe(32);
  });

  it("derives other sub-keys from another secret", async () => {
    const one = await inviteKeys("secret-one-for-the-test-0123456789");
    const two = await inviteKeys("secret-two-for-the-test-0123456789");
    expect(one.linkKey).not.toEqual(two.linkKey);
    expect(one.piiKey).not.toEqual(two.piiKey);
  });

  it("refuses an empty secret", async () => {
    await expect(inviteKeys("")).rejects.toThrow();
  });
});

describe("deriveLink", () => {
  it("is the same for the same inputs and different for another epoch", async () => {
    const { linkKey } = await inviteKeys(env.INVITATION_SECRET);
    const a = await deriveLink(linkKey, ID, 0);
    const b = await deriveLink(linkKey, ID, 0);
    const rotated = await deriveLink(linkKey, ID, 1);
    expect(b).toEqual(a);
    expect(rotated.token).not.toBe(a.token);
    expect(rotated.code).not.toBe(a.code);
  });

  it("gives 40 lowercase hexadecimal characters and 12 Crockford characters", async () => {
    const { linkKey } = await inviteKeys(env.INVITATION_SECRET);
    const { token, code } = await deriveLink(linkKey, ID, 0);
    expect(token).toMatch(/^[0-9a-f]{40}$/);
    expect(token).toMatch(INVITE_TOKEN_PATTERN);
    expect(code).toMatch(CROCKFORD);
    expect(code).toMatch(INVITE_CODE_PATTERN);
  });

  it("derives the code from another label than the token", async () => {
    const { linkKey } = await inviteKeys(env.INVITATION_SECRET);
    const { token, code } = await deriveLink(linkKey, ID, 0);
    // The code is not a re-encoding of the token bytes.
    expect(token.toUpperCase().startsWith(code.slice(0, 4))).toBe(false);
  });

  it("differs per invitation and per key", async () => {
    const keys = await inviteKeys(env.INVITATION_SECRET);
    const other = await inviteKeys("another-secret-for-the-test-012345");
    const base = await deriveLink(keys.linkKey, ID, 0);
    expect(
      (await deriveLink(keys.linkKey, newInvitationId(), 0)).token,
    ).not.toBe(base.token);
    expect((await deriveLink(other.linkKey, ID, 0)).token).not.toBe(base.token);
  });

  it("spreads a few hundred codes over the whole alphabet (no modulo skew)", async () => {
    const { linkKey } = await inviteKeys(env.INVITATION_SECRET);
    const seen = new Set<string>();
    for (let i = 0; i < 300; i += 1) {
      const { code } = await deriveLink(linkKey, newInvitationId(), 0);
      for (const char of code) {
        seen.add(char);
      }
    }
    expect(seen.size).toBe(32);
  });
});

describe("the identifier patterns", () => {
  it("accept exactly the shapes the routes use", () => {
    expect(INVITE_TOKEN_PATTERN.test("a".repeat(40))).toBe(true);
    expect(INVITE_TOKEN_PATTERN.test("a".repeat(39))).toBe(false);
    expect(INVITE_TOKEN_PATTERN.test("A".repeat(40))).toBe(false);
    expect(INVITE_ID_PATTERN.test(ID)).toBe(true);
    expect(INVITE_ID_PATTERN.test(`${ID}0`)).toBe(false);
    expect(INVITE_CODE_PATTERN.test("ABCDEFGHJKMN")).toBe(true);
    expect(INVITE_CODE_PATTERN.test("ABCDEFGHJKMU")).toBe(false);
    expect(INVITE_CODE_PATTERN.test("abcdefghjkmn")).toBe(false);
  });

  it("newInvitationId makes a fresh 32-hex id", () => {
    const first = newInvitationId();
    expect(first).toMatch(INVITE_ID_PATTERN);
    expect(newInvitationId()).not.toBe(first);
  });
});

describe("sha256Hex", () => {
  it("is the SHA-256 of the text in lowercase hexadecimal", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("backup code text", () => {
  it("formats twelve characters in three groups", () => {
    expect(formatCode("ABCDEFGHJKMN")).toBe("ABCD-EFGH-JKMN");
  });

  it("normalises what a person types or dictates", () => {
    expect(normalizeCode(" abcd-efgh-jkmn ")).toBe("ABCDEFGHJKMN");
    expect(normalizeCode("ABCD EFGH JKMN")).toBe("ABCDEFGHJKMN");
    expect(normalizeCode("ABCD-EFGH-JKMN")).toBe("ABCDEFGHJKMN");
  });

  it("maps I and L to 1 and O to 0", () => {
    expect(normalizeCode("IL0O-0000-0000")).toBe("110000000000");
    expect(normalizeCode("il-o0-0000-0000")).toBe("110000000000");
  });

  it("refuses U, other characters and any other length", () => {
    expect(normalizeCode("ABCD-EFGH-JKMU")).toBeNull();
    expect(normalizeCode("ABCD-EFGH-JK!N")).toBeNull();
    expect(normalizeCode("ABCD-EFGH-JKM")).toBeNull();
    expect(normalizeCode("ABCD-EFGH-JKMNP")).toBeNull();
    expect(normalizeCode("")).toBeNull();
    expect(normalizeCode("é".repeat(12))).toBeNull();
  });

  it("round-trips a derived code", async () => {
    const { linkKey } = await inviteKeys(env.INVITATION_SECRET);
    const { code } = await deriveLink(linkKey, ID, 0);
    expect(normalizeCode(formatCode(code).toLowerCase())).toBe(code);
  });
});

describe("normalizeEmail and isAcceptableAddress", () => {
  it("is trim and lower case, nothing else", () => {
    expect(normalizeEmail("  Paul@Gmail.COM ")).toBe("paul@gmail.com");
    expect(normalizeEmail("p.aul+x@gmail.com")).toBe("p.aul+x@gmail.com");
    expect(normalizeEmail("p.aul+x@gmail.com")).not.toBe(
      normalizeEmail("paul@gmail.com"),
    );
  });

  it("accepts an ASCII address after normalisation", () => {
    expect(isAcceptableAddress("  Paul@X.fr ")).toBe("paul@x.fr");
    expect(isAcceptableAddress("p.aul+x@gmail.com")).toBe("p.aul+x@gmail.com");
  });

  it("refuses non-ASCII, an IDN domain, an over-long value and what z.email() refuses", () => {
    expect(isAcceptableAddress("pàul@x.fr")).toBeNull();
    expect(isAcceptableAddress("paul@exämple.fr")).toBeNull();
    expect(isAcceptableAddress(`${"a".repeat(250)}@x.fr`)).toBeNull();
    expect(isAcceptableAddress("paul")).toBeNull();
    expect(isAcceptableAddress("paul@")).toBeNull();
    expect(isAcceptableAddress("pa ul@x.fr")).toBeNull();
    expect(isAcceptableAddress("a@b@c.fr")).toBeNull();
    expect(isAcceptableAddress("")).toBeNull();
    expect(isAcceptableAddress("paul@x.fr\n")).toBe("paul@x.fr");
    expect(isAcceptableAddress("pa\nul@x.fr")).toBeNull();
  });
});

describe("addressHmac", () => {
  it("is the same for the same normalised address", async () => {
    const { piiKey } = await inviteKeys(env.INVITATION_SECRET);
    const a = await addressHmac(piiKey, "Paul@X.fr");
    const b = await addressHmac(piiKey, " paul@x.fr");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs for another address and for another secret", async () => {
    const keys = await inviteKeys(env.INVITATION_SECRET);
    const other = await inviteKeys("another-secret-for-the-test-012345");
    const base = await addressHmac(keys.piiKey, "paul@x.fr");
    expect(await addressHmac(keys.piiKey, "pau@x.fr")).not.toBe(base);
    expect(await addressHmac(other.piiKey, "paul@x.fr")).not.toBe(base);
  });

  it("does not equal the plain SHA-256 of the address", async () => {
    const { piiKey } = await inviteKeys(env.INVITATION_SECRET);
    expect(await addressHmac(piiKey, "paul@x.fr")).not.toBe(
      await sha256Hex("paul@x.fr"),
    );
  });
});

describe("maskEmail", () => {
  it("keeps the first character and the domain", () => {
    expect(maskEmail("Paul@Gmail.com")).toBe("p***@gmail.com");
    expect(maskEmail(" x@y.fr ")).toBe("x***@y.fr");
  });

  it("never reproduces the local part", () => {
    expect(maskEmail("canary7f3a91@relay.invalid")).toBe("c***@relay.invalid");
  });
});

describe("invitationMessageId", () => {
  it("is stable, in the phase-3 format, and differs for another id or sender", async () => {
    const sender = "usr_sender_0001";
    const first = await invitationMessageId(sender, ID);
    expect(await invitationMessageId(sender, ID)).toBe(first);
    expect(first).toMatch(MESSAGE_ID_PATTERN);
    expect(await invitationMessageId(sender, newInvitationId())).not.toBe(
      first,
    );
    expect(await invitationMessageId("usr_sender_0002", ID)).not.toBe(first);
  });

  it("follows the phase-3 formula with the key invite: + id", async () => {
    const sender = "usr_sender_0001";
    const digest = new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(`relay/msg/v1|${sender}|invite:${ID}`),
      ),
    );
    let binary = "";
    for (const byte of digest) {
      binary += String.fromCharCode(byte);
    }
    const expected = `msg_${btoa(binary)
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "")
      .slice(0, 22)}`;
    expect(await invitationMessageId(sender, ID)).toBe(expected);
  });
});

describe("share builders", () => {
  const link = `https://app.example.test/i/${"a".repeat(40)}`;

  it("fills the fixed template", () => {
    expect(
      shareText({
        senderName: "Alice Martin",
        productName: "HopBrief",
        hint: "p***@gmail.com",
        link,
      }),
    ).toBe(
      `Alice Martin vous a envoyé un message avec HopBrief. Pour le lire, ouvrez ce lien et indiquez votre adresse p***@gmail.com : ${link}`,
    );
  });

  it("uses the nameless variant without a sender name", () => {
    const expected = `Vous avez reçu un message avec HopBrief. Pour le lire, ouvrez ce lien et indiquez votre adresse p***@gmail.com : ${link}`;
    expect(
      shareText({
        senderName: undefined,
        productName: "HopBrief",
        hint: "p***@gmail.com",
        link,
      }),
    ).toBe(expected);
    expect(
      shareText({
        senderName: "   ",
        productName: "HopBrief",
        hint: "p***@gmail.com",
        link,
      }),
    ).toBe(expected);
  });

  it("builds a wa.me link without a number whose text decodes to the template", () => {
    const text = shareText({
      senderName: "Alice & Bob",
      productName: "HopBrief",
      hint: "p***@gmail.com",
      link,
    });
    const url = waLink(text);
    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(url.slice("https://wa.me/?text=".length))).toBe(
      text,
    );
    expect(new URL(url).searchParams.get("text")).toBe(text);
  });

  it("builds a mailto without a recipient that round-trips subject and body", () => {
    const subject = mailSubject("HopBrief");
    expect(subject).toBe("Un message vous attend sur HopBrief");
    const body = shareText({
      senderName: "Alice",
      productName: "HopBrief",
      hint: "p***@gmail.com",
      link,
    });
    const url = mailtoLink(subject, body);
    expect(url.startsWith("mailto:?subject=")).toBe(true);
    const query = url.slice("mailto:?".length);
    const params = new URLSearchParams(query);
    expect(params.get("subject")).toBe(subject);
    expect(params.get("body")).toBe(body);
    expect(url).not.toContain("mailto:@");
  });
});
