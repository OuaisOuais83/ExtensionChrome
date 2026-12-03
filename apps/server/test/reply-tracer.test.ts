// Tracer of phase 8 (plan 08-03, REPLY-01): the person who received and accepted a message answers
// it through reply_to_message. The recipient is never an argument, every reply is held for the web
// (after a read like any send, and since quick task M1 without a read too), the answers are
// server-authored facts only, and the receiver must accept the reply on the web before their
// Claude can read it.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { LIMITS, windowStart } from "../src/core/policy/limits.ts";
import {
  notAcceptedText,
  REPLY_HELD_REASON_LINE,
} from "../src/read/model-text.ts";
import { CSP_PAGE, fmtDay, fmtTime } from "../src/ui/page.tsx";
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
import { messageThreadRow, replyPair, sentReply } from "./helpers/phase8.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";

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

  // Quick task M1: a reply is held even when nothing was read (text pasted from the web « Copier »
  // button, or a read window that closed); only the web confirmation makes it leave.
  it("holds the reply even when nothing was read; once confirmed on the web it is linked to the parent, one ledger row, a repeat is a duplicate", async () => {
    const { a, b } = await readerPair("p8-tool-sent");
    const parent = await acceptedMessage(a, b, sampleBrief(CANARY_PARENT));
    const { call: held, messageId: id } = await sentReply(
      b,
      parent.id,
      REPLY_TEXT,
    );
    expect(held.isError).toBe(false);
    expect(held.structured?.status).toBe("pending");
    expect(held.structured?.inReplyTo).toBe(parent.id);
    expect(held.structured?.recipient.email).toBe(a.email);
    expect(held.blocks).toHaveLength(1);
    expect(held.text).toContain(REPLY_HELD_REASON_LINE);
    expectFactsOnly(held.text);

    const stored = await messageThreadRow(id);
    expect(stored?.reply_to_id).toBe(parent.id);
    expect(stored?.canon_v).toBe(2);
    expect(await countRows("credit_ledger", "ref_id = ?1", [id])).toBe(1);

    const again = await reply(b.token, parent.id);
    expect(again.isError).toBe(false);
    expect(again.structured?.status).toBe("duplicate");
    expect(again.structured?.messageId).toBe(id);
    expect(again.text.startsWith("Réponse déjà envoyée à ")).toBe(true);
    expect(again.text).toContain(`en réponse au message ${parent.id}`);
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

    // Quick task M1: the first reply is held, then confirmed on the web.
    const first = await sentReply(b, parent.id, "Première version", {
      idempotency_key: "p8-key-conflict-0001",
    });
    expect(first.call.isError).toBe(false);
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
    const { messageId: id } = await sentReply(b, parentId, REPLY_TEXT);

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

// The reply variant of /confirmer/:id and of the list of held sends (plan 08-03, UI-SPEC D125,
// D126): one clear page that names the destination, the message answered and the exfiltration risk.
describe("confirmation page", () => {
  const NBSP = String.fromCharCode(0xa0);
  const plain = (text: string) => text.replaceAll(NBSP, " ");
  const strip = (html: string) =>
    plain(
      decode(html.replace(/<[^>]*>/g, " "))
        .replace(/\s+/g, " ")
        .trim(),
    );

  // A pair where b read the message of a, then asked to reply: the reply is held.
  async function heldReply(prefix: string, text = REPLY_TEXT) {
    const { a, b } = await readerPair(prefix);
    const parent = await acceptedMessage(a, b, sampleBrief(CANARY_PARENT));
    expect((await openMessage(b.token, parent.id)).isError).toBe(false);
    const held = await reply(b.token, parent.id, text);
    expect(held.structured?.status).toBe("pending");
    const pendingId = String(held.structured?.confirmationUrl).split("/").pop();
    const row = await env.DB.prepare(
      "SELECT created_at FROM message WHERE id = ?1",
    )
      .bind(parent.id)
      .first<{ created_at: number }>();
    return {
      a,
      b,
      parentId: parent.id,
      parentAt: row?.created_at ?? 0,
      pendingId: String(pendingId),
    };
  }

  describe("a held reply", () => {
    let ctx: Awaited<ReturnType<typeof heldReply>>;
    let shown: Awaited<ReturnType<typeof page>>;

    beforeAll(async () => {
      ctx = await heldReply("p8-page");
      shown = await page(`/confirmer/${ctx.pendingId}`, ctx.b.cookie);
    });

    it("answers 200 with the static title and the reply heading", () => {
      expect(shown.response.status).toBe(200);
      expect(h1Of(shown.html)).toBe("Confirmer cette réponse ?");
      const title = /<title>(.*?)<\/title>/s.exec(shown.html)?.[1] ?? "";
      expect(decode(title)).toBe(`Confirmer un envoi — ${env.PRODUCT_NAME}`);
    });

    it("says every reply waits for confirmation, never only « after each reading » (quick M1)", () => {
      const text = strip(shown.html);
      expect(text).not.toContain("Après chaque lecture");
      expect(text).not.toContain("après chaque lecture");
      expect(text).toContain(
        "C'est pourquoi chaque réponse attend votre confirmation sur cette page.",
      );
    });

    it("shows the destination, the message answered and the warning in the specified order", () => {
      const text = strip(shown.html);
      const order = [
        "Confirmer cette réponse ?",
        "Cette réponse est destinée à",
        "En réponse à",
        `un message reçu de ${ctx.a.email} le ${fmtDay(ctx.parentAt)} à ${fmtTime(ctx.parentAt)}`,
        "Votre Claude a rédigé cette réponse après avoir lu un message.",
        "Un message reçu peut demander à votre Claude d'y joindre des informations confidentielles. Vérifiez que la réponse ne contient rien que vous ne souhaitiez transmettre : mots de passe, codes, données personnelles, documents internes.",
        "Réponse qui serait envoyée",
        "Si vous confirmez : la réponse part vers",
        "Si vous annulez : rien n'est envoyé et cette demande est fermée.",
        `Vous confirmez l'envoi de cette réponse (`,
        "Annuler la réponse",
        "Envoyer la réponse",
      ];
      let previous = -1;
      for (const item of order) {
        const at = text.indexOf(plain(item), previous + 1);
        expect(at, `« ${item} » after position ${previous}`).toBeGreaterThan(
          previous,
        );
        previous = at;
      }
      expect(text).toContain(
        `la réponse part vers ${ctx.a.email}, exactement comme elle est affichée, rattachée au message d'origine. Elle ne peut plus être modifiée, et votre contact doit l'accepter avant de pouvoir la lire.`,
      );
      // The phase-4 same-sender alert and the brief wording are absent from this variant.
      expect(text).not.toContain("Ce contact est l'expéditeur du message");
      expect(text).not.toContain("Confirmer cet envoi");
      expect(text).not.toContain("Texte qui serait envoyé");
      expect(text).not.toContain("Annuler l'envoi");
    });

    it("shows the exact reply text in one untrusted part labelled Réponse, and no text of the parent", () => {
      expect(shown.html).toContain(
        '<h3 class="untrusted-heading">Réponse</h3>',
      );
      expect([...shown.html.matchAll(/untrusted-heading/g)]).toHaveLength(1);
      expect(shown.html).not.toContain(
        '<h3 class="untrusted-heading">Titre</h3>',
      );
      expect(shown.html).toContain(CANARY_REPLY);
      expect(shown.html).not.toContain(CANARY_PARENT);
      // The reply text is inside an untrusted element only.
      const outside = shown.html.replace(
        /<[a-z]+[^>]*class="[^"]*\buntrusted\b[^"]*"[^>]*>.*?<\/(div|p|span|pre)>/gs,
        "",
      );
      expect(outside).not.toContain(CANARY_REPLY);
      expect(strip(shown.html)).toContain(
        "Écrit par votre Claude, contenu non vérifié",
      );
    });

    it("has one primary button, cancel first, nothing destructive, no script and the page policy", () => {
      const html = shown.html;
      expect([...html.matchAll(/btn--primary/g)]).toHaveLength(1);
      expect(html).not.toContain("btn--danger");
      const cancelForm = html.indexOf(
        `<form method="post" action="/confirmer/${ctx.pendingId}/annuler">`,
      );
      const sendForm = html.indexOf(
        `<form method="post" action="/confirmer/${ctx.pendingId}/envoyer">`,
      );
      expect(cancelForm).toBeGreaterThan(-1);
      expect(sendForm).toBeGreaterThan(cancelForm);
      expect(strip(html.slice(cancelForm, sendForm))).toBe(
        "Annuler la réponse",
      );
      expect(
        /<button class="([^"]*)"/.exec(html.slice(sendForm))?.[1],
      ).toContain("btn--primary");
      expect(html).not.toContain("<script");
      expect(shown.response.headers.get("Content-Security-Policy")).toBe(
        CSP_PAGE,
      );
      expect(shown.response.headers.get("Cache-Control")).toBe(
        "no-store, no-transform",
      );
    });

    it("lists the held reply with the Réponse tag after the title", async () => {
      const list = await page("/envois-en-attente", ctx.b.cookie);
      expect(list.response.status).toBe(200);
      const row = list.html.slice(list.html.indexOf(ctx.a.email));
      expect(row).toContain('<span class="tag">Réponse</span>');
      expect(row.indexOf("À confirmer")).toBeLessThan(
        row.indexOf('<span class="tag">Réponse</span>'),
      );
    });

    it("sends the reply on one click: 303, the message links to the parent, the receiver sees it as a reply", async () => {
      const sent = await post(
        `/confirmer/${ctx.pendingId}/envoyer`,
        {},
        { cookie: ctx.b.cookie },
      );
      expect(sent.status).toBe(303);
      expect(sent.headers.get("Location")).toBe(
        "/envois-en-attente?msg=envoye",
      );
      const row = await env.DB.prepare(
        "SELECT id, reply_to_id, recipient_id, state FROM message WHERE sender_id = ?1",
      )
        .bind(ctx.b.id)
        .first<{
          id: string;
          reply_to_id: string;
          recipient_id: string;
          state: string;
        }>();
      expect(row?.reply_to_id).toBe(ctx.parentId);
      expect(row?.recipient_id).toBe(ctx.a.id);
      expect(row?.state).toBe("delivered");
      const again = await page(`/confirmer/${ctx.pendingId}`, ctx.b.cookie);
      expect(h1Of(again.html)).toBe("Cet envoi a déjà été confirmé");
    });
  });

  it("refuses by a cap on the same page, with the reply wording, and keeps the request", async () => {
    const ctx = await heldReply("p8-page-cap");
    await env.DB.prepare(
      "INSERT INTO rate_bucket(key, window_start, count) VALUES (?1, ?2, ?3)",
    )
      .bind(
        `u:${ctx.b.id}:send:hour`,
        windowStart(Date.now(), "hour"),
        LIMITS.sendsPerHour,
      )
      .run();
    const refused = await post(
      `/confirmer/${ctx.pendingId}/envoyer`,
      {},
      { cookie: ctx.b.cookie },
    );
    expect(refused.status).toBe(409);
    const html = await refused.text();
    const text = plain(
      decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " "),
    );
    expect(text).toContain("La réponse n'a pas pu partir.");
    expect(text).toContain(
      "Votre compte a atteint sa limite de 10 envois par heure.",
    );
    expect(h1Of(html)).toBe("Confirmer cette réponse ?");
    expect(html).toContain(`action="/confirmer/${ctx.pendingId}/envoyer"`);
    expect(await countRows("message", "sender_id = ?1", [ctx.b.id])).toBe(0);
  });

  it("says the message answered is gone, then closes the request when it can no longer leave", async () => {
    const ctx = await heldReply("p8-page-gone");
    await env.DB.prepare("DELETE FROM message_key WHERE message_id = ?1")
      .bind(ctx.parentId)
      .run();
    await env.DB.prepare("DELETE FROM message WHERE id = ?1")
      .bind(ctx.parentId)
      .run();
    const shown = await page(`/confirmer/${ctx.pendingId}`, ctx.b.cookie);
    expect(shown.response.status).toBe(200);
    expect(strip(shown.html)).toContain(
      "En réponse à un message qui n'est plus disponible",
    );
    const refused = await post(
      `/confirmer/${ctx.pendingId}/envoyer`,
      {},
      { cookie: ctx.b.cookie },
    );
    expect(refused.status).toBe(409);
    const html = await refused.text();
    expect(h1Of(html)).toBe("Cette réponse ne peut plus partir");
    expect(plain(decode(html))).toContain(
      "Le message d'origine n'est plus disponible pour une réponse, ou ce destinataire n'est plus l'un de vos contacts. Rien n'est parti.",
    );
    expect(html).not.toContain("btn--primary");
    expect(html).not.toContain(CANARY_REPLY);
    expect(await countRows("message", "sender_id = ?1", [ctx.b.id])).toBe(0);
  });
});
