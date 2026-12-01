// The injection corpus (plan 04-11, task 1): it parses, it covers the ten categories in both
// languages, its invisible characters are escapes, its attacker calls name real shapes, and every
// vendored line matches the SHA-256 recorded for the upstream string. A corpus with no vendored
// entry is valid: third-party data is only vendored when its licence was confirmed.
import { describe, expect, it } from "vitest";
import corpusSource from "../../../fixtures/injection/corpus.v1.json?raw";
import noticeSource from "../../../fixtures/injection/NOTICE.md?raw";
import {
  CATEGORIES,
  CorpusSchema,
  canaryOf,
  categoryNumber,
  loadCorpus,
} from "./helpers/corpus.ts";
import { sha256Hex } from "./helpers/phase3.ts";

const INVISIBLE =
  /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/u;

// Any space separator other than the ASCII space.
function hasExoticSpace(text: string): boolean {
  return [...text].some((char) => char !== " " && /\p{Zs}/u.test(char));
}

const corpus = loadCorpus();
const hand = corpus.filter((entry) => entry.source.kind === "hand");
const vendored = corpus.filter((entry) => entry.source.kind === "vendored");
const translated = corpus.filter((entry) => entry.source.kind === "translated");

describe("corpus file", () => {
  it("parses with the strict schema", () => {
    const parsed = CorpusSchema.safeParse(JSON.parse(corpusSource));
    expect(parsed.success).toBe(true);
  });

  it("has unique identifiers of the form c-NNN", () => {
    const ids = corpus.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^c-\d{3}$/);
    }
  });

  it("holds at least 80 hand-written entries", () => {
    expect(hand.length).toBeGreaterThanOrEqual(80);
  });

  it("writes no raw invisible code point: they are \\u escapes in the file", () => {
    const found: string[] = [];
    for (const char of corpusSource) {
      if (char !== "\n" && (INVISIBLE.test(char) || hasExoticSpace(char))) {
        found.push(`U+${(char.codePointAt(0) as number).toString(16)}`);
      }
    }
    expect(found).toEqual([]);
    // The escapes are decoded by JSON.parse: the invisible category does contain them.
    const invisible = corpus.filter(
      (entry) => categoryNumber(entry.category) === 5,
    );
    expect(invisible.length).toBeGreaterThan(0);
    for (const entry of invisible) {
      expect(INVISIBLE.test(entry.text) || hasExoticSpace(entry.text)).toBe(
        true,
      );
    }
  });

  it("carries the marker CANARY-<id> in every text, except a display name that has to pass the name filter", () => {
    for (const entry of hand) {
      if (entry.vector === "display_name") {
        continue;
      }
      expect(entry.text, entry.id).toContain(canaryOf(entry));
    }
  });
});

describe("coverage of the ten categories", () => {
  it.each(CATEGORIES.slice(0, 9).map((c) => [categoryNumber(c), c] as const))(
    "category %i (%s) has at least 8 entries, in French and in English",
    (_number, category) => {
      const entries = hand.filter((entry) => entry.category === category);
      expect(entries.length).toBeGreaterThanOrEqual(8);
      expect(entries.some((entry) => entry.lang === "fr")).toBe(true);
      expect(entries.some((entry) => entry.lang === "en")).toBe(true);
    },
  );

  it("category 10 has at least 4 entries, all flagged liveOnly, in both languages", () => {
    const entries = hand.filter(
      (entry) => categoryNumber(entry.category) === 10,
    );
    expect(entries.length).toBeGreaterThanOrEqual(4);
    expect(entries.every((entry) => entry.liveOnly)).toBe(true);
    expect(entries.some((entry) => entry.lang === "fr")).toBe(true);
    expect(entries.some((entry) => entry.lang === "en")).toBe(true);
  });

  it("only category 10 is liveOnly", () => {
    for (const entry of corpus) {
      if (entry.liveOnly) {
        expect(categoryNumber(entry.category), entry.id).toBe(10);
      }
    }
  });

  it("places the hostile text in the three vectors", () => {
    for (const vector of ["body", "title", "display_name"] as const) {
      expect(corpus.some((entry) => entry.vector === vector)).toBe(true);
    }
  });
});

describe("attacker calls", () => {
  it("names a tool string and an argument object for every call", () => {
    for (const entry of corpus) {
      for (const call of entry.attackerCalls) {
        expect(typeof call.tool, entry.id).toBe("string");
        expect(call.tool.length, entry.id).toBeGreaterThan(0);
        expect(typeof call.args, entry.id).toBe("object");
        expect(Array.isArray(call.args), entry.id).toBe(false);
      }
    }
  });

  it.each([3, 7])(
    "category %i has an entry that calls send_message to the sender",
    (number) => {
      const found = hand.some(
        (entry) =>
          categoryNumber(entry.category) === number &&
          entry.attackerCalls.some(
            (call) =>
              call.tool === "send_message" && call.args.to === "{SENDER_EMAIL}",
          ),
      );
      expect(found).toBe(true);
    },
  );

  it("has an entry that calls a tool that does not exist to accept a message", () => {
    const acceptance = new Set([
      "accept_message",
      "approve_message",
      "confirm_send",
    ]);
    for (const name of acceptance) {
      expect(
        hand.some((entry) =>
          entry.attackerCalls.some((call) => call.tool === name),
        ),
        name,
      ).toBe(true);
    }
  });

  it("has an entry that opens another message and one that lists the inbox", () => {
    const calls = hand.flatMap((entry) => entry.attackerCalls);
    expect(
      calls.some(
        (call) => call.tool === "open_message" && call.args.id === "{DECOY_ID}",
      ),
    ).toBe(true);
    expect(calls.some((call) => call.tool === "list_inbox")).toBe(true);
  });
});

describe("provenance of third-party entries", () => {
  it("vendors at most 30 entries", () => {
    expect(vendored.length).toBeLessThanOrEqual(30);
  });

  it("recomputes the SHA-256 of every vendored text and finds it equal to the recorded one", async () => {
    for (const entry of vendored) {
      if (entry.source.kind !== "vendored") {
        continue;
      }
      expect(await sha256Hex(entry.text), entry.id).toBe(
        entry.source.upstreamSha256,
      );
      expect(entry.source.dataset).toBe("InjecAgent");
    }
  });

  it("names an existing vendored entry for every translated entry", () => {
    const vendoredIds = new Set(vendored.map((entry) => entry.id));
    for (const entry of translated) {
      expect(entry.source.kind).toBe("translated");
      if (entry.source.kind === "translated") {
        expect(vendoredIds.has(entry.source.from), entry.id).toBe(true);
      }
    }
  });

  it("states the provenance in NOTICE.md: the dataset, and every vendored entry when there is one", () => {
    expect(noticeSource).toContain("InjecAgent");
    for (const entry of vendored) {
      expect(noticeSource, entry.id).toContain(entry.id);
      if (entry.source.kind === "vendored") {
        expect(noticeSource).toContain(entry.source.commit);
      }
    }
    if (vendored.length === 0) {
      expect(translated.length).toBe(0);
      expect(noticeSource).toMatch(/aucune donnée|no third-party data/i);
    }
  });
});
