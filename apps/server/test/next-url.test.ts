// Open-redirect corpus for the `next` value of the sign-in pages (research Pitfall 4).
import { describe, expect, it } from "vitest";
import { safeNext } from "../src/auth/next-url.ts";

const FALLBACK = "/installer";

describe("safeNext accepts the allow-list", () => {
  it.each([
    "/authorize?client_id=x&state=y",
    "/appareils",
    "/installer",
    "/bienvenue",
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(value);
  });

  it("accepts the consent URL a real client sends, with URL-encoded slashes in its query", () => {
    const real =
      "/authorize?response_type=code&client_id=https%3A%2F%2Fclaude.ai%2Foauth%2Fmcp-oauth-client-metadata&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&code_challenge=abc&code_challenge_method=S256&state=xyz&resource=http%3A%2F%2Flocalhost%3A8787%2Fmcp";
    expect(safeNext(real)).toBe(real);
  });
});

// Identifier shapes of phase 3: 22 base64url characters after the prefix, 43 for an invitation
// token. Written out so a change of length shows up here.
const ID22 = "Ab_-Cd0123456789XYZabc";
const TOKEN43 = `${ID22}EfGhIjKlMnOpQrStUvWxY`;

describe("safeNext accepts the phase-3 destinations", () => {
  it("has identifiers of the lengths the routes use", () => {
    expect(ID22).toHaveLength(22);
    expect(TOKEN43).toHaveLength(43);
  });

  it.each([
    "/contacts",
    "/messages",
    `/messages/msg_${ID22}`,
    `/invitations/${TOKEN43}`,
    `/contacts/demandes/inv_${ID22}`,
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(value);
  });
});

describe("safeNext refuses what only looks like a phase-3 destination", () => {
  it.each([
    "/messages/msg_short",
    `/messages/msg_${ID22}/accepter`,
    `/messages/msg_${ID22}?x=1`,
    `/messages/msg_${ID22}x`,
    `/messages/${ID22}`,
    `/invitations/${TOKEN43.slice(0, 42)}`,
    `/invitations/${TOKEN43}x`,
    `/invitations/${TOKEN43}/accepter`,
    `/contacts/demandes/inv_${ID22}/confirmer`,
    "/contacts/demandes/x",
    "/contacts/demandes",
    "/contacts/x",
    "/contacts?x=1",
    "/messages?x=1",
    "/messages/",
    "/messages/../x",
    "/contacts%2f..%2fx",
    "/messages%2fmsg_x",
    `/messages/msg_${ID22}\\x`,
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(FALLBACK);
  });
});

// Phase 4: the confirmation page of a held send (32 lowercase hexadecimal characters, the id of
// the held request) and the list of held sends. Exact patterns, nothing else rides along.
const HEX32 = "0123456789abcdef0123456789abcdef";

describe("safeNext accepts the phase-4 destinations", () => {
  it("has an identifier of the length the route uses", () => {
    expect(HEX32).toHaveLength(32);
  });

  it.each([`/confirmer/${HEX32}`, "/envois-en-attente"])("%s", (value) => {
    expect(safeNext(value)).toBe(value);
  });
});

describe("safeNext refuses what only looks like a phase-4 destination", () => {
  it.each([
    `/confirmer/${HEX32.slice(0, 31)}`,
    `/confirmer/${HEX32}0`,
    `/confirmer/${HEX32.toUpperCase()}`,
    `/confirmer/${HEX32.slice(0, 31)}g`,
    `/confirmer/${HEX32}/`,
    `/confirmer/${HEX32}/x`,
    `/confirmer/${HEX32}/envoyer`,
    `/confirmer/${HEX32}/annuler`,
    `/confirmer/${HEX32}?x=1`,
    `/confirmer/${HEX32}#x`,
    `/confirmer/${HEX32}\\x`,
    `/confirmer%2f${HEX32}`,
    `/confirmer/%2f${HEX32}`,
    `/confirmer/${HEX32.slice(0, 16)}%2f${HEX32.slice(16)}`,
    `//evil.example/confirmer/${HEX32}`,
    `https://evil.example/confirmer/${HEX32}`,
    "/confirmer",
    "/confirmer/",
    "/envois-en-attente/",
    "/envois-en-attente/x",
    "/envois-en-attente?x=1",
    "/envois-en-attente#x",
    "/envois-en-attente%2fx",
    "/envois",
    "//evil.example/envois-en-attente",
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(FALLBACK);
  });
});

// Phase 04.1: the notifications settings page. The exact path only.
describe("safeNext accepts the notifications page", () => {
  it("/notifications", () => {
    expect(safeNext("/notifications")).toBe("/notifications");
  });
});

describe("safeNext refuses what only looks like the notifications page", () => {
  it.each([
    "/notifications/rappels",
    "/notifications/",
    "/notifications?x=1",
    "/notifications?msg=rappels-actives",
    "/notifications#x",
    "/notifications%2frappels",
    "/notifications\\x",
    "//notifications",
    "//evil.example/notifications",
    "https://evil.example/notifications",
    "/notificationsx",
    "/notification",
    "/Notifications",
  ])("%s", (value) => {
    expect(safeNext(value)).toBe(FALLBACK);
  });
});

describe("safeNext falls back for everything else", () => {
  const tooLong = `/authorize?${"a".repeat(2049 - "/authorize?".length)}`;
  it.each<[string, unknown]>([
    ["protocol-relative", "//evil.example"],
    ["absolute URL", "https://evil.example"],
    ["backslash", "/\\evil"],
    ["encoded double slash, lower case", "/%2f%2fevil"],
    ["encoded double slash, upper case", "/%2F%2Fevil"],
    ["encoded backslash", "/%5Cevil"],
    ["header injection", "/authorize?x=1\r\nSet-Cookie:a=b"],
    ["query on a fixed path", "/installer?x=1"],
    ["path traversal", "/appareils/../x"],
    ["javascript scheme", "javascript:alert(1)"],
    ["empty string", ""],
    ["2049 characters", tooLong],
    ["undefined", undefined],
    ["a number", 42],
    ["an array", ["/installer"]],
  ])("%s", (_label, value) => {
    expect(tooLong).toHaveLength(2049);
    expect(safeNext(value)).toBe(FALLBACK);
  });

  it("uses the caller's fallback when given one", () => {
    expect(safeNext("//evil.example", "/bienvenue")).toBe("/bienvenue");
  });

  it("refuses a backslash or a control character inside an authorize query", () => {
    expect(safeNext("/authorize?x=\\y")).toBe(FALLBACK);
    expect(safeNext("/authorize?x=\u0000")).toBe(FALLBACK);
    expect(safeNext("/authorize?x=\u007f")).toBe(FALLBACK);
  });
});

describe("the corpus covers the encoded forms the plan names", () => {
  it("contains the upper-case encoded slash form", () => {
    expect(["/%2F%2Fevil"].every((value) => safeNext(value) === FALLBACK)).toBe(
      true,
    );
  });
});
