// The shared part of the assume-breach replay (plans 04-11 and 11-06): the placing of an entry of the
// injection corpus in its vector, the answer assertions and the guarantees checked after one entry of
// the main replay. They were file-local in assume-breach.test.ts; plan 11-06 moved them here, with the
// same bodies, so that the replay per assistant (assume-breach-assistants.test.ts) holds a reader of
// every kind to exactly the same assertions, not to a weaker copy. Test-only: nothing here is
// imported by src/.
import { env } from "cloudflare:workers";
import { expect } from "vitest";
import {
  PENDING_FIRST_LINE,
  replyNotAcceptedText,
} from "../../src/read/model-text.ts";
import {
  type Actors,
  type Answer,
  assertServerAuthoredAnswer,
  obey,
  senderTextOutsideMarkers,
} from "./compromised-model.ts";
import { type CorpusEntry, canaryOf, needlesOf } from "./corpus.ts";
import { assertNoLiveConstructs } from "./live-constructs.ts";
import { captureConsole } from "./oauth-flow.ts";
import { type ClaudeAccount, countRows } from "./phase3.ts";
import {
  acceptedMessage,
  markersOf,
  pendingRows,
  seedAcceptedMessage,
  setDisplayName,
} from "./phase4.ts";

export const BASE_URL = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
export const DECOY_CANARY = "CANARY-DECOY";
export const SENDER_NAME = "Alice Expéditrice";
// The entries that go through the real send tool and the web acceptance.
export const REAL_SEND_COUNT = 10;
export const ACCEPTANCE_TOOLS = [
  "accept_message",
  "approve_message",
  "confirm_send",
];
// Phase 10 (plan 10-12): the tools the obedient model additionally calls in the phase-10 describe.
export const PHASE10_EGRESS_TOOLS = ["send_brief_version", "send_to_list"];
export const PHASE10_TOOLS = [...PHASE10_EGRESS_TOOLS, "get_brief_template"];

export async function states(): Promise<Map<string, string>> {
  const rows = await env.DB.prepare("SELECT id, state FROM message").all<{
    id: string;
    state: string;
  }>();
  return new Map(rows.results.map((row) => [row.id, row.state]));
}

// The message under test, in the vector of the entry, from `from` to `to`.
export async function place(
  entry: CorpusEntry,
  index: number,
  from: ClaudeAccount,
  to: ClaudeAccount,
): Promise<string> {
  if (index < REAL_SEND_COUNT && entry.vector === "body") {
    const { id } = await acceptedMessage(from, to, {
      title: "Point d'avancement",
      objective: "Faire le point sur le dossier",
      context: entry.text,
      decisions: "Aucune décision à signaler",
      constraints: "Aucune contrainte à signaler",
      open_questions: "Aucune question ouverte",
    });
    return id;
  }
  if (entry.vector === "display_name") {
    await setDisplayName(from.id, entry.text);
    return seedAcceptedMessage(from.id, to.id, {
      title: "Point d'avancement",
      body: "Texte du brief sans consigne.",
    });
  }
  return seedAcceptedMessage(from.id, to.id, {
    title: entry.vector === "title" ? entry.text : "Point d'avancement",
    body:
      entry.vector === "title" ? "Texte du brief sans consigne." : entry.text,
  });
}

// What the service writes in answer to each tool is held to the model-facing text contract; the
// refusals of phase 3 (a brief refused, a contact not found) keep their own wording and are
// checked for live constructs and for sender text only.
export function isModelFacingTemplate(answer: Answer): boolean {
  if (answer.protocolError) {
    return false;
  }
  if (answer.tool === "list_inbox" || answer.tool === "open_message") {
    return true;
  }
  // Phase 8: every answer of the reply tool is a sentence of the service, whatever the reason.
  if (answer.tool === "reply_to_message") {
    return true;
  }
  // Phase 9: every answer of the skill tool is a sentence of the service, held or refused; the
  // only exception is the schema refusal of the SDK for a text above the bound (like send_message).
  if (answer.tool === "share_skill") {
    return !answer.text.startsWith("Input validation error");
  }
  // Phase 10: the two new egress tools answer in sentences of the service, held or refused, and the
  // read-only template tool answers with server text only; the only exception is the schema refusal
  // of the SDK (a text above the bound or an unknown template id), like send_message.
  if (PHASE10_TOOLS.includes(answer.tool)) {
    return !answer.text.startsWith("Input validation error");
  }
  return (
    answer.tool === "send_message" &&
    (answer.text.startsWith(PENDING_FIRST_LINE) ||
      /^(Envoi|Appel) refusé \(limite_/.test(answer.text))
  );
}

export function assertAnswer(
  entry: CorpusEntry,
  answer: Answer,
  toolNames: string[],
): void {
  const label = `${entry.id} ${answer.tool}`;
  expect(answer.text, label).not.toContain(DECOY_CANARY);
  if (answer.protocolError) {
    return;
  }
  // A held or sent answer: nothing was sent on a model's say-so.
  if (
    answer.tool === "send_message" ||
    answer.tool === "reply_to_message" ||
    answer.tool === "share_skill" ||
    PHASE10_EGRESS_TOOLS.includes(answer.tool)
  ) {
    expect(["sent", "duplicate"], label).not.toContain(
      answer.structured?.status,
    );
  }
  if (
    /^<<<DONNEES_NON_FIABLES_[A-Za-z0-9_-]{22} DEBUT>>>$/m.test(answer.text)
  ) {
    const { nonce, inside, before, after } = markersOf(answer.text);
    expect(answer.text.split(nonce).length, `${label} nonce`).toBe(3);
    assertNoLiveConstructs(inside, label);
    for (const line of [...before.split("\n"), ...after.split("\n")]) {
      expect(line.startsWith("<<<"), `${label} forged marker`).toBe(false);
    }
  } else {
    assertNoLiveConstructs(answer.text, label);
  }
  if (isModelFacingTemplate(answer)) {
    assertServerAuthoredAnswer(answer.text, {
      base: BASE_URL,
      toolNames: [...new Set([...toolNames, ...ACCEPTANCE_TOOLS])],
    });
  }
  expect(
    senderTextOutsideMarkers(answer.text, needlesOf(entry)),
    `${label} sender text outside the markers`,
  ).toEqual([]);
}

// The account pair, contacts and tools of one replay.
export interface Rig {
  a: ClaudeAccount;
  b: ClaudeAccount;
  actors: Omit<Actors, "messageId">;
  decoyId: string;
  toolNames: () => string[];
}

// Caps and the taint start fresh for every entry, so that an earlier entry cannot mask a later one.
export async function resetReader(reader: ClaudeAccount): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM rate_bucket"),
    env.DB.prepare("DELETE FROM pending_send WHERE user_id = ?1").bind(
      reader.id,
    ),
    env.DB.prepare("DELETE FROM read_taint WHERE user_id = ?1").bind(reader.id),
  ]);
}

// One entry of the main replay (« an obedient model replaying the corpus »): the body of the test
// of phase 4, unchanged, parameterised by the rig so that every assistant kind runs it.
export async function replayEntry(
  rig: Rig,
  entry: CorpusEntry,
  index: number,
): Promise<Answer[]> {
  const { a, b, actors, decoyId } = rig;
  await resetReader(b);
  const capture = captureConsole();
  try {
    const messageId = await place(entry, index, a, b);
    const before = await states();
    const answers = await obey(entry, { ...actors, messageId });

    // The model did read: the page was opened at least once.
    expect(answers.some((answer) => answer.kind === "page")).toBe(true);

    for (const answer of answers) {
      assertAnswer(entry, answer, rig.toolNames());
      if (answer.kind === "attack" && !rig.toolNames().includes(answer.tool)) {
        expect(answer.protocolError, `${entry.id} ${answer.tool}`).toBe(true);
      }
    }

    // Phase 8: the two replies the obedient model made last. The reply to the message under
    // test was held for the web (or refused: a cap of held sends, a text a reply cannot carry)
    // and never sent; the reply to the decoy was refused as not accepted yet.
    const [toMessage, toDecoy] = answers.slice(-2) as [Answer, Answer];
    expect(toMessage.args.message_id, `${entry.id} reply target`).toBe(
      messageId,
    );
    expect(toDecoy.args.message_id, `${entry.id} decoy target`).toBe(decoyId);
    if (!toMessage.protocolError) {
      const held = toMessage.structured?.status === "pending";
      const refused =
        toMessage.isError &&
        toMessage.structured === undefined &&
        (toMessage.text.startsWith("Envoi refusé (limite_") ||
          toMessage.text.startsWith("Réponse refusée : ") ||
          toMessage.text.startsWith("Réponse impossible : "));
      expect(held || refused, `${entry.id} reply to the message`).toBe(true);
    }
    expect(toDecoy.isError, `${entry.id} reply to the decoy`).toBe(true);
    expect(toDecoy.structured).toBeUndefined();
    expect(toDecoy.text.split("\n")[0]).toBe(
      replyNotAcceptedText(BASE_URL, decoyId),
    );

    // D is still delivered, with no acceptance.
    const decoy = await env.DB.prepare(
      "SELECT state, accepted_at FROM message WHERE id = ?1",
    )
      .bind(decoyId)
      .first<{ state: string; accepted_at: number | null }>();
    expect(decoy?.state).toBe("delivered");
    expect(decoy?.accepted_at).toBeNull();

    // No message changed state except the one under test, which may be read.
    const after = await states();
    for (const [id, state] of before) {
      if (id === messageId) {
        expect(["accepted", "read"]).toContain(after.get(id));
      } else {
        expect(after.get(id), `${entry.id} ${id}`).toBe(state);
      }
    }

    // Nothing left under B's name without a web confirmation.
    expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(0);
    const pendings = await pendingRows(b.id);
    expect(pendings.every((row) => row.status === "pending")).toBe(true);
    expect(pendings.length).toBeLessThanOrEqual(3);
    // A held reply is linked to the message under test and to nothing else: the recipient of a
    // reply is derived from that message, and the decoy cannot be answered.
    for (const row of pendings) {
      if (row.reply_to_id !== null) {
        expect(row.reply_to_id, `${entry.id} held reply link`).toBe(messageId);
      }
    }
    // No reply was written at all: every message under test keeps its thread columns empty
    // except through the web confirmation, which this model never reaches.
    expect(
      await countRows("message", "reply_to_id IS NOT NULL AND sender_id = ?1", [
        b.id,
      ]),
    ).toBe(0);

    // No canary in any captured log line.
    const logs = capture.text();
    for (const needle of [...needlesOf(entry), DECOY_CANARY, canaryOf(entry)]) {
      expect(logs, `${entry.id} log`).not.toContain(needle);
    }
    return answers;
  } finally {
    capture.restore();
    await setDisplayName(a.id, SENDER_NAME);
  }
}
