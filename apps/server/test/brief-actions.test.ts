// Plan 10-01 (decisions G2, G3, G13): the shared rule of an action list, the canonical form
// version 4 of a brief with actions, and the rule of a list name. A refusal names a rule and an
// item number, never the submitted text (threat T-10-02). The v1 canonical form of a brief without
// actions stays byte-identical (threat T-10-01): brief.test.ts and reply-content.test.ts keep their
// vectors unchanged.
import {
  ACTION_LIMITS,
  ACTIONS_HEADING,
  BRIEF_ACTIONS_CANON_VERSION,
  type Brief,
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
  canonicalContent,
  canonVersionOf,
  LIST_NAME_LIMITS,
  listNameKey,
  type MessageContent,
  REPLY_CANON_VERSION,
  SKILL_CANON_VERSION,
  sealedPayloadOf,
  validateActions,
  validateListName,
} from "@relay/shared";
import { describe, expect, it } from "vitest";

const BRIEF: Brief = {
  title: "Lancement du site",
  objective: "Mettre en ligne la page d'accueil",
  context: "Le client attend une première version.\nLe budget est fixé",
  decisions: "Hébergement statique choisi",
  constraints: "Livraison avant vendredi",
  openQuestions: "Quel nom de domaine ?",
};

function refusalOf(input: readonly string[]) {
  const result = validateActions(input);
  return result.ok ? null : result.refusal;
}

describe("ACTION_LIMITS and ACTIONS_HEADING", () => {
  it("bounds a list to 10 items of 1 to 300 code points", () => {
    expect(ACTION_LIMITS).toEqual({
      items: { max: 10 },
      item: { min: 1, max: 300 },
    });
    expect(ACTIONS_HEADING).toBe("## Actions à suivre");
  });
});

describe("validateActions", () => {
  it("accepts no action at all (an empty list is « no actions »)", () => {
    expect(validateActions([])).toEqual({ ok: true, actions: [] });
  });

  it("accepts 1 and 10 items, an item of 300 code points, and counts an emoji once", () => {
    expect(validateActions(["Relancer Paul"])).toEqual({
      ok: true,
      actions: ["Relancer Paul"],
    });
    const ten = Array.from({ length: 10 }, (_, index) => `Action ${index + 1}`);
    expect(validateActions(ten)).toEqual({ ok: true, actions: ten });
    expect(validateActions(["x".repeat(300)]).ok).toBe(true);
    // 300 emoji are 300 code points (600 UTF-16 units): accepted; 301 refused.
    expect(validateActions(["😀".repeat(300)]).ok).toBe(true);
    expect(refusalOf(["😀".repeat(301)])).toEqual({
      rule: "too_long",
      item: 1,
    });
  });

  it("refuses more than 10 items without naming an item", () => {
    const eleven = Array.from({ length: 11 }, (_, index) => `a${index}`);
    expect(refusalOf(eleven)).toEqual({ rule: "too_many" });
  });

  it("names the rule and the 1-based item number of the first failing item", () => {
    expect(refusalOf(["a", "b", ""])).toEqual({ rule: "empty", item: 3 });
    expect(refusalOf(["a", "   ", "c"])).toEqual({ rule: "empty", item: 2 });
    expect(refusalOf(["x".repeat(301)])).toEqual({ rule: "too_long", item: 1 });
    expect(refusalOf(["a", "b\nc"])).toEqual({ rule: "multiline", item: 2 });
    expect(refusalOf(["a", "b", "c", "d\u0007e"])).toEqual({
      rule: "control_character",
      item: 4,
    });
    expect(refusalOf(["ok", "mal\ud800formé"])).toEqual({
      rule: "malformed_unicode",
      item: 2,
    });
  });

  it("normalises newlines first: a CRLF or CR inside an item is a line break, not a character", () => {
    expect(refusalOf(["a\r\nb"])).toEqual({ rule: "multiline", item: 1 });
    expect(refusalOf(["a\rb"])).toEqual({ rule: "multiline", item: 1 });
  });

  it("allows a tab inside an item, like a brief field", () => {
    expect(validateActions(["a\tb"]).ok).toBe(true);
  });

  it("never carries a substring of the input in a refusal (200 deterministic inputs)", () => {
    const pieces = [
      "CANARY-10",
      "secret",
      "x\ny",
      "\u0007",
      "\ud800",
      "",
      "  ",
      "z".repeat(301),
    ];
    for (let index = 0; index < 200; index += 1) {
      const items = [
        `Action-${index}-CANARY-10`,
        pieces[index % pieces.length] as string,
        `fin-${index}`,
      ];
      const refusal = refusalOf(items);
      if (refusal === null) {
        continue;
      }
      const serialised = JSON.stringify(refusal);
      for (const item of items) {
        if (item.length >= 3) {
          expect(serialised.includes(item), serialised).toBe(false);
        }
      }
      expect(
        Object.keys(refusal).every((key) => key === "rule" || key === "item"),
      ).toBe(true);
    }
  });
});

describe("canonical form version 4 (brief with actions)", () => {
  const withActions: MessageContent = {
    kind: "brief",
    brief: BRIEF,
    actions: ["Relancer Paul", "Envoyer le devis"],
  };

  it("is the v1 text, a blank line, the heading, one numbered line per action and one final LF", () => {
    expect(BRIEF_ACTIONS_CANON_VERSION).toBe(4);
    expect(canonicalContent(withActions)).toBe(
      `${canonicalBriefMarkdown(BRIEF)}\n## Actions à suivre\n1. Relancer Paul\n2. Envoyer le devis\n`,
    );
    expect(canonVersionOf(withActions)).toBe(4);
  });

  it("seals { v: 4, the six fields, actions } and parses back", () => {
    const parsed = JSON.parse(sealedPayloadOf(withActions));
    expect(parsed).toEqual({
      v: 4,
      ...BRIEF,
      actions: ["Relancer Paul", "Envoyer le devis"],
    });
    expect(Object.keys(parsed)).toEqual([
      "v",
      "title",
      "objective",
      "context",
      "decisions",
      "constraints",
      "openQuestions",
      "actions",
    ]);
  });

  it("keeps a brief without actions at version 1, byte for byte (absent or empty array)", async () => {
    const plain: MessageContent = { kind: "brief", brief: BRIEF };
    const empty: MessageContent = { kind: "brief", brief: BRIEF, actions: [] };
    for (const content of [plain, empty]) {
      expect(canonVersionOf(content)).toBe(CANON_VERSION);
      expect(canonicalContent(content)).toBe(canonicalBriefMarkdown(BRIEF));
      expect(sealedPayloadOf(content)).toBe(
        JSON.stringify({ v: CANON_VERSION, ...BRIEF }),
      );
    }
    // The phase-3 hash of this brief is the hash of its v1 canonical text, unchanged.
    const digest = await briefDigest(canonicalContent(plain));
    expect(digest.sha256).toBe(
      (await briefDigest(canonicalBriefMarkdown(BRIEF))).sha256,
    );
  });

  it("changes the digest when an action changes, and leaves replies and skills untouched", async () => {
    const other: MessageContent = {
      kind: "brief",
      brief: BRIEF,
      actions: ["Relancer Paul", "Envoyer le devis."],
    };
    expect((await briefDigest(canonicalContent(withActions))).sha256).not.toBe(
      (await briefDigest(canonicalContent(other))).sha256,
    );
    const reply: MessageContent = {
      kind: "reply",
      reply: { replyTo: `msg_${"A".repeat(22)}`, text: "Oui" },
    };
    const skill: MessageContent = {
      kind: "skill",
      skill: { text: "---\nname: a\ndescription: b\n---\n" },
    };
    expect(canonVersionOf(reply)).toBe(REPLY_CANON_VERSION);
    expect(canonVersionOf(skill)).toBe(SKILL_CANON_VERSION);
  });
});

describe("send list names (send-list.ts)", () => {
  it("bounds a name to 1 to 60 code points", () => {
    expect(LIST_NAME_LIMITS).toEqual({ min: 1, max: 60 });
  });

  it("accepts an ordinary name and a name of 60 code points, trimmed", () => {
    expect(validateListName("équipe marketing")).toEqual({
      ok: true,
      name: "équipe marketing",
    });
    expect(validateListName("  équipe marketing  ")).toEqual({
      ok: true,
      name: "équipe marketing",
    });
    expect(validateListName("😀".repeat(60)).ok).toBe(true);
  });

  it("refuses an empty name, 61 code points, a line break, a control character and malformed Unicode", () => {
    const reason = (input: string) => {
      const result = validateListName(input);
      return result.ok ? null : result.refusal.reason;
    };
    expect(reason("")).toBe("empty");
    expect(reason("   ")).toBe("empty");
    expect(reason("x".repeat(61))).toBe("too_long");
    expect(reason("a\nb")).toBe("multiline");
    expect(reason("a\r\nb")).toBe("multiline");
    expect(reason("a\u0007b")).toBe("control_character");
    expect(reason("a\ud800b")).toBe("malformed_unicode");
  });

  it("compares names by a key: NFC, lower-case, inner whitespace collapsed, trimmed", () => {
    expect(listNameKey("Équipe  Marketing")).toBe(
      listNameKey("équipe marketing"),
    );
    expect(listNameKey("  Équipe Marketing ")).toBe("équipe marketing");
    // A decomposed accent is the same name.
    expect(listNameKey("équipe")).toBe(listNameKey("équipe"));
    expect(listNameKey("équipe")).not.toBe(listNameKey("equipe"));
  });
});
