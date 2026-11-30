// Structure and bounds of a brief (plan 03-03, SEND-02): the shared validation, measured in code
// points, and the stable canonical serialisation whose hash the receipt and the page both carry.
import {
  BRIEF_FIELD_LABELS,
  BRIEF_LIMITS,
  type Brief,
  briefDigest,
  canonicalBriefMarkdown,
  validateBrief,
} from "@relay/shared";
import { describe, expect, it } from "vitest";

function brief(overrides: Partial<Brief> = {}): Brief {
  return {
    title: "Lancement du site",
    objective: "Mettre en ligne la page d'accueil",
    context: "Le client attend une première version.",
    decisions: "Hébergement statique",
    constraints: "Livraison avant vendredi",
    openQuestions: "Quel nom de domaine ?",
    ...overrides,
  };
}

function refusalOf(input: Brief) {
  const result = validateBrief(input);
  return result.ok ? null : result.refusal;
}

describe("canonical serialisation", () => {
  it("starts with a heading, has no CR and lists the sections in order", () => {
    const text = canonicalBriefMarkdown(brief({ context: "a\r\nb\rc" }));
    expect(text.startsWith("# ")).toBe(true);
    expect(text).not.toContain("\r");
    const order = [
      "## Objectif",
      "## Contexte",
      "## Décisions",
      "## Contraintes",
      "## Questions ouvertes",
    ].map((heading) => text.indexOf(heading));
    expect(order.every((position) => position > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("gives the same text and the same SHA-256 for CRLF, CR and LF", async () => {
    const make = (eol: string) =>
      canonicalBriefMarkdown(
        brief({ context: ["ligne un", "ligne deux", "ligne trois"].join(eol) }),
      );
    const lf = make("\n");
    expect(make("\r\n")).toBe(lf);
    expect(make("\r")).toBe(lf);
    const reference = await briefDigest(lf);
    expect(await briefDigest(make("\r\n"))).toEqual(reference);
    expect(await briefDigest(make("\r"))).toEqual(reference);
  });

  it("never normalises Unicode: a decomposed letter keeps its bytes", async () => {
    const composed = "café";
    const decomposed = "café";
    const a = validateBrief(brief({ context: composed }));
    const b = validateBrief(brief({ context: decomposed }));
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect(b.brief.context).toBe(decomposed);
      const [da, db] = await Promise.all([
        briefDigest(canonicalBriefMarkdown(a.brief)),
        briefDigest(canonicalBriefMarkdown(b.brief)),
      ]);
      expect(da.sha256).not.toBe(db.sha256);
    }
  });
});

describe("validateBrief accepts", () => {
  it("a field of exactly « Aucune »", () => {
    expect(validateBrief(brief({ openQuestions: "Aucune" })).ok).toBe(true);
  });

  it("invisible format characters, kept as sent", () => {
    const tricky = "a‮b​c\u{e0001}d";
    const result = validateBrief(brief({ context: tricky }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.brief.context).toBe(tricky);
    }
  });

  it("tab and line feed in a body field, CRLF turned into LF", () => {
    const result = validateBrief(brief({ context: "a\tb\r\nc\rd" }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.brief.context).toBe("a\tb\nc\nd");
    }
  });

  it("exactly the maximum, counted in code points and not in UTF-16 units", () => {
    const emoji = "\u{1F600}".repeat(BRIEF_LIMITS.objective.max);
    expect(emoji.length).toBe(BRIEF_LIMITS.objective.max * 2);
    expect(validateBrief(brief({ objective: emoji })).ok).toBe(true);
  });
});

describe("validateBrief refuses", () => {
  it("a title with a line break", () => {
    for (const title of ["Une\nautre ligne", "Une\r\nautre", "Une\rautre"]) {
      expect(refusalOf(brief({ title }))).toEqual({
        field: "title",
        reason: "multiline",
      });
    }
  });

  it("an empty or whitespace-only field, whichever it is", () => {
    const fields: (keyof Brief)[] = [
      "objective",
      "context",
      "decisions",
      "constraints",
      "openQuestions",
    ];
    for (const field of fields) {
      for (const value of ["", "   ", "\n\t \r\n", " "]) {
        expect(refusalOf(brief({ [field]: value }))).toEqual({
          field,
          reason: "empty",
        });
      }
    }
    expect(refusalOf(brief({ title: "   " }))).toEqual({
      field: "title",
      reason: "empty",
    });
  });

  it("a title shorter than the minimum", () => {
    expect(refusalOf(brief({ title: "ab" }))).toEqual({
      field: "title",
      reason: "too_short",
    });
  });

  it("a control character anywhere: NUL, BEL, NEL, DEL", () => {
    for (const bad of ["\u0000", "\u0007", "\u0085", "\u007f", "\u009f"]) {
      expect(refusalOf(brief({ context: `avant${bad}après` }))).toEqual({
        field: "context",
        reason: "control_character",
      });
      expect(refusalOf(brief({ title: `Titre${bad}` }))).toEqual({
        field: "title",
        reason: "control_character",
      });
    }
  });

  it("a lone surrogate", () => {
    expect(refusalOf(brief({ decisions: `x\ud800y` }))).toEqual({
      field: "decisions",
      reason: "malformed_unicode",
    });
    expect(refusalOf(brief({ constraints: "fin\udc00" }))).toEqual({
      field: "constraints",
      reason: "malformed_unicode",
    });
  });

  it("an objective of 2 001 emoji, counted in code points", () => {
    const emoji = "\u{1F600}".repeat(BRIEF_LIMITS.objective.max + 1);
    expect(refusalOf(brief({ objective: emoji }))).toEqual({
      field: "objective",
      reason: "too_long",
    });
  });

  it("a title above 120 code points", () => {
    expect(refusalOf(brief({ title: "t".repeat(121) }))).toEqual({
      field: "title",
      reason: "too_long",
    });
    expect(validateBrief(brief({ title: "t".repeat(120) })).ok).toBe(true);
  });

  it("five body fields totalling 20 001 code points", () => {
    const over = brief({
      objective: "o".repeat(1000),
      context: "c".repeat(12000),
      decisions: "d".repeat(4000),
      constraints: "k".repeat(3000),
      openQuestions: "q",
    });
    expect(refusalOf(over)).toEqual({ field: "total", reason: "too_long" });
    const exact = { ...over, objective: "o".repeat(999) };
    expect(validateBrief(exact).ok).toBe(true);
  });

  it("measures the total after the line endings are normalised", () => {
    // 5 000 lines of "a" + CRLF are 15 000 units raw but 10 000 code points once normalised.
    const crlf = "a\r\n".repeat(5000);
    expect(validateBrief(brief({ context: crlf })).ok).toBe(true);
  });
});

describe("limits and labels", () => {
  it("exposes the bounds of the plan and a French label per field", () => {
    expect(BRIEF_LIMITS.title).toEqual({ min: 3, max: 120 });
    expect(BRIEF_LIMITS.bodyTotal).toBe(20000);
    expect(BRIEF_FIELD_LABELS).toEqual({
      title: "titre",
      objective: "objectif",
      context: "contexte",
      decisions: "décisions",
      constraints: "contraintes",
      openQuestions: "questions ouvertes",
    });
  });
});
