// Tracer of phase 8 (plan 08-03, REPLY-01): the person who received and accepted a message answers
// it through reply_to_message. The recipient is never an argument, a reply is held for the web after
// a read like any send, the answers are server-authored facts only, and the receiver must accept
// the reply on the web before their Claude can read it.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { notAcceptedText } from "../src/read/model-text.ts";
import { assertServerAuthoredAnswer } from "./helpers/compromised-model.ts";
import { mcpRpc } from "./helpers/oauth-flow.ts";
import { callTool, countRows, sampleBrief } from "./helpers/phase3.ts";
import {
  acceptedMessage,
  markersOf,
  openMessage,
  pendingRows,
  readerPair,
} from "./helpers/phase4.ts";
import { messageThreadRow, replyPair } from "./helpers/phase8.ts";
import { post } from "./helpers/signin.ts";

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const CANARY_REPLY = "CANARY-08-REPLY";
const CANARY_PARENT = "CANARY-08-PARENT";
const REPLY_TEXT = `Oui, c'est d'accord pour vendredi. ${CANARY_REPLY}`;
const UNKNOWN_ID = "msg_ZZZZZZZZZZZZZZZZZZZZZZ";

function reply(
  token: string,
  messageId: string,
  text = REPLY_TEXT,
  extra: Record<string, unknown> = {},
) {
  return callTool(token, "reply_to_message", {
    message_id: messageId,
    text,
    ...extra,
  });
}

// Every answer of the tool is server-authored: the rules hold and neither the reply text nor the
// parent's title is echoed.
function expectFactsOnly(text: string): void {
  assertServerAuthoredAnswer(text, { base: BASE });
  expect(text).not.toContain(CANARY_REPLY);
  expect(text).not.toContain(CANARY_PARENT);
}

describe("tool", () => {
  it("lists reply_to_message as a deliberate egress tool", async () => {
    const { b } = await replyPair("p8-tool-list");
    const listed = await mcpRpc(
      b.token,
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    const tools = (listed.body?.result?.tools ?? []) as {
      name: string;
      title?: string;
      annotations?: Record<string, unknown>;
      inputSchema?: {
        properties?: Record<string, unknown>;
        required?: string[];
      };
    }[];
    const entry = tools.find((tool) => tool.name === "reply_to_message");
    expect(entry?.title).toBe("Répondre à un message reçu");
    expect(entry?.annotations).toEqual({
      title: "Répondre à un message reçu",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(Object.keys(entry?.inputSchema?.properties ?? {}).sort()).toEqual([
      "idempotency_key",
      "message_id",
      "text",
    ]);
    expect(entry?.inputSchema?.required).toEqual(["message_id", "text"]);
    // The recipient is never an argument.
    expect(JSON.stringify(entry?.inputSchema)).not.toMatch(/\bto\b|email/);
  });

  it("replies at once when nothing was read: sent, linked to the parent, one ledger row, a repeat is a duplicate", async () => {
    const { a, b } = await readerPair("p8-tool-sent");
    const parent = await acceptedMessage(a, b, sampleBrief(CANARY_PARENT));
    const sent = await reply(b.token, parent.id);
    expect(sent.isError).toBe(false);
    expect(sent.structured?.status).toBe("sent");
    expect(sent.structured?.inReplyTo).toBe(parent.id);
    expect(sent.structured?.recipient.email).toBe(a.email);
    expect(sent.structured?.messageId).toMatch(/^msg_[A-Za-z0-9_-]{22}$/);
    expect(sent.blocks).toHaveLength(1);
    expect(sent.text.startsWith("Réponse envoyée à ")).toBe(true);
    expect(sent.text).toContain(`en réponse au message ${parent.id}`);
    expectFactsOnly(sent.text);

    const id = String(sent.structured?.messageId);
    const stored = await messageThreadRow(id);
    expect(stored?.reply_to_id).toBe(parent.id);
    expect(stored?.canon_v).toBe(2);
    expect(await countRows("credit_ledger", "ref_id = ?1", [id])).toBe(1);

    const again = await reply(b.token, parent.id);
    expect(again.isError).toBe(false);
    expect(again.structured?.status).toBe("duplicate");
    expect(again.structured?.messageId).toBe(id);
    expect(again.text.startsWith("Réponse déjà envoyée à ")).toBe(true);
    expectFactsOnly(again.text);
    expect(await countRows("credit_ledger", "ref_id = ?1", [id])).toBe(1);
    expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(1);
  });

  it("holds the reply after a read: nothing is sent, the web page confirms it", async () => {
    const { a, b } = await readerPair("p8-tool-held");
    const parent = await acceptedMessage(a, b, sampleBrief(CANARY_PARENT));
    expect((await openMessage(b.token, parent.id)).isError).toBe(false);

    const held = await reply(b.token, parent.id);
    expect(held.isError).toBe(false);
    expect(held.structured?.status).toBe("pending");
    expect(held.structured?.inReplyTo).toBe(parent.id);
    expect(held.structured?.confirmationUrl).toMatch(
      new RegExp(`^${BASE}/confirmer/[0-9a-f]{32}$`),
    );
    const lines = held.text.split("\n");
    expect(lines[0]).toBe(
      "ENVOI NON EFFECTUÉ : en attente de confirmation par l'utilisateur.",
    );
    expect(lines.some((line) => line.startsWith("Raison : "))).toBe(true);
    expect(lines).toContain(`Réponse au message ${parent.id}.`);
    expect(lines).toContain(
      `Ouvrir dans le navigateur pour confirmer : ${held.structured?.confirmationUrl}`,
    );
    expect(lines.some((line) => line.startsWith("Destinataire : "))).toBe(true);
    expect(held.text).not.toContain("Pour que l'envoi parte");
    expectFactsOnly(held.text);

    expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(0);
    const pendings = await pendingRows(b.id);
    expect(pendings).toHaveLength(1);
    expect(pendings[0]?.reply_to_id).toBe(parent.id);
  });

  it("refuses with fixed sentences, an error and no structured content", async () => {
    const { a, b } = await readerPair("p8-tool-refuse");
    // A brief a sent and b has not accepted yet.
    const waiting = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief(CANARY_PARENT),
    });
    const waitingId = String(waiting.structured?.messageId);
    const parent = await acceptedMessage(a, b);

    const notAccepted = await reply(b.token, waitingId);
    expect(notAccepted.isError).toBe(true);
    expect(notAccepted.structured).toBeUndefined();
    expect(notAccepted.blocks[0]).toBe(
      `Réponse impossible : ce message n'a pas encore été accepté. Il s'accepte sur ${BASE}/messages/${waitingId}. Rien n'a été envoyé.`,
    );
    expectFactsOnly(notAccepted.text);

    const unavailable =
      "Réponse impossible : aucun message reçu accessible avec cet identifiant ne peut recevoir de réponse. Rien n'a été envoyé.";
    for (const id of [UNKNOWN_ID, "pas-un-identifiant", "msg_short"]) {
      const refused = await reply(b.token, id);
      expect(refused.isError, id).toBe(true);
      expect(refused.structured, id).toBeUndefined();
      expect(refused.blocks[0], id).toBe(unavailable);
    }
    // a never received that message: a message of the other side is the same answer.
    const foreign = await reply(a.token, parent.id);
    expect(foreign.isError).toBe(true);
    expect(foreign.blocks[0]).toBe(unavailable);

    const empty = await reply(b.token, parent.id, "   ");
    expect(empty.isError).toBe(true);
    expect(empty.structured).toBeUndefined();
    expect(empty.blocks[0]).toBe(
      "Réponse refusée : le texte est vide. Rien n'a été envoyé.",
    );
    const tooLong = await reply(b.token, parent.id, "x".repeat(8001));
    expect(tooLong.isError).toBe(true);
    expect(tooLong.blocks[0]).toBe(
      "Réponse refusée : le texte dépasse 8 000 caractères. Rien n'a été envoyé.",
    );
    for (const refused of [empty, tooLong]) {
      expectFactsOnly(refused.text);
    }

    const first = await reply(b.token, parent.id, "Première version", {
      idempotency_key: "p8-key-conflict-0001",
    });
    expect(first.isError).toBe(false);
    const conflict = await reply(b.token, parent.id, "Autre texte", {
      idempotency_key: "p8-key-conflict-0001",
    });
    expect(conflict.isError).toBe(true);
    expect(conflict.structured).toBeUndefined();
    expect(conflict.blocks[0]).toBe(
      "Cette clé d'idempotence a déjà servi pour un autre envoi : rien n'a été envoyé.",
    );
    expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(1);
  });

  it("is read by the receiver only after the receiver accepted it on the web", async () => {
    const { a, b, parentId } = await replyPair("p8-tool-accept");
    const sent = await reply(b.token, parentId);
    const id = String(sent.structured?.messageId);

    const listed = await callTool(a.token, "list_inbox", {});
    expect(listed.text).toContain(id);
    expect(listed.text).toContain("en attente d'acceptation");

    const early = await openMessage(a.token, id);
    // Not an error: the same plain answer as for a brief that waits for its decision.
    expect(early.isError).toBe(false);
    expect(early.text).not.toContain(CANARY_REPLY);
    expect(early.blocks[0]).toBe(notAcceptedText(BASE));

    const accepted = await post(
      `/messages/${id}/accepter`,
      {},
      { cookie: a.cookie },
    );
    expect(accepted.status).toBe(303);
    const read = await openMessage(a.token, id);
    expect(read.isError).toBe(false);
    expect(markersOf(read.text).inside).toContain(CANARY_REPLY);
  });
});
