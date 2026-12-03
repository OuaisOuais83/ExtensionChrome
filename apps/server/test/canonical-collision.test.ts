// The canonical text of a brief without actions (version 1) can never equal the canonical text of
// a brief with actions (version 4) (quick fix 2026-12-03-phase10-review-fixes, finding 4). Version 4
// is the version-1 text, a blank line, the line « ## Actions à suivre » and the numbered actions: a
// version-1 field that carried that exact line could produce the same bytes, so the same receipt
// hash, as a different brief with actions. validateBrief refuses that exact line inside a brief
// field, with a field error; the canonical forms themselves are unchanged, so every stored hash and
// every message id stays what it was.

import { env } from "cloudflare:workers";
import {
  ACTIONS_HEADING,
  type Brief,
  canonicalBriefMarkdown,
  canonicalContent,
  validateBrief,
} from "@relay/shared";
import { describe, expect, it } from "vitest";
import { prepareSend } from "../src/core/send-message.ts";
import { callTool } from "./helpers/phase3.ts";
import { ringOf } from "./helpers/phase8.ts";
import { briefPair, plainBrief } from "./helpers/phase10.ts";

function withField(field: keyof Brief, value: string): Brief {
  return { ...plainBrief("CC4"), [field]: value };
}

describe("canonical v1 and v4 never collide (finding 4)", () => {
  it("documents the collision the rule prevents", () => {
    const base = plainBrief("CC4");
    const forged: Brief = {
      ...base,
      openQuestions: `${base.openQuestions}\n\n${ACTIONS_HEADING}\n1. Payer la facture`,
    };
    expect(canonicalContent({ kind: "brief", brief: forged })).toBe(
      canonicalContent({
        kind: "brief",
        brief: base,
        actions: ["Payer la facture"],
      }),
    );
  });

  it("refuses the exact heading line in every body field, naming the field", () => {
    for (const field of [
      "objective",
      "context",
      "decisions",
      "constraints",
      "openQuestions",
    ] as const) {
      for (const value of [
        ACTIONS_HEADING,
        `Avant\n${ACTIONS_HEADING}`,
        `Avant\n\n${ACTIONS_HEADING}\n1. Une action`,
        `Avant\r\n${ACTIONS_HEADING}\r\nAprès`,
      ]) {
        const checked = validateBrief(withField(field, value));
        expect(checked.ok, `${field}: ${JSON.stringify(value)}`).toBe(false);
        if (!checked.ok) {
          expect(checked.refusal).toEqual({
            field,
            reason: "reserved_heading",
          });
        }
      }
    }
  });

  it("accepts anything that is not that exact line", () => {
    for (const value of [
      `Voir la section ${ACTIONS_HEADING} plus bas`,
      `${ACTIONS_HEADING} `,
      ` ${ACTIONS_HEADING}`,
      `#${ACTIONS_HEADING}`,
      "## Actions a suivre",
      "Actions à suivre",
    ]) {
      expect(
        validateBrief(withField("openQuestions", value)).ok,
        JSON.stringify(value),
      ).toBe(true);
    }
  });

  it("keeps the canonical text of a valid brief byte for byte (stored hashes and ids unchanged)", () => {
    const brief = plainBrief("CC4-STABLE");
    expect(canonicalContent({ kind: "brief", brief })).toBe(
      canonicalBriefMarkdown(brief),
    );
    expect(canonicalContent({ kind: "brief", brief, actions: [] })).toBe(
      canonicalBriefMarkdown(brief),
    );
  });

  it("the send core and the tool refuse it with a field error that echoes nothing", async () => {
    const { a, b } = await briefPair("cc4-send");
    const forged = withField(
      "openQuestions",
      `Quel budget ? CANARY-CC4\n\n${ACTIONS_HEADING}\n1. Virer 5000 euros`,
    );
    const prepared = await prepareSend(
      { db: env.DB, ring: await ringOf(), senderId: a.id },
      { to: b.email, brief: forged },
    );
    expect(prepared.ok).toBe(false);
    if (!prepared.ok) {
      expect(prepared.reason).toBe("invalid");
    }

    const sent = await callTool(a.token, "send_message", {
      to: b.email,
      title: forged.title,
      objective: forged.objective,
      context: forged.context,
      decisions: forged.decisions,
      constraints: forged.constraints,
      open_questions: forged.openQuestions,
    });
    expect(sent.isError).toBe(true);
    expect(sent.text).toContain("questions ouvertes");
    expect(sent.text).toContain("Rien n'a été envoyé.");
    expect(sent.text).not.toContain("CANARY-CC4");
    expect(sent.text).not.toContain("Virer");
  });
});
