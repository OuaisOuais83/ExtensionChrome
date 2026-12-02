// Plan 08-01 (decisions C2, C3): the shared content model of a reply. A reply is free text of 1 to
// 8 000 code points whose canonical form (version 2) embeds the id of the message it answers, so
// that the SHA-256 receipt covers the link to the parent. The brief canonical form (version 1) is
// untouched: every stored hash stays valid.
import {
  type Brief,
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
  canonicalContent,
  canonicalReplyMarkdown,
  canonVersionOf,
  REPLY_CANON_VERSION,
  REPLY_LIMITS,
  sealedPayloadOf,
  validateReply,
} from "@relay/shared";
import { describe, expect, it } from "vitest";

const PARENT = `msg_${"AbCdEfGhIjKlMnOpQrSt-_".slice(0, 22)}`;
const OTHER_PARENT = `msg_${"ZyXwVuTsRqPoNmLkJiHg-_".slice(0, 22)}`;

const SAMPLE_BRIEF: Brief = {
  title: "Lancement du site",
  objective: "Mettre en ligne la page d'accueil",
  context: "Le client attend une première version.\nLe budget est fixé",
  decisions: "Hébergement statique choisi",
  constraints: "Livraison avant vendredi",
  openQuestions: "Quel nom de domaine ?",
};

function refusalReason(text: string): string | null {
  const result = validateReply(text);
  return result.ok ? null : result.refusal.reason;
}

describe("REPLY_LIMITS and REPLY_CANON_VERSION", () => {
  it("bounds a reply to 1 to 8000 code points and versions its canonical form 2", () => {
    expect(REPLY_LIMITS).toEqual({ text: { min: 1, max: 8000 } });
    expect(REPLY_CANON_VERSION).toBe(2);
    expect(CANON_VERSION).toBe(1);
  });
});

describe("validateReply", () => {
  it("accepts a short answer unchanged", () => {
    expect(validateReply("Oui")).toEqual({ ok: true, text: "Oui" });
  });

  it("refuses an empty text and a text of blanks", () => {
    expect(refusalReason("")).toBe("empty");
    expect(refusalReason("   ")).toBe("empty");
    expect(refusalReason(" \n\t ")).toBe("empty");
  });

  it("accepts exactly 8000 code points and refuses 8001", () => {
    expect(validateReply("a".repeat(8000)).ok).toBe(true);
    expect(refusalReason("a".repeat(8001))).toBe("too_long");
  });

  it("counts an emoji once, not as two UTF-16 units", () => {
    expect(validateReply("😀".repeat(8000)).ok).toBe(true);
    expect(refusalReason("😀".repeat(8001))).toBe("too_long");
  });

  it("normalises CRLF and a lone CR to LF", () => {
    expect(validateReply("a\r\nb")).toEqual({ ok: true, text: "a\nb" });
    expect(validateReply("a\rb")).toEqual({ ok: true, text: "a\nb" });
  });

  it("refuses a control character but accepts a tab and a line feed", () => {
    expect(refusalReason("a\u0007b")).toBe("control_character");
    expect(refusalReason("a\u007fb")).toBe("control_character");
    expect(refusalReason("a\u0085b")).toBe("control_character");
    expect(validateReply("a\tb\nc").ok).toBe(true);
  });

  it("refuses a lone surrogate", () => {
    expect(refusalReason("a\ud800b")).toBe("malformed_unicode");
  });

  it("never names the submitted value in a refusal", () => {
    const result = validateReply("CANARY-08-secret\u0007");
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("CANARY-08");
  });
});

describe("canonicalReplyMarkdown", () => {
  it("is the heading with the parent id, a blank line, the text and one final LF", () => {
    expect(canonicalReplyMarkdown({ replyTo: PARENT, text: "Oui" })).toBe(
      `# Réponse au message ${PARENT}\n\nOui\n`,
    );
  });

  it("turns CRLF in the text into LF", () => {
    const text = canonicalReplyMarkdown({ replyTo: PARENT, text: "a\r\nb" });
    expect(text).toBe(`# Réponse au message ${PARENT}\n\na\nb\n`);
    expect(text).not.toContain("\r");
  });

  it("never normalises Unicode: a decomposed letter keeps its bytes", () => {
    const decomposed = "café";
    const text = canonicalReplyMarkdown({ replyTo: PARENT, text: decomposed });
    expect(text).toContain(decomposed);
    expect(text).not.toContain("café");
  });
});

describe("MessageContent helpers", () => {
  it("serialises a brief exactly as milestone 1 did", () => {
    const content = { kind: "brief", brief: SAMPLE_BRIEF } as const;
    expect(canonicalContent(content)).toBe(
      canonicalBriefMarkdown(SAMPLE_BRIEF),
    );
    expect(canonVersionOf(content)).toBe(1);
    expect(sealedPayloadOf(content)).toBe(
      JSON.stringify({ v: CANON_VERSION, ...SAMPLE_BRIEF }),
    );
  });

  it("serialises a reply with version 2, the parent id and the text", () => {
    const content = {
      kind: "reply",
      reply: { replyTo: PARENT, text: "Oui, merci." },
    } as const;
    expect(canonicalContent(content)).toBe(
      canonicalReplyMarkdown({ replyTo: PARENT, text: "Oui, merci." }),
    );
    expect(canonVersionOf(content)).toBe(2);
    expect(sealedPayloadOf(content)).toBe(
      JSON.stringify({ v: 2, replyTo: PARENT, text: "Oui, merci." }),
    );
    expect(JSON.parse(sealedPayloadOf(content))).toEqual({
      v: 2,
      replyTo: PARENT,
      text: "Oui, merci.",
    });
  });

  it("gives the same text two different digests for two different parents", async () => {
    const make = (replyTo: string) =>
      briefDigest(
        canonicalContent({ kind: "reply", reply: { replyTo, text: "Oui" } }),
      );
    const first = await make(PARENT);
    const second = await make(OTHER_PARENT);
    expect(first.sha256).not.toBe(second.sha256);
    expect(first.sha256).toBe((await make(PARENT)).sha256);
  });

  it("never gives a reply the digest of a brief", async () => {
    const reply = await briefDigest(
      canonicalContent({
        kind: "reply",
        reply: { replyTo: PARENT, text: "x" },
      }),
    );
    const brief = await briefDigest(
      canonicalContent({ kind: "brief", brief: SAMPLE_BRIEF }),
    );
    expect(reply.sha256).not.toBe(brief.sha256);
  });
});
