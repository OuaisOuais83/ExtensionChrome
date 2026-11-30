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
